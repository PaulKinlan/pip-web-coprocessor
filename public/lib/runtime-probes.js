import {
  CHANNEL_NAME,
  STORAGE_KEY,
  applyCoprocessorState,
  createInitialCoprocessorState,
  validateCoprocessorMessage,
} from "./coprocessor-protocol.js";

/**
 * @typedef {import("./coprocessor-protocol.js").CoprocessorState} CoprocessorState
 * @typedef {import("./channel-router.js").HandshakeProbeResult} HandshakeProbeResult
 */

/**
 * @typedef {{
 *   status: "passed" | "failed";
 *   detail: string;
 * }} ProbeResult
 */

/**
 * @typedef {{
 *   hasDocumentPipApi: boolean;
 *   isFramed: boolean;
 *   hasBroadcastChannel: boolean;
 *   hasNavigationApi: boolean;
 *   useNavigationApi: boolean;
 *   origin: string;
 *   userActivation: { isActive: boolean; hasBeenActive: boolean } | null;
 *   probeHandshake: (activePath: string) => Promise<HandshakeProbeResult>;
 *   measureContainerLayout: () => { widthPx: number | null; statsColumns: number | null; compactActive: boolean };
 *   getCspHeader: () => Promise<string | null>;
 *   scanDomSafety: () => { scannedElements: number; inlineScripts: number; inlineEventAttrs: number };
 *   inspectDockedFallback: () => { dockedElementPresent: boolean; activeSurface: "document-pip" | "docked"; mounted: boolean };
 *   checkStorageAccess: () => boolean;
 *   state: CoprocessorState;
 *   wireEntries: ReadonlyArray<{ direction: string; status: string; payload: unknown }>;
 * }} RuntimeProbeContext
 */

/**
 * Truncate detail string safely to the 240-char RUN_CHECK protocol bound.
 * @param {string} value
 * @returns {string}
 */
function clampDetail(value) {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= 240) return clean;
  return `${clean.slice(0, 237)}...`;
}

/**
 * Execute a real runtime, DOM, network, CSP, BroadcastChannel, or @container probe
 * for a given checklist ID. Every probe can return either "passed" or "failed"
 * with concrete measured detail.
 *
 * @param {string} checkId
 * @param {RuntimeProbeContext} ctx
 * @returns {Promise<ProbeResult>}
 */
