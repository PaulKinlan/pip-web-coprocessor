export const CHANNEL_NAME = "pip_coprocessor_bus";
export const STORAGE_KEY = "pip_coprocessor_state_v1";

export const VALID_MESSAGE_TYPES = Object.freeze([
  "ROUTE_SYNC",
  "PIN_NOTE",
  "RUN_CHECK",
  "CLEAR_NOTES",
  "PING_COPROCESSOR",
]);

export const VALID_SOURCES = Object.freeze(["host", "pip", "docked", "tab"]);

export const VALID_NAVIGATION_MODES = Object.freeze([
  "navigation-api",
  "full-reload",
  "history",
  "initial",
]);

export const VALID_CHECK_STATUSES = Object.freeze(["pending", "passed", "failed"]);

export const WORKSPACE_ROUTES = Object.freeze([
  Object.freeze({
    path: "/",
    id: "overview",
    navLabel: "Overview",
    title: "Coprocessor Workspace Overview",
    subtitle:
      "Demonstrates a Document Picture-in-Picture tool pane synchronized across workspace routes via BroadcastChannel and the Navigation API.",
    documentRole: "Primary Workspace Entry",
    checklist: Object.freeze([
      Object.freeze({
        id: "overview-pip-capability",
        label: "Detect Document PiP capability",
        promptRule: "Check 'documentPictureInPicture' in window before invoking requestWindow().",
        expectedSignal: "Feature flag resolved",
      }),
      Object.freeze({
        id: "overview-channel-handshake",
        label: "Verify BroadcastChannel handshake",
        promptRule: "Dispatch PING_COPROCESSOR across pip_coprocessor_bus and confirm peer state sync.",
        expectedSignal: "Channel bus acknowledged",
      }),
      Object.freeze({
        id: "overview-container-query",
        label: "Inspect narrow container layout",
        promptRule: "Verify @container (max-width: 380px) stacks controls inside the 420x520 PiP pane.",
        expectedSignal: "Container query active",
      }),
    ]),
    spans: Object.freeze([
      Object.freeze({
        id: "span-overview-prompt-ext",
        section: "Essay Context",
        tag: "architecture",
        excerpt:
          "Browser sidecar extensions operate as prompt checklists bound to the focused document DOM and selected spans.",
        detail:
          "An origin-scoped Document PiP window holds the prompt checklist outside the page flow and syncs route state over BroadcastChannel.",
      }),
      Object.freeze({
        id: "span-overview-pip-surface",
        section: "Runtime Surface",
        tag: "document-pip",
        excerpt:
          "window.documentPictureInPicture.requestWindow({ width: 420, height: 520 }) opens an always-on-top HTMLDocument owned by the opener.",
        detail:
          "The returned Window inherits the opener origin, allowing shared stylesheets and same-origin BroadcastChannel messaging.",
      }),
      Object.freeze({
        id: "span-overview-nav-boundary",
        section: "Navigation Boundary",
        tag: "navigation-api",
        excerpt:
          "navigation.addEventListener('navigate', ...) intercepts same-origin transitions so the opener Document remains alive as location.pathname updates.",
        detail:
          "Full-document reloads unload the opener and close any opener-owned PiP window; secondary tabs sync across full reloads via BroadcastChannel.",
      }),
    ]),
  }),
  Object.freeze({
    path: "/workspace/specs",
    id: "specs",
    navLabel: "Specs",
    title: "Platform API Specifications",
    subtitle:
      "Normative runtime constraints for Document Picture-in-Picture, BroadcastChannel, and the Navigation API.",
    documentRole: "Specification Reference",
    checklist: Object.freeze([
      Object.freeze({
        id: "specs-user-activation",
        label: "Check user-activation gate",
        promptRule: "Confirm requestWindow() executes only inside a transient user activation handler.",
        expectedSignal: "Activation gate enforced",
      }),
      Object.freeze({
        id: "specs-channel-isolation",
        label: "Verify origin-scoped channel isolation",
        promptRule: "Confirm BroadcastChannel('pip_coprocessor_bus') rejects payloads failing schema validation.",
        expectedSignal: "Schema validator enforced",
      }),
      Object.freeze({
        id: "specs-navigation-intercept",
        label: "Audit Navigation API intercept()",
        promptRule: "Check event.canIntercept, event.hashChange, and event.downloadRequest before calling intercept().",
        expectedSignal: "Navigation guard verified",
      }),
    ]),
    spans: Object.freeze([
      Object.freeze({
        id: "span-specs-pip-constraints",
        section: "Document PiP Spec",
        tag: "spec-constraint",
        excerpt:
          "Document Picture-in-Picture requires transient user activation, starts at about:blank on the opener origin, and closes when the opener unloads.",
        detail:
          "External <link rel='stylesheet'> nodes are cloned into pipWindow.document.head so CSS container queries adapt identically.",
      }),
      Object.freeze({
        id: "span-specs-broadcast-semantics",
        section: "BroadcastChannel Spec",
        tag: "spec-constraint",
        excerpt:
          "BroadcastChannel.postMessage() delivers structured-cloned payloads to every other handle on the same origin and channel name, excluding the sender handle.",
        detail:
          "Separate channel instances for the host page and the coprocessor pane transmit live state transitions over the browser bus.",
      }),
      Object.freeze({
        id: "span-specs-nav-api",
        section: "Navigation API Spec",
        tag: "spec-constraint",
        excerpt:
          "NavigateEvent.intercept({ handler }) updates URL and history state without tearing down the opener JavaScript execution context.",
        detail:
          "Each intercepted route fetches the edge-rendered HTML document, swaps the workspace landmark, and emits ROUTE_SYNC.",
      }),
    ]),
  }),
  Object.freeze({
    path: "/workspace/audit",
    id: "audit",
    navLabel: "Audit",
    title: "DOM, CSP & Origin Audit",
    subtitle:
      "Inspects edge response headers, Content-Security-Policy frame boundaries, and container-query adaptation rules.",
    documentRole: "Security & Policy Inspector",
    checklist: Object.freeze([
      Object.freeze({
        id: "audit-csp-headers",
        label: "Validate edge CSP headers",
        promptRule: "Inspect Content-Security-Policy for script-src 'self' and the frame-ancestors allowlist.",
        expectedSignal: "CSP header verified",
      }),
      Object.freeze({
        id: "audit-zero-innerhtml",
        label: "Confirm zero innerHTML DOM writes",
        promptRule: "Verify dynamic views build nodes exclusively via createElement, createTextNode, and textContent.",
        expectedSignal: "Safe DOM construction",
      }),
      Object.freeze({
        id: "audit-pip-fallback",
        label: "Test docked fallback mode",
        promptRule: "Verify #docked-coprocessor retains full functionality when documentPictureInPicture is unavailable.",
        expectedSignal: "Docked mode operational",
      }),
    ]),
    spans: Object.freeze([
      Object.freeze({
        id: "span-audit-csp-frame",
        section: "CSP Frame Policy",
        tag: "security",
        excerpt:
          "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*; allows blog embedding while blocking arbitrary origins.",
        detail:
          "Inside cross-origin iframes where Document PiP is restricted, the client switches cleanly to Docked BroadcastChannel Mode.",
      }),
      Object.freeze({
        id: "span-audit-dom-hygiene",
        section: "DOM Construction",
        tag: "security",
        excerpt:
          "All dynamic spans, wire frames, and pinned notes are created with document.createElement() and .textContent without HTML string parsing.",
        detail:
          "Avoiding innerHTML removes DOM injection risks when echoing route titles, notes, or BroadcastChannel frames.",
      }),
      Object.freeze({
        id: "span-audit-container-rules",
        section: "CSS Container Queries",
        tag: "layout",
        excerpt:
          "The coprocessor root declares container-type: inline-size so @container (max-width: 380px) collapses multi-column grids into single-column stacks.",
        detail:
          "Container-width styling makes the pane adapt consistently inside a 420px PiP window or a docked sidebar.",
      }),
    ]),
  }),
  Object.freeze({
    path: "/workspace/notes",
    id: "notes",
    navLabel: "Notes",
    title: "Pinned Notes & Findings Ledger",
    subtitle:
      "Aggregates document spans pinned across workspace routes and tracks synchronized verification runs.",
    documentRole: "Cross-Route Notes Store",
    checklist: Object.freeze([
      Object.freeze({
        id: "notes-cross-route-retention",
        label: "Verify cross-route note retention",
        promptRule: "Confirm notes pinned on /workspace/specs or /workspace/audit stay visible after navigating to /workspace/notes.",
        expectedSignal: "Notes retained across routes",
      }),
      Object.freeze({
        id: "notes-clear-invariant",
        label: "Verify CLEAR_NOTES scope invariant",
        promptRule: "Confirm clearing notes from the coprocessor pane clears both the host ledger and peer tabs.",
        expectedSignal: "Clear message synchronized",
      }),
      Object.freeze({
        id: "notes-export-trace",
        label: "Inspect wire protocol history",
        promptRule: "Confirm every PIN_NOTE mutation emits a schema-validated payload in the BroadcastChannel wire log.",
        expectedSignal: "Wire trace complete",
      }),
    ]),
    spans: Object.freeze([
      Object.freeze({
        id: "span-notes-super-app",
        section: "Super App Pattern",
        tag: "architecture",
        excerpt:
          "Cross-route persistence separates the stateful floating tool shell from stateless edge-rendered document routes.",
        detail:
          "Pages remain standard linkable URLs streamed by Cloudflare Workers while the coprocessor retains task context.",
      }),
      Object.freeze({
        id: "span-notes-schema-guard",
        section: "Protocol Invariant",
        tag: "protocol",
        excerpt:
          "Every PIN_NOTE frame carries a valid route path, bounded text (1..500 chars), source label, and finite epoch timestamp.",
        detail:
          "Malformed messages received on BroadcastChannel are rejected by validateCoprocessorMessage() before reaching the reducer.",
      }),
      Object.freeze({
        id: "span-notes-multi-tab",
        section: "Multi-Tab Sync",
        tag: "broadcast",
        excerpt:
          "Opening any workspace route in a second browser tab broadcasts ROUTE_SYNC on pip_coprocessor_bus to update the active PiP window.",
        detail:
          "State snapshots in localStorage seed newly opened tabs while BroadcastChannel streams live incremental transitions.",
      }),
    ]),
  }),
]);

