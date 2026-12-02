import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  WORKSPACE_ROUTES,
  applyCoprocessorState,
  createInitialCoprocessorState,
} from "../public/lib/coprocessor-protocol.js";
import { createChannelRouter } from "../public/lib/channel-router.js";
import { executeRuntimeProbe } from "../public/lib/runtime-probes.js";
import {
  createHostHighlightStore,
  normalizeSelectedText,
} from "../public/lib/host-dom-actions.js";

/**
 * In-memory BroadcastChannel hub faithful to the WHATWG spec:
 * postMessage delivers structured-cloned data to every OTHER handle
 * attached to the same hub, never back to the sender handle.
 */
function createMockBroadcastHub() {
  /** @type {Set<{ listeners: Set<(event: { data: unknown }) => void> }>} */
  const peers = new Set();

  function openHandle() {
    const listeners = new Set();
    const handle = {
      listeners,
      postMessage(message) {
        const cloned = structuredClone(message);
        for (const peer of peers) {
          if (peer === handle) continue;
          for (const fn of peer.listeners) {
            fn({ data: cloned });
          }
        }
      },
      addEventListener(type, listener) {
        if (type === "message") listeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === "message") listeners.delete(listener);
      },
      close() {
        peers.delete(handle);
        listeners.clear();
      },
    };
    peers.add(handle);
    return handle;
  }

  return { openHandle };
}

function makeBaseProbeContext(overrides = {}) {
  const state = createInitialCoprocessorState("/");
  return {
    hasDocumentPipApi: true,
    isFramed: false,
    hasBroadcastChannel: true,
    hasNavigationApi: true,
    useNavigationApi: true,
    origin: "https://pip-web-coprocessor.example",
    userActivation: { isActive: true, hasBeenActive: true },
    probeHandshake: async () => ({ ok: true, latencyMs: 3 }),
    measureContainerLayout: () => ({ widthPx: 356, statsColumns: 1, compactActive: true }),
    getCspHeader: async () =>
      "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'self' https://aifoc.us;",
    scanDomSafety: () => ({ scannedElements: 120, inlineScripts: 0, inlineEventAttrs: 0 }),
    inspectDockedFallback: () => ({
      dockedElementPresent: true,
      activeSurface: "docked",
      mounted: true,
    }),
    checkStorageAccess: () => true,
    state,
    wireEntries: [
      {
        direction: "← PANE_BUS",
        status: "VALID",
        payload: { type: "PIN_NOTE", path: "/" },
      },
    ],
    ...overrides,
  };
}

