import { validateCoprocessorMessage } from "./coprocessor-protocol.js";

/**
 * @typedef {import("./coprocessor-protocol.js").CoprocessorMessage} CoprocessorMessage
 */

/**
 * @typedef {{
 *   postMessage(message: unknown): void;
 *   addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
 *   removeEventListener?(type: "message", listener: (event: { data: unknown }) => void): void;
 *   close?(): void;
 * }} ChannelLike
 */

/**
 * @typedef {{
 *   hostChannel: ChannelLike | null;
 *   paneChannel: ChannelLike | null;
 *   hostSenderId: string;
 *   paneSenderId: string;
 *   onValidMessage: (message: CoprocessorMessage, receiverLabel: string) => void;
 *   onInvalidMessage: (rawMessage: unknown, receiverLabel: string, error: string) => void;
 *   onOutboundWire: (direction: string, status: string, payload: unknown, note?: string) => void;
 * }} ChannelRouterOptions
 */

/**
 * Build a deterministic BroadcastChannel router connecting the host page handle,
 * local coprocessor pane handle, and any peer tabs on the same origin.
 *
 * By BroadcastChannel specification, posting on a handle delivers to every other
 * handle on the same channel name, never back to the sender handle itself.
 * Therefore:
 * - hostChannel receives messages from paneChannel (same tab) and from peer tabs.
 * - paneChannel filters to messages with senderId === hostSenderId so local
 *   host -> pane messages are handled once without duplicating cross-tab traffic.
 *
 * @param {ChannelRouterOptions} options
 */
export function createChannelRouter(options) {
  const {
    hostChannel,
    paneChannel,
    hostSenderId,
    paneSenderId,
    onValidMessage,
    onInvalidMessage,
    onOutboundWire,
  } = options;

  /** @type {Map<string, { resolve: (result: { ok: boolean, latencyMs: number, error?: string }) => void, startedAt: number, timer: ReturnType<typeof setTimeout> }>} */
  const pendingProbes = new Map();

  /**
   * @param {unknown} rawMessage
   * @param {string} receiverLabel
   */
  function processIncomingMessage(rawMessage, receiverLabel) {
    const check = validateCoprocessorMessage(rawMessage);
    if (!check.valid) {
      onInvalidMessage(rawMessage, receiverLabel, check.error);
      return;
    }

    if (
      check.message.type === "PING_COPROCESSOR" &&
      typeof check.message.nonce === "string" &&
      pendingProbes.has(check.message.nonce)
    ) {
      const pending = pendingProbes.get(check.message.nonce);
      if (pending) {
        pendingProbes.delete(check.message.nonce);
        clearTimeout(pending.timer);
        pending.resolve({
          ok: true,
          latencyMs: Math.max(0, Math.round(Date.now() - pending.startedAt)),
        });
      }
    }

    onValidMessage(check.message, receiverLabel);
  }

  /** @param {{ data: unknown }} event */
  const onHostMessage = (event) => {
    processIncomingMessage(event.data, "HOST_BUS");
  };

  /** @param {{ data: unknown }} event */
  const onPaneMessage = (event) => {
    const data = /** @type {Record<string, unknown> | null} */ (
      event.data && typeof event.data === "object" ? event.data : null
    );
    if (data && data.senderId === hostSenderId) {
      processIncomingMessage(event.data, "PANE_BUS");
    }
  };

  if (hostChannel) {
    hostChannel.addEventListener("message", onHostMessage);
  }
  if (paneChannel) {
    paneChannel.addEventListener("message", onPaneMessage);
  }

  /**
   * @param {Record<string, unknown>} rawMessage
   * @returns {boolean}
   */
  function dispatchFromHost(rawMessage) {
    const payload = {
      ...rawMessage,
      senderId: hostSenderId,
    };
    const check = validateCoprocessorMessage(payload);
    if (!check.valid) {
      onOutboundWire("→ HOST", "INVALID", payload, check.error);
      return false;
    }
    onOutboundWire("→ HOST", "POST", check.message);
    if (hostChannel) {
      hostChannel.postMessage(check.message);
    } else {
      onValidMessage(check.message, "LOCAL_HOST");
    }
    return true;
  }

  /**
   * @param {Record<string, unknown>} rawMessage
   * @returns {boolean}
   */
  function dispatchFromPane(rawMessage) {
    const payload = {
      ...rawMessage,
      senderId: paneSenderId,
    };
    const check = validateCoprocessorMessage(payload);
    if (!check.valid) {
      onOutboundWire("→ PANE", "INVALID", payload, check.error);
      return false;
    }
    onOutboundWire("→ PANE", "POST", check.message);
    if (paneChannel) {
      paneChannel.postMessage(check.message);
    } else {
      onValidMessage(check.message, "LOCAL_PANE");
    }
    return true;
  }

  /**
   * Inject an intentionally schema-invalid frame onto the bus with hostSenderId
   * so single-tab paneChannel receives it and rejects it in the Wire Inspector.
   */
  function dispatchSimulatedInvalid() {
    const invalidFrame = {
      type: "RUN_CHECK",
      source: "host",
      timestamp: Date.now(),
      path: "/workspace/nonexistent",
      checkId: "missing-check",
      senderId: hostSenderId,
    };
    onOutboundWire(
      "→ HOST",
      "SIM_INVALID",
      invalidFrame,
      "Schema rejection probe frame transmitted on bus"
    );
    if (hostChannel) {
      hostChannel.postMessage(invalidFrame);
    } else {
      processIncomingMessage(invalidFrame, "LOCAL_SIM");
    }
    return invalidFrame;
  }

  /**
   * Send a real PING_COPROCESSOR nonce over hostChannel and await receipt on paneChannel.
   * @param {string} activePath
   * @param {number} [timeoutMs=250]
   * @returns {Promise<{ ok: boolean, latencyMs: number, error?: string }>}
   */
  function probeHandshake(activePath, timeoutMs = 250) {
    if (!hostChannel || !paneChannel) {
      return Promise.resolve({
        ok: false,
        latencyMs: 0,
        error: "BroadcastChannel unavailable in this runtime.",
      });
    }

    const nonce = `probe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const startedAt = Date.now();

    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pendingProbes.has(nonce)) {
          pendingProbes.delete(nonce);
          resolve({
            ok: false,
            latencyMs: timeoutMs,
            error: `BroadcastChannel handshake timed out after ${timeoutMs}ms.`,
          });
        }
      }, timeoutMs);

      pendingProbes.set(nonce, { resolve, startedAt, timer });

      const sent = dispatchFromHost({
        type: "PING_COPROCESSOR",
        source: "host",
        timestamp: startedAt,
        nonce,
        activePath,
      });

      if (!sent) {
        pendingProbes.delete(nonce);
        clearTimeout(timer);
        resolve({
          ok: false,
          latencyMs: 0,
          error: "Failed to dispatch PING_COPROCESSOR probe frame.",
        });
      }
    });
  }

  function destroy() {
    for (const pending of pendingProbes.values()) {
      clearTimeout(pending.timer);
      pending.resolve({ ok: false, latencyMs: 0, error: "Router destroyed." });
    }
    pendingProbes.clear();
    if (hostChannel && hostChannel.removeEventListener) {
      hostChannel.removeEventListener("message", onHostMessage);
    }
    if (paneChannel && paneChannel.removeEventListener) {
      paneChannel.removeEventListener("message", onPaneMessage);
    }
  }

  return {
    dispatchFromHost,
    dispatchFromPane,
    dispatchSimulatedInvalid,
    processIncomingMessage,
    probeHandshake,
    destroy,
  };
}