/** @type {Map<string, (typeof WORKSPACE_ROUTES)[number]>} */
export const ROUTE_BY_PATH = new Map(WORKSPACE_ROUTES.map((route) => [route.path, route]));

/**
 * Normalize pathname (stripping trailing slash unless root) and return route descriptor or null.
 * @param {unknown} pathname
 */
export function getRouteByPath(pathname) {
  if (typeof pathname !== "string") return null;
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return ROUTE_BY_PATH.get(trimmed) ?? null;
}

/**
 * Create a clean initial coprocessor state for a valid workspace route path.
 * @param {string} [initialPath="/"]
 */
export function createInitialCoprocessorState(initialPath = "/") {
  const route = getRouteByPath(initialPath) ?? WORKSPACE_ROUTES[0];
  /** @type {Record<string, Record<string, { status: string, runCount: number, lastRunAt: number | null, source: string | null, detail: string | null }>>} */
  const checklists = {};
  for (const r of WORKSPACE_ROUTES) {
    /** @type {Record<string, { status: string, runCount: number, lastRunAt: number | null, source: string | null, detail: string | null }>} */
    const entries = {};
    for (const item of r.checklist) {
      entries[item.id] = {
        status: "pending",
        runCount: 0,
        lastRunAt: null,
        source: null,
        detail: null,
      };
    }
    checklists[r.path] = entries;
  }

  return {
    currentPath: route.path,
    navigationCount: 0,
    /** @type {Array<{ id: string, path: string, text: string, spanId: string | null, tag: string, pinnedAt: number, source: string }>} */
    pinnedNotes: [],
    checklists,
    /** @type {{ type: string, source: string, timestamp: number, summary: string } | null} */
    lastCommand: null,
    pingCount: 0,
    /** @type {number | null} */
    lastPingAt: null,
    eventSeq: 0,
  };
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate a BroadcastChannel coprocessor protocol message and enforce schema invariants.
 * @param {unknown} msg
 * @returns {import("./coprocessor-protocol.d.ts").CoprocessorValidationResult}
 */
export function validateCoprocessorMessage(msg) {
  if (!isPlainObject(msg)) {
    return { valid: false, error: "Message must be a non-null plain object." };
  }

  if (typeof msg.type !== "string" || !/** @type {readonly string[]} */ (VALID_MESSAGE_TYPES).includes(msg.type)) {
    return {
      valid: false,
      error: `Invalid message type: ${String(msg.type)}. Expected one of ${VALID_MESSAGE_TYPES.join(", ")}.`,
    };
  }

  if (typeof msg.source !== "string" || !/** @type {readonly string[]} */ (VALID_SOURCES).includes(msg.source)) {
    return {
      valid: false,
      error: `Invalid source: ${String(msg.source)}. Expected one of ${VALID_SOURCES.join(", ")}.`,
    };
  }
  const source = /** @type {import("./coprocessor-protocol.d.ts").CoprocessorSource} */ (msg.source);

  if (typeof msg.timestamp !== "number" || !Number.isFinite(msg.timestamp) || msg.timestamp <= 0) {
    return {
      valid: false,
      error: "Message timestamp must be a positive finite number.",
    };
  }

  if (msg.senderId !== undefined) {
    if (typeof msg.senderId !== "string" || msg.senderId.trim().length === 0 || msg.senderId.length > 128) {
      return { valid: false, error: "Optional senderId must be a non-empty string up to 128 chars." };
    }
  }

  switch (msg.type) {
    case "ROUTE_SYNC": {
      const route = getRouteByPath(msg.path);
      if (!route) {
        return { valid: false, error: `ROUTE_SYNC path must be a known workspace route; got ${String(msg.path)}.` };
      }
      if (msg.navigationMode !== undefined) {
        if (typeof msg.navigationMode !== "string" || !/** @type {readonly string[]} */ (VALID_NAVIGATION_MODES).includes(msg.navigationMode)) {
          return {
            valid: false,
            error: `Invalid navigationMode: ${String(msg.navigationMode)}.`,
          };
        }
      }
      if (msg.documentTitle !== undefined) {
        if (typeof msg.documentTitle !== "string" || msg.documentTitle.length > 160) {
          return { valid: false, error: "Optional documentTitle must be a string up to 160 chars." };
        }
      }
      return {
        valid: true,
        message: {
          type: "ROUTE_SYNC",
          source,
          timestamp: msg.timestamp,
          path: /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath} */ (route.path),
          navigationMode: /** @type {import("./coprocessor-protocol.d.ts").NavigationMode} */ (msg.navigationMode ?? "navigation-api"),
          documentTitle: msg.documentTitle ?? route.title,
          ...(msg.senderId ? { senderId: msg.senderId } : {}),
        },
      };
    }

    case "PIN_NOTE": {
      const route = getRouteByPath(msg.path);
      if (!route) {
        return { valid: false, error: `PIN_NOTE path must be a known workspace route; got ${String(msg.path)}.` };
      }
      if (!isPlainObject(msg.note)) {
        return { valid: false, error: "PIN_NOTE requires a note object." };
      }
      if (typeof msg.note.id !== "string" || msg.note.id.trim().length === 0 || msg.note.id.length > 80) {
        return { valid: false, error: "PIN_NOTE note.id must be a non-empty string up to 80 chars." };
      }
      if (typeof msg.note.text !== "string") {
        return { valid: false, error: "PIN_NOTE note.text must be a string." };
      }
      const trimmedText = msg.note.text.trim();
      if (trimmedText.length === 0 || trimmedText.length > 500) {
        return { valid: false, error: "PIN_NOTE note.text must contain 1 to 500 non-whitespace characters." };
      }
      if (msg.note.spanId !== undefined) {
        if (typeof msg.note.spanId !== "string" || msg.note.spanId.trim().length === 0 || msg.note.spanId.length > 80) {
          return { valid: false, error: "Optional note.spanId must be a non-empty string up to 80 chars." };
        }
      }
      if (msg.note.tag !== undefined) {
        if (typeof msg.note.tag !== "string" || msg.note.tag.trim().length === 0 || msg.note.tag.length > 40) {
          return { valid: false, error: "Optional note.tag must be a non-empty string up to 40 chars." };
        }
      }
      return {
        valid: true,
        message: {
          type: "PIN_NOTE",
          source,
          timestamp: msg.timestamp,
          path: /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath} */ (route.path),
          note: {
            id: msg.note.id.trim(),
            text: trimmedText,
            ...(msg.note.spanId ? { spanId: msg.note.spanId.trim() } : {}),
            ...(msg.note.tag ? { tag: msg.note.tag.trim() } : {}),
          },
          ...(msg.senderId ? { senderId: msg.senderId } : {}),
        },
      };
    }

    case "RUN_CHECK": {
      const route = getRouteByPath(msg.path);
      if (!route) {
        return { valid: false, error: `RUN_CHECK path must be a known workspace route; got ${String(msg.path)}.` };
      }
      if (typeof msg.checkId !== "string" || msg.checkId.trim().length === 0) {
        return { valid: false, error: "RUN_CHECK requires a non-empty checkId." };
      }
      const checkExists = route.checklist.some((item) => item.id === msg.checkId);
      if (!checkExists) {
        return {
          valid: false,
          error: `Unknown checkId '${msg.checkId}' for route '${route.path}'.`,
        };
      }
      const rawStatus = msg.status ?? "passed";
      if (typeof rawStatus !== "string" || !/** @type {readonly string[]} */ (VALID_CHECK_STATUSES).includes(rawStatus)) {
        return {
          valid: false,
          error: `Invalid RUN_CHECK status: ${String(rawStatus)}. Expected pending, passed, or failed.`,
        };
      }
      const status = /** @type {import("./coprocessor-protocol.d.ts").CheckStatus} */ (rawStatus);
      if (msg.detail !== undefined) {
        if (typeof msg.detail !== "string" || msg.detail.length > 240) {
          return {
            valid: false,
            error: "Optional RUN_CHECK detail must be a string up to 240 chars.",
          };
        }
      }
      const trimmedDetail = typeof msg.detail === "string" ? msg.detail.trim() : "";
      return {
        valid: true,
        message: {
          type: "RUN_CHECK",
          source,
          timestamp: msg.timestamp,
          path: /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath} */ (route.path),
          checkId: msg.checkId,
          status,
          ...(trimmedDetail ? { detail: trimmedDetail } : {}),
          ...(msg.senderId ? { senderId: msg.senderId } : {}),
        },
      };
    }

    case "CLEAR_NOTES": {
      const scope = msg.scope ?? "all";
      if (scope !== "all" && scope !== "route") {
        return { valid: false, error: `Invalid CLEAR_NOTES scope: ${String(scope)}.` };
      }
      /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath | undefined} */
      let normalizedPath;
      if (scope === "route") {
        const route = getRouteByPath(msg.path);
        if (!route) {
          return { valid: false, error: "CLEAR_NOTES with scope='route' requires a valid workspace path." };
        }
        normalizedPath = /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath} */ (route.path);
      } else if (msg.path !== undefined) {
        const route = getRouteByPath(msg.path);
        if (!route) {
          return { valid: false, error: `Invalid CLEAR_NOTES path: ${String(msg.path)}.` };
        }
        normalizedPath = /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath} */ (route.path);
      }
      return {
        valid: true,
        message: {
          type: "CLEAR_NOTES",
          source,
          timestamp: msg.timestamp,
          scope,
          ...(normalizedPath ? { path: normalizedPath } : {}),
          ...(msg.senderId ? { senderId: msg.senderId } : {}),
        },
      };
    }

    case "PING_COPROCESSOR": {
      if (msg.nonce !== undefined) {
        if (typeof msg.nonce !== "string" || msg.nonce.trim().length === 0 || msg.nonce.length > 64) {
          return { valid: false, error: "Optional PING_COPROCESSOR nonce must be a non-empty string up to 64 chars." };
        }
      }
      /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath | undefined} */
      let normalizedActivePath;
      if (msg.activePath !== undefined) {
        const route = getRouteByPath(msg.activePath);
        if (!route) {
          return { valid: false, error: `Invalid PING_COPROCESSOR activePath: ${String(msg.activePath)}.` };
        }
        normalizedActivePath = /** @type {import("./coprocessor-protocol.d.ts").WorkspacePath} */ (route.path);
      }
      return {
        valid: true,
        message: {
          type: "PING_COPROCESSOR",
          source,
          timestamp: msg.timestamp,
          ...(msg.nonce ? { nonce: msg.nonce.trim() } : {}),
          ...(normalizedActivePath ? { activePath: normalizedActivePath } : {}),
          ...(msg.senderId ? { senderId: msg.senderId } : {}),
        },
      };
    }

    default:
      return { valid: false, error: "Unsupported message type." };
  }
}