describe("BroadcastChannel routing and single-tab schema rejection", () => {
  it("routes single-tab host -> pane and pane -> host without duplicating deliveries", () => {
    const hub = createMockBroadcastHub();
    const hostChannel = hub.openHandle();
    const paneChannel = hub.openHandle();

    let state = createInitialCoprocessorState("/");
    const validEvents = [];
    const invalidEvents = [];
    const outboundEvents = [];

    const router = createChannelRouter({
      hostChannel,
      paneChannel,
      hostSenderId: "host-tab1",
      paneSenderId: "pane-tab1",
      onValidMessage(message, receiverLabel) {
        validEvents.push({ message, receiverLabel });
        state = applyCoprocessorState(state, message);
      },
      onInvalidMessage(rawMessage, receiverLabel, error) {
        invalidEvents.push({ rawMessage, receiverLabel, error });
      },
      onOutboundWire(direction, status, payload, note) {
        outboundEvents.push({ direction, status, payload, note });
      },
    });

    const hostSent = router.dispatchFromHost({
      type: "ROUTE_SYNC",
      source: "host",
      timestamp: 1764620001000,
      path: "/workspace/specs",
      navigationMode: "navigation-api",
    });
    assert.equal(hostSent, true);
    assert.equal(validEvents.length, 1);
    assert.equal(validEvents[0].receiverLabel, "PANE_BUS");
    assert.equal(state.currentPath, "/workspace/specs");
    assert.equal(state.navigationCount, 1);

    const paneSent = router.dispatchFromPane({
      type: "PIN_NOTE",
      source: "pip",
      timestamp: 1764620002000,
      path: "/workspace/specs",
      note: { id: "pane-note-1", text: "Pinned from floating pane" },
    });
    assert.equal(paneSent, true);
    assert.equal(validEvents.length, 2);
    assert.equal(validEvents[1].receiverLabel, "HOST_BUS");
    assert.equal(state.pinnedNotes.length, 1);
    assert.equal(invalidEvents.length, 0);

    router.destroy();
  });

  it("delivers #btn-simulate-invalid onto paneChannel with hostSenderId and logs REJECTED in single-tab mode", () => {
    const hub = createMockBroadcastHub();
    const hostChannel = hub.openHandle();
    const paneChannel = hub.openHandle();

    let state = createInitialCoprocessorState("/");
    const validEvents = [];
    const invalidEvents = [];
    const outboundEvents = [];

    const router = createChannelRouter({
      hostChannel,
      paneChannel,
      hostSenderId: "host-single",
      paneSenderId: "pane-single",
      onValidMessage(message, receiverLabel) {
        validEvents.push({ message, receiverLabel });
        state = applyCoprocessorState(state, message);
      },
      onInvalidMessage(rawMessage, receiverLabel, error) {
        invalidEvents.push({ rawMessage, receiverLabel, error });
      },
      onOutboundWire(direction, status, payload, note) {
        outboundEvents.push({ direction, status, payload, note });
      },
    });

    const frame = router.dispatchSimulatedInvalid();
    assert.equal(frame.senderId, "host-single");
    assert.equal(outboundEvents.length, 1);
    assert.equal(outboundEvents[0].status, "SIM_INVALID");
    assert.equal(validEvents.length, 0);
    assert.equal(invalidEvents.length, 1);
    assert.equal(invalidEvents[0].receiverLabel, "PANE_BUS");
    assert.match(invalidEvents[0].error, /known workspace route/);
    assert.equal(state.eventSeq, 0);

    router.destroy();
  });

  it("handles cross-tab ROUTE_SYNC exactly once without double-delivering on paneChannel", () => {
    const hub = createMockBroadcastHub();
    const hostChannel = hub.openHandle();
    const paneChannel = hub.openHandle();
    const peerTabChannel = hub.openHandle();

    let state = createInitialCoprocessorState("/");
    const receivedBy = [];

    const router = createChannelRouter({
      hostChannel,
      paneChannel,
      hostSenderId: "host-tabA",
      paneSenderId: "pane-tabA",
      onValidMessage(message, receiverLabel) {
        receivedBy.push(receiverLabel);
        state = applyCoprocessorState(state, message);
      },
      onInvalidMessage() {},
      onOutboundWire() {},
    });

    peerTabChannel.postMessage({
      type: "ROUTE_SYNC",
      source: "tab",
      timestamp: 1764620003000,
      path: "/workspace/audit",
      navigationMode: "full-reload",
      senderId: "host-tabB",
    });

    assert.deepEqual(receivedBy, ["HOST_BUS"]);
    assert.equal(state.currentPath, "/workspace/audit");
    assert.equal(state.navigationCount, 1);

    router.destroy();
  });

  it("measures live BroadcastChannel handshake latency and reports failure when channel is absent", async () => {
    const hub = createMockBroadcastHub();
    const hostChannel = hub.openHandle();
    const paneChannel = hub.openHandle();

    const router = createChannelRouter({
      hostChannel,
      paneChannel,
      hostSenderId: "host-probe",
      paneSenderId: "pane-probe",
      onValidMessage() {},
      onInvalidMessage() {},
      onOutboundWire() {},
    });

    const okResult = await router.probeHandshake("/", 250);
    assert.equal(okResult.ok, true);
    assert.ok(okResult.latencyMs >= 0);
    router.destroy();

    const offlineRouter = createChannelRouter({
      hostChannel: null,
      paneChannel: null,
      hostSenderId: "host-off",
      paneSenderId: "pane-off",
      onValidMessage() {},
      onInvalidMessage() {},
      onOutboundWire() {},
    });
    const failResult = await offlineRouter.probeHandshake("/", 50);
    assert.equal(failResult.ok, false);
    assert.match(failResult.error ?? "", /unavailable/i);
    offlineRouter.destroy();
  });
});