export async function executeRuntimeProbe(checkId, ctx) {
  switch (checkId) {
    case "overview-pip-capability": {
      if (!ctx.hasDocumentPipApi) {
        return {
          status: "failed",
          detail: clampDetail(
            "window.documentPictureInPicture.requestWindow is unavailable in this browser."
          ),
        };
      }
      if (ctx.isFramed) {
        return {
          status: "failed",
          detail: clampDetail(
            "Blocked in framed embed (window.self !== window.top); Document PiP requires a top-level browsing context."
          ),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          "window.documentPictureInPicture.requestWindow detected in a top-level browsing context."
        ),
      };
    }

    case "overview-channel-handshake": {
      if (!ctx.hasBroadcastChannel) {
        return {
          status: "failed",
          detail: clampDetail("BroadcastChannel API is unavailable in this browser runtime."),
        };
      }
      const result = await ctx.probeHandshake(ctx.state.currentPath);
      if (result.ok) {
        return {
          status: "passed",
          detail: clampDetail(
            `BroadcastChannel("${CHANNEL_NAME}") delivered PING_COPROCESSOR nonce in ${result.latencyMs}ms.`
          ),
        };
      }
      return {
        status: "failed",
        detail: clampDetail(
          result.error || `BroadcastChannel("${CHANNEL_NAME}") handshake failed.`
        ),
      };
    }

    case "overview-container-query": {
      const metrics = ctx.measureContainerLayout();
      if (metrics.widthPx === null) {
        return {
          status: "failed",
          detail: clampDetail("Coprocessor pane root element is not mounted for width measurement."),
        };
      }
      if (metrics.compactActive) {
        return {
          status: "passed",
          detail: clampDetail(
            `@container (max-width: 380px) active: measured ${metrics.widthPx}px, .coprocessor-stats uses ${metrics.statsColumns ?? 1} column.`
          ),
        };
      }
      return {
        status: "failed",
        detail: clampDetail(
          `Measured pane width ${metrics.widthPx}px (>380px, ${metrics.statsColumns ?? 3} columns); toggle <=380px or narrow the PiP window to activate @container.`
        ),
      };
    }

    case "specs-user-activation": {
      if (!ctx.userActivation) {
        return {
          status: "failed",
          detail: clampDetail("navigator.userActivation is not exposed in this runtime."),
        };
      }
      if (ctx.userActivation.isActive) {
        return {
          status: "passed",
          detail: clampDetail(
            `navigator.userActivation.isActive=true (hasBeenActive=${String(ctx.userActivation.hasBeenActive)}).`
          ),
        };
      }
      return {
        status: "failed",
        detail: clampDetail(
          `navigator.userActivation.isActive=false (hasBeenActive=${String(ctx.userActivation.hasBeenActive)}); requestWindow() requires active transient gesture.`
        ),
      };
    }

    case "specs-channel-isolation": {
      const originValid =
        typeof ctx.origin === "string" &&
        ctx.origin.length > 0 &&
        ctx.origin !== "null";
      const invalidCheck = validateCoprocessorMessage({
        type: "RUN_CHECK",
        source: "host",
        timestamp: Date.now(),
        path: "/workspace/nonexistent",
        checkId: "missing-check",
      });
      const validCheck = validateCoprocessorMessage({
        type: "PING_COPROCESSOR",
        source: "host",
        timestamp: Date.now(),
        nonce: "schema-probe",
      });

      if (!originValid) {
        return {
          status: "failed",
          detail: clampDetail(`Opaque or missing origin ("${ctx.origin}"); BroadcastChannel requires a non-opaque origin.`),
        };
      }
      if (invalidCheck.valid || !validCheck.valid) {
        return {
          status: "failed",
          detail: clampDetail("Schema validator failed self-check on invalid/valid test frames."),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          `Origin ${ctx.origin} verified; validator rejected malformed payload (${invalidCheck.error}).`
        ),
      };
    }

    case "specs-navigation-intercept": {
      if (!ctx.hasNavigationApi) {
        return {
          status: "failed",
          detail: clampDetail("window.navigation API is absent; routes use full-document reloads."),
        };
      }
      if (!ctx.useNavigationApi) {
        return {
          status: "failed",
          detail: clampDetail(
            "window.navigation is present, but Nav Mode is currently toggled to Full-Page Reload."
          ),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          "window.navigation.addEventListener('navigate') active with same-document intercept() enabled."
        ),
      };
    }

    case "audit-csp-headers": {
      const csp = await ctx.getCspHeader();
      if (!csp) {
        return {
          status: "failed",
          detail: clampDetail("No Content-Security-Policy header observed from edge response."),
        };
      }
      const missing = [];
      if (!csp.includes("script-src 'self'")) missing.push("script-src 'self'");
      if (!csp.includes("object-src 'none'")) missing.push("object-src 'none'");
      if (!csp.includes("frame-ancestors ")) missing.push("frame-ancestors");

      if (missing.length > 0) {
        return {
          status: "failed",
          detail: clampDetail(`Edge CSP header missing required directive(s): ${missing.join(", ")}.`),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          "Edge CSP verified: script-src 'self', object-src 'none', and frame-ancestors directives present."
        ),
      };
    }

    case "audit-zero-innerhtml": {
      const scan = ctx.scanDomSafety();
      if (scan.inlineScripts > 0 || scan.inlineEventAttrs > 0) {
        return {
          status: "failed",
          detail: clampDetail(
            `DOM audit failed across ${scan.scannedElements} elements: ${scan.inlineScripts} inline <script>, ${scan.inlineEventAttrs} on* handler attributes.`
          ),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          `Scanned ${scan.scannedElements} live DOM elements: 0 inline <script> blocks and 0 inline on* attributes.`
        ),
      };
    }

    case "audit-pip-fallback": {
      const fallback = ctx.inspectDockedFallback();
      if (!fallback.dockedElementPresent || !fallback.mounted) {
        return {
          status: "failed",
          detail: clampDetail(
            `Docked fallback missing: #docked-coprocessor present=${String(fallback.dockedElementPresent)}, mounted=${String(fallback.mounted)}.`
          ),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          `#docked-coprocessor mounted (active surface: ${fallback.activeSurface}); full controls operational without PiP.`
        ),
      };
    }

    case "notes-cross-route-retention": {
      const notes = ctx.state.pinnedNotes;
      const crossRouteNotes = notes.filter((n) => n.path !== "/workspace/notes");
      if (crossRouteNotes.length === 0) {
        return {
          status: "failed",
          detail: clampDetail(
            `0 notes from other routes currently retained (${notes.length} total); pin a span on /, /workspace/specs, or /workspace/audit.`
          ),
        };
      }
      const distinctRoutes = new Set(crossRouteNotes.map((n) => n.path));
      return {
        status: "passed",
        detail: clampDetail(
          `${crossRouteNotes.length} cross-route note(s) retained from ${[...distinctRoutes].join(", ")} across ${ctx.state.navigationCount} navigation(s).`
        ),
      };
    }

    case "notes-clear-invariant": {
      const now = Date.now();
      const s0 = createInitialCoprocessorState("/");
      const s1 = applyCoprocessorState(s0, {
        type: "PIN_NOTE",
        source: "host",
        timestamp: now,
        path: "/",
        note: { id: "probe-root", text: "root note" },
      });
      const s2 = applyCoprocessorState(s1, {
        type: "PIN_NOTE",
        source: "host",
        timestamp: now + 1,
        path: "/workspace/audit",
        note: { id: "probe-audit", text: "audit note" },
      });
      const sRouteCleared = applyCoprocessorState(s2, {
        type: "CLEAR_NOTES",
        source: "docked",
        timestamp: now + 2,
        scope: "route",
        path: "/",
      });
      const sAllCleared = applyCoprocessorState(sRouteCleared, {
        type: "CLEAR_NOTES",
        source: "docked",
        timestamp: now + 3,
        scope: "all",
      });

      const reducerOk =
        sRouteCleared.pinnedNotes.length === 1 &&
        sRouteCleared.pinnedNotes[0].path === "/workspace/audit" &&
        sAllCleared.pinnedNotes.length === 0;
      const storageOk = ctx.checkStorageAccess();

      if (!reducerOk || !storageOk) {
        return {
          status: "failed",
          detail: clampDetail(
            `CLEAR_NOTES invariant failed: reducerOk=${String(reducerOk)}, localStorageOk=${String(storageOk)}.`
          ),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          `Verified route-scoped + full CLEAR_NOTES reducer invariants and localStorage ("${STORAGE_KEY}") accessibility.`
        ),
      };
    }

    case "notes-export-trace": {
      const pinFrames = ctx.wireEntries.filter((entry) => {
        const p = /** @type {Record<string, unknown> | null} */ (
          entry.payload && typeof entry.payload === "object" ? entry.payload : null
        );
        return p?.type === "PIN_NOTE" && (entry.status === "VALID" || entry.status === "POST");
      });
      if (pinFrames.length === 0) {
        return {
          status: "failed",
          detail: clampDetail(
            `0 validated PIN_NOTE frames found in ${ctx.wireEntries.length} wire trace entries; pin a span or selection first.`
          ),
        };
      }
      return {
        status: "passed",
        detail: clampDetail(
          `Found ${pinFrames.length} schema-validated PIN_NOTE frame(s) across ${ctx.wireEntries.length} wire trace entries.`
        ),
      };
    }

    default:
      return {
        status: "failed",
        detail: clampDetail(`Unknown checkId "${checkId}": no executable probe registered.`),
      };
  }
}