/**
 * @param {Record<string, Record<string, { status: string, runCount: number, lastRunAt: number | null, source: string | null, detail: string | null }>>} checklists
 */
function cloneChecklists(checklists) {
  /** @type {Record<string, Record<string, { status: string, runCount: number, lastRunAt: number | null, source: string | null, detail: string | null }>>} */
  const next = {};
  for (const [routePath, checks] of Object.entries(checklists)) {
    next[routePath] = {};
    for (const [checkId, entry] of Object.entries(checks)) {
      next[routePath][checkId] = { ...entry };
    }
  }
  return next;
}

/**
 * Pure reducer applying a validated coprocessor message onto state.
 * Invalid messages leave previous state untouched.
 * @param {ReturnType<typeof createInitialCoprocessorState>} prevState
 * @param {unknown} rawMessage
 */
export function applyCoprocessorState(prevState, rawMessage) {
  const validation = validateCoprocessorMessage(rawMessage);
  if (!validation.valid) {
    return prevState;
  }
  const message = validation.message;
  const nextEventSeq = (prevState.eventSeq ?? 0) + 1;

  switch (message.type) {
    case "ROUTE_SYNC": {
      const shouldCount = message.navigationMode !== "initial";
      return {
        ...prevState,
        currentPath: message.path,
        navigationCount: prevState.navigationCount + (shouldCount ? 1 : 0),
        lastCommand: {
          type: "ROUTE_SYNC",
          source: message.source,
          timestamp: message.timestamp,
          summary: `Synced route ${message.path} (${message.navigationMode})`,
        },
        eventSeq: nextEventSeq,
      };
    }

    case "PIN_NOTE": {
      const nextNote = {
        id: message.note.id,
        path: message.path,
        text: message.note.text,
        spanId: message.note.spanId ?? null,
        tag: message.note.tag ?? "note",
        pinnedAt: message.timestamp,
        source: message.source,
      };
      const existingIdx = prevState.pinnedNotes.findIndex((n) => n.id === nextNote.id);
      const nextNotes =
        existingIdx >= 0
          ? prevState.pinnedNotes.map((n, idx) => (idx === existingIdx ? nextNote : n))
          : [...prevState.pinnedNotes, nextNote];

      return {
        ...prevState,
        pinnedNotes: nextNotes,
        lastCommand: {
          type: "PIN_NOTE",
          source: message.source,
          timestamp: message.timestamp,
          summary: `Pinned note ${nextNote.id} on ${message.path}`,
        },
        eventSeq: nextEventSeq,
      };
    }

    case "RUN_CHECK": {
      const nextChecklists = cloneChecklists(prevState.checklists);
      const routeChecks = nextChecklists[message.path] ?? {};
      const priorEntry = routeChecks[message.checkId] ?? {
        status: "pending",
        runCount: 0,
        lastRunAt: null,
        source: null,
        detail: null,
      };
      routeChecks[message.checkId] = {
        status: message.status ?? "passed",
        runCount: priorEntry.runCount + 1,
        lastRunAt: message.timestamp,
        source: message.source,
        detail: typeof message.detail === "string" ? message.detail : null,
      };
      nextChecklists[message.path] = routeChecks;

      return {
        ...prevState,
        checklists: nextChecklists,
        lastCommand: {
          type: "RUN_CHECK",
          source: message.source,
          timestamp: message.timestamp,
          summary: message.detail
            ? `Check ${message.checkId} -> ${message.status}: ${message.detail}`
            : `Check ${message.checkId} -> ${message.status}`,
        },
        eventSeq: nextEventSeq,
      };
    }

    case "CLEAR_NOTES": {
      const nextNotes =
        message.scope === "route" && message.path
          ? prevState.pinnedNotes.filter((n) => n.path !== message.path)
          : [];
      return {
        ...prevState,
        pinnedNotes: nextNotes,
        lastCommand: {
          type: "CLEAR_NOTES",
          source: message.source,
          timestamp: message.timestamp,
          summary:
            message.scope === "route" && message.path
              ? `Cleared notes for ${message.path}`
              : "Cleared all pinned notes",
        },
        eventSeq: nextEventSeq,
      };
    }

    case "PING_COPROCESSOR": {
      return {
        ...prevState,
        pingCount: (prevState.pingCount ?? 0) + 1,
        lastPingAt: message.timestamp,
        lastCommand: {
          type: "PING_COPROCESSOR",
          source: message.source,
          timestamp: message.timestamp,
          summary: message.nonce ? `Ping (${message.nonce})` : "Ping coprocessor bus",
        },
        eventSeq: nextEventSeq,
      };
    }

    default:
      return prevState;
  }
}