describe("Real executable RUN_CHECK runtime probes", () => {
  it("evaluates overview-pip-capability for top-level pass, framed failure, and missing API failure", async () => {
    const pass = await executeRuntimeProbe("overview-pip-capability", makeBaseProbeContext());
    assert.equal(pass.status, "passed");

    const framedFail = await executeRuntimeProbe(
      "overview-pip-capability",
      makeBaseProbeContext({ isFramed: true })
    );
    assert.equal(framedFail.status, "failed");
    assert.match(framedFail.detail, /framed/i);

    const apiFail = await executeRuntimeProbe(
      "overview-pip-capability",
      makeBaseProbeContext({ hasDocumentPipApi: false })
    );
    assert.equal(apiFail.status, "failed");
    assert.match(apiFail.detail, /unavailable/i);
  });

  it("evaluates overview-channel-handshake and overview-container-query for both pass and fail", async () => {
    const hsPass = await executeRuntimeProbe("overview-channel-handshake", makeBaseProbeContext());
    assert.equal(hsPass.status, "passed");
    assert.match(hsPass.detail, /3ms/);

    const hsFail = await executeRuntimeProbe(
      "overview-channel-handshake",
      makeBaseProbeContext({
        probeHandshake: async () => ({ ok: false, latencyMs: 250, error: "Handshake timed out" }),
      })
    );
    assert.equal(hsFail.status, "failed");
    assert.match(hsFail.detail, /timed out/i);

    const cqPass = await executeRuntimeProbe("overview-container-query", makeBaseProbeContext());
    assert.equal(cqPass.status, "passed");
    assert.match(cqPass.detail, /356px/);

    const cqWideFail = await executeRuntimeProbe(
      "overview-container-query",
      makeBaseProbeContext({
        measureContainerLayout: () => ({ widthPx: 440, statsColumns: 3, compactActive: false }),
      })
    );
    assert.equal(cqWideFail.status, "failed");
    assert.match(cqWideFail.detail, /440px/);
  });

  it("evaluates specs-* probes for user activation, origin isolation, and Navigation API mode", async () => {
    const uaPass = await executeRuntimeProbe("specs-user-activation", makeBaseProbeContext());
    assert.equal(uaPass.status, "passed");

    const uaFail = await executeRuntimeProbe(
      "specs-user-activation",
      makeBaseProbeContext({ userActivation: { isActive: false, hasBeenActive: true } })
    );
    assert.equal(uaFail.status, "failed");
    assert.match(uaFail.detail, /isActive=false/);

    const isoPass = await executeRuntimeProbe("specs-channel-isolation", makeBaseProbeContext());
    assert.equal(isoPass.status, "passed");

    const isoFail = await executeRuntimeProbe(
      "specs-channel-isolation",
      makeBaseProbeContext({ origin: "null" })
    );
    assert.equal(isoFail.status, "failed");

    const navPass = await executeRuntimeProbe("specs-navigation-intercept", makeBaseProbeContext());
    assert.equal(navPass.status, "passed");

    const navToggledFail = await executeRuntimeProbe(
      "specs-navigation-intercept",
      makeBaseProbeContext({ useNavigationApi: false })
    );
    assert.equal(navToggledFail.status, "failed");
  });

  it("evaluates audit-* probes for CSP directives, DOM safety, and docked fallback", async () => {
    const cspPass = await executeRuntimeProbe("audit-csp-headers", makeBaseProbeContext());
    assert.equal(cspPass.status, "passed");

    const cspFail = await executeRuntimeProbe(
      "audit-csp-headers",
      makeBaseProbeContext({ getCspHeader: async () => "default-src 'self'; script-src 'self';" })
    );
    assert.equal(cspFail.status, "failed");
    assert.match(cspFail.detail, /object-src 'none'/);

    const domPass = await executeRuntimeProbe("audit-zero-innerhtml", makeBaseProbeContext());
    assert.equal(domPass.status, "passed");

    const domFail = await executeRuntimeProbe(
      "audit-zero-innerhtml",
      makeBaseProbeContext({
        scanDomSafety: () => ({ scannedElements: 50, inlineScripts: 1, inlineEventAttrs: 2 }),
      })
    );
    assert.equal(domFail.status, "failed");

    const fbPass = await executeRuntimeProbe("audit-pip-fallback", makeBaseProbeContext());
    assert.equal(fbPass.status, "passed");

    const fbFail = await executeRuntimeProbe(
      "audit-pip-fallback",
      makeBaseProbeContext({
        inspectDockedFallback: () => ({
          dockedElementPresent: false,
          activeSurface: "docked",
          mounted: false,
        }),
      })
    );
    assert.equal(fbFail.status, "failed");
  });

  it("evaluates notes-* probes for cross-route retention, CLEAR_NOTES invariant, and wire trace", async () => {
    const stateWithCrossNote = applyCoprocessorState(createInitialCoprocessorState("/workspace/notes"), {
      type: "PIN_NOTE",
      source: "host",
      timestamp: 1764620005000,
      path: "/workspace/specs",
      note: { id: "spec-1", text: "Retained across routes" },
    });

    const retPass = await executeRuntimeProbe(
      "notes-cross-route-retention",
      makeBaseProbeContext({ state: stateWithCrossNote })
    );
    assert.equal(retPass.status, "passed");

    const retFail = await executeRuntimeProbe(
      "notes-cross-route-retention",
      makeBaseProbeContext({ state: createInitialCoprocessorState("/workspace/notes") })
    );
    assert.equal(retFail.status, "failed");

    const clearPass = await executeRuntimeProbe("notes-clear-invariant", makeBaseProbeContext());
    assert.equal(clearPass.status, "passed");

    const clearFail = await executeRuntimeProbe(
      "notes-clear-invariant",
      makeBaseProbeContext({ checkStorageAccess: () => false })
    );
    assert.equal(clearFail.status, "failed");

    const tracePass = await executeRuntimeProbe("notes-export-trace", makeBaseProbeContext());
    assert.equal(tracePass.status, "passed");

    const traceFail = await executeRuntimeProbe(
      "notes-export-trace",
      makeBaseProbeContext({ wireEntries: [] })
    );
    assert.equal(traceFail.status, "failed");

    // Every canonical route checklist ID must be registered and return non-empty detail.
    for (const route of WORKSPACE_ROUTES) {
      for (const item of route.checklist) {
        const res = await executeRuntimeProbe(
          item.id,
          makeBaseProbeContext({ state: stateWithCrossNote })
        );
        assert.ok(res.status === "passed" || res.status === "failed");
        assert.ok(res.detail.length > 0 && res.detail.length <= 240);
      }
    }
  });
});