/**
 * Validate and normalize a persisted state snapshot (e.g. from localStorage).
 * Returns a fresh state initialized to fallbackPath if snapshot is invalid.
 * @param {unknown} snapshot
 * @param {string} [fallbackPath="/"]
 */
export function normalizeCoprocessorState(snapshot, fallbackPath = "/") {
  const base = createInitialCoprocessorState(fallbackPath);
  if (!isPlainObject(snapshot)) return base;

  const route = getRouteByPath(snapshot.currentPath);
  const currentPath = route ? route.path : base.currentPath;
  const navigationCount =
    typeof snapshot.navigationCount === "number" && Number.isInteger(snapshot.navigationCount) && snapshot.navigationCount >= 0
      ? snapshot.navigationCount
      : 0;
  const pingCount =
    typeof snapshot.pingCount === "number" && Number.isInteger(snapshot.pingCount) && snapshot.pingCount >= 0
      ? snapshot.pingCount
      : 0;
  const eventSeq =
    typeof snapshot.eventSeq === "number" && Number.isInteger(snapshot.eventSeq) && snapshot.eventSeq >= 0
      ? snapshot.eventSeq
      : 0;

  const pinnedNotes = Array.isArray(snapshot.pinnedNotes)
    ? snapshot.pinnedNotes.filter(
        (n) =>
          isPlainObject(n) &&
          typeof n.id === "string" &&
          n.id.length > 0 &&
          getRouteByPath(n.path) !== null &&
          typeof n.text === "string" &&
          n.text.trim().length > 0 &&
          typeof n.pinnedAt === "number" &&
          Number.isFinite(n.pinnedAt)
      )
    : [];

  const checklists = cloneChecklists(base.checklists);
  if (isPlainObject(snapshot.checklists)) {
    for (const r of WORKSPACE_ROUTES) {
      const savedRouteChecks = snapshot.checklists[r.path];
      if (!isPlainObject(savedRouteChecks)) continue;
      for (const item of r.checklist) {
        const entry = savedRouteChecks[item.id];
        if (
          isPlainObject(entry) &&
          typeof entry.status === "string" &&
          VALID_CHECK_STATUSES.includes(entry.status) &&
          typeof entry.runCount === "number" &&
          Number.isInteger(entry.runCount) &&
          entry.runCount >= 0
        ) {
          checklists[r.path][item.id] = {
            status: entry.status,
            runCount: entry.runCount,
            lastRunAt: typeof entry.lastRunAt === "number" && Number.isFinite(entry.lastRunAt) ? entry.lastRunAt : null,
            source: typeof entry.source === "string" ? entry.source : null,
            detail: typeof entry.detail === "string" && entry.detail.length <= 240 ? entry.detail : null,
          };
        }
      }
    }
  }

  const lastCommand =
    isPlainObject(snapshot.lastCommand) &&
    typeof snapshot.lastCommand.type === "string" &&
    typeof snapshot.lastCommand.source === "string" &&
    typeof snapshot.lastCommand.timestamp === "number" &&
    typeof snapshot.lastCommand.summary === "string"
      ? { ...snapshot.lastCommand }
      : null;

  return {
    currentPath,
    navigationCount,
    pinnedNotes,
    checklists,
    lastCommand,
    pingCount,
    lastPingAt:
      typeof snapshot.lastPingAt === "number" && Number.isFinite(snapshot.lastPingAt) ? snapshot.lastPingAt : null,
    eventSeq,
  };
}