describe("Host DOM selection normalization and reversible highlight/undo stack", () => {
  it("normalizes selected text and maintains LIFO reversible highlight undo stack", () => {
    assert.equal(normalizeSelectedText("  hello   \n  world  "), "hello world");
    assert.equal(normalizeSelectedText("   "), "");

    const store = createHostHighlightStore();
    const res1 = store.applyHighlight(null, null, "/", {
      text: "Document Picture-in-Picture window",
      routePath: "/",
      spanId: "span-overview-pip-surface",
    });
    assert.equal(res1.ok, true);
    assert.equal(store.getStack().length, 1);

    const res2 = store.applyHighlight(null, null, "/workspace/specs", {
      text: "NavigateEvent.intercept",
      routePath: "/workspace/specs",
      spanId: "span-specs-nav-api",
    });
    assert.equal(res2.ok, true);
    assert.equal(store.getStack().length, 2);

    const undone2 = store.undoLast(null, "/workspace/specs");
    assert.equal(undone2.ok, true);
    assert.equal(undone2.undone?.routePath, "/workspace/specs");
    assert.equal(store.getStack().length, 1);

    const undone1 = store.undoLast(null, "/");
    assert.equal(undone1.ok, true);
    assert.equal(undone1.undone?.routePath, "/");
    assert.equal(store.getStack().length, 0);

    const emptyUndo = store.undoLast(null, "/");
    assert.equal(emptyUndo.ok, false);
  });
});

describe("Static language and CSS hygiene", () => {
  it("avoids anthropomorphic terms and unused legacy CSS selectors", () => {
    const textFiles = [
      "../src/worker.ts",
      "../src/templates.ts",
      "../public/app.js",
      "../public/lib/coprocessor-protocol.js",
      "../public/lib/runtime-probes.js",
      "../public/lib/channel-router.js",
      "../public/lib/host-dom-actions.js",
    ];
    const anthroRe = /\b(thinks|believes|knows|understands|wants|learns|remembers|brain)\b/i;
    for (const rel of textFiles) {
      const src = readFileSync(new URL(rel, import.meta.url), "utf8");
      assert.equal(anthroRe.test(src), false, `Anthropomorphic wording found in ${rel}`);
    }

    const stylesCss = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
    const pipCss = readFileSync(new URL("../public/pip-pane.css", import.meta.url), "utf8");
    const appJs = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

    assert.equal(stylesCss.includes(".concept-grid"), false, "Unused .concept-grid should be removed");
    assert.equal(appJs.includes("dockedWidthPreview"), false, "Unused dockedWidthPreview should be removed");
    assert.ok(stylesCss.includes("container: arch-diagram / inline-size;"));
    assert.ok(stylesCss.includes("@container arch-diagram"));
    assert.ok(stylesCss.includes(':root[data-embed="1"]'));
    assert.ok(stylesCss.includes("color-scheme: light dark;"));
    assert.ok(stylesCss.includes("#1c1a17"));
    assert.ok(pipCss.includes("color-scheme: light dark;"));
    assert.ok(pipCss.includes("#1c1a17"));
  });
});
