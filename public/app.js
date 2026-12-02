import {
  CHANNEL_NAME,
  STORAGE_KEY,
  WORKSPACE_ROUTES,
  applyCoprocessorState,
  createInitialCoprocessorState,
  getRouteByPath,
  normalizeCoprocessorState,
} from "./lib/coprocessor-protocol.js";
import { highlightElement } from "./lib/syntax-highlight.js";
import { createChannelRouter } from "./lib/channel-router.js";
import { executeRuntimeProbe } from "./lib/runtime-probes.js";
import {
  createHostHighlightStore,
  readLiveHostSelection,
} from "./lib/host-dom-actions.js";

/**
 * @typedef {import("./lib/coprocessor-protocol.js").CoprocessorSource} CoprocessorSource
 * @typedef {import("./lib/coprocessor-protocol.js").CoprocessorState} CoprocessorState
 * @typedef {import("./lib/coprocessor-protocol.js").WorkspacePath} WorkspacePath
 * @typedef {import("./lib/coprocessor-protocol.js").WorkspaceRoute} WorkspaceRoute
 * @typedef {import("./lib/host-dom-actions.js").CapturedHostSelection} CapturedHostSelection
 */

/**
 * @typedef {{
 *   update: (nextState: CoprocessorState) => void;
 *   destroy: () => void;
 *   getMeasuredWidth: () => number;
 *   measureLayout: () => { widthPx: number | null; statsColumns: number | null; compactActive: boolean };
 * }} CoprocessorPaneController
 */

const tabId =
  typeof crypto?.randomUUID === "function"
    ? crypto.randomUUID().slice(0, 8)
    : String(Math.floor(Math.random() * 1e8));

const HOST_SENDER_ID = `host-${tabId}`;
const PANE_SENDER_ID = `pane-${tabId}`;

const urlParams = new URLSearchParams(window.location.search);
const isEmbedParam = urlParams.get("embed") === "1";
const isFramed = window.self !== window.top;
const isEmbedMode = isEmbedParam || isFramed;

if (isEmbedMode) {
  document.documentElement.dataset.embed = "1";
}

const hasBroadcastChannel = "BroadcastChannel" in window;
const hasNavigationApi =
  "navigation" in window &&
  typeof window.navigation?.addEventListener === "function";
const hasDocumentPipApi =
  "documentPictureInPicture" in window &&
  typeof window.documentPictureInPicture?.requestWindow === "function";

const hostChannel = hasBroadcastChannel ? new BroadcastChannel(CHANNEL_NAME) : null;
const paneChannel = hasBroadcastChannel ? new BroadcastChannel(CHANNEL_NAME) : null;

const initialRoute =
  getRouteByPath(
    document.getElementById("workspace-main")?.dataset.routePath ?? window.location.pathname
  ) ?? WORKSPACE_ROUTES[0];

/** @type {CoprocessorState} */
let state = loadPersistedState(initialRoute.path);
let useNavigationApi = hasNavigationApi;
/** @type {Window | null} */
let pipWindowRef = null;
let pipFallbackReason = "";
/** @type {CapturedHostSelection | null} */
let cachedHostSelection = null;
let domActionStatus = "";
let activationProbeRunning = false;

/**
 * @type {{
 *   route: string;
 *   status: number;
 *   headers: Record<string, string | null>;
 *   apiPayload: unknown;
 * }}
 */
let lastEdgeMeta = {
  route: initialRoute.path,
  status: 200,
  headers: {},
  apiPayload: null,
};

/** @type {Array<{ time: string; direction: string; status: string; payload: unknown; note: string }>} */
const wireEntries = [];
/** @type {CoprocessorPaneController | null} */
let dockedController = null;
/** @type {CoprocessorPaneController | null} */
let pipController = null;

const highlightStore = createHostHighlightStore();

/**
 * @param {string} fallbackPath
 * @returns {CoprocessorState}
 */
function loadPersistedState(fallbackPath) {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialCoprocessorState(fallbackPath);
    const parsed = JSON.parse(raw);
    return normalizeCoprocessorState(parsed, fallbackPath);
  } catch {
    return createInitialCoprocessorState(fallbackPath);
  }
}

/**
 * @param {CoprocessorState} nextState
 */
function savePersistedState(nextState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}

/**
 * @param {number} epochMs
 * @returns {string}
 */
function formatTime(epochMs) {
  const date = new Date(epochMs);
  return date.toISOString().slice(11, 23);
}

/**
 * @param {string} direction
 * @param {string} status
 * @param {unknown} payload
 * @param {string} [note=""]
 */
function appendWireEntry(direction, status, payload, note = "") {
  wireEntries.unshift({
    time: formatTime(Date.now()),
    direction,
    status,
    payload,
    note,
  });
  if (wireEntries.length > 40) {
    wireEntries.length = 40;
  }
  renderWireInspector();
}

const channelRouter = createChannelRouter({
  hostChannel,
  paneChannel,
  hostSenderId: HOST_SENDER_ID,
  paneSenderId: PANE_SENDER_ID,
  onValidMessage: (message, receiverLabel) => {
    appendWireEntry(`← ${receiverLabel}`, "VALID", message);
    state = applyCoprocessorState(state, message);
    savePersistedState(state);
    renderAllViews();
  },
  onInvalidMessage: (rawMessage, receiverLabel, error) => {
    appendWireEntry(`← ${receiverLabel}`, "REJECTED", rawMessage, error);
  },
  onOutboundWire: (direction, status, payload, note = "") => {
    appendWireEntry(direction, status, payload, note);
  },
});

/**
 * Resolve safe postMessage targetOrigin for parent embed height bridge.
 * @returns {string}
 */
function resolveEmbedParentOrigin() {
  try {
    if (document.referrer) {
      const refUrl = new URL(document.referrer);
      const host = refUrl.hostname;
      if (
        host === "aifoc.us" ||
        host.endsWith(".aifoc.us") ||
        host === "localhost" ||
        host === "127.0.0.1"
      ) {
        return refUrl.origin;
      }
    }
  } catch {
    // Fall back to wildcard if referrer is empty or unparseable.
  }
  return "*";
}

function setupEmbedHeightBridge() {
  if (!isEmbedMode || !window.parent || window.parent === window) return;

  const targetOrigin = resolveEmbedParentOrigin();
  let lastPostedHeight = 0;
  let rafPending = false;

  const postHeight = () => {
    rafPending = false;
    const bodyHeight = Math.ceil(document.body.getBoundingClientRect().height);
    const docHeight = Math.ceil(document.documentElement.scrollHeight);
    const measured = Math.max(bodyHeight, docHeight);
    if (measured > 0 && Math.abs(measured - lastPostedHeight) >= 2) {
      lastPostedHeight = measured;
      try {
        window.parent.postMessage(
          { type: "aifocus:lab-height", height: measured },
          targetOrigin
        );
      } catch {
        // Ignore cross-origin messaging errors when parent denies targetOrigin.
      }
    }
  };

  const scheduleMeasure = () => {
    if (rafPending) return;
    rafPending = true;
    window.requestAnimationFrame(postHeight);
  };

  if ("ResizeObserver" in window) {
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(document.body);
  }
  window.addEventListener("load", scheduleMeasure, { once: true });
  scheduleMeasure();
}

function renderWireInspector() {
  const countEl = document.getElementById("wire-event-count");
  const codeEl = document.getElementById("wire-log-code");
  const stateSeqEl = document.getElementById("state-seq-label");
  const stateJsonEl = document.getElementById("state-json-code");

  if (countEl) {
    countEl.textContent = `${wireEntries.length} frame${wireEntries.length === 1 ? "" : "s"}`;
  }
  if (codeEl) {
    if (wireEntries.length === 0) {
      highlightElement(codeEl, `Listening on BroadcastChannel("${CHANNEL_NAME}")...`, "plain");
    } else {
      const formatted = wireEntries
        .map((entry) => {
          const header = `[${entry.time}] ${entry.direction} (${entry.status})${entry.note ? ` — ${entry.note}` : ""}`;
          return `${header}\n${JSON.stringify(entry.payload)}`;
        })
        .join("\n\n");
      highlightElement(codeEl, formatted, "wire");
    }
  }
  if (stateSeqEl) {
    stateSeqEl.textContent = `seq ${state.eventSeq} · navs ${state.navigationCount}`;
  }
  if (stateJsonEl) {
    const activeLayout = measureActivePaneLayout();
    highlightElement(
      stateJsonEl,
      JSON.stringify(
        {
          capabilities: {
            documentPictureInPicture: hasDocumentPipApi,
            isFramed,
            isEmbedMode,
            broadcastChannel: hasBroadcastChannel,
            navigationApi: hasNavigationApi,
            activeSurface: pipWindowRef ? "document-pip" : "docked",
            measuredPaneWidthPx: activeLayout.widthPx,
            statsColumns: activeLayout.statsColumns,
            containerBreakpointActive: activeLayout.compactActive,
            hostHighlightUndoDepth: highlightStore.getStack().length,
          },
          state,
        },
        null,
        2
      ),
      "json"
    );
  }
}

function renderEdgeHeadersInspector() {
  const routeLabelEl = document.getElementById("edge-route-label");
  const edgeCodeEl = document.getElementById("edge-headers-code");
  if (routeLabelEl) {
    routeLabelEl.textContent = lastEdgeMeta.route;
  }
  if (edgeCodeEl) {
    highlightElement(edgeCodeEl, JSON.stringify(lastEdgeMeta, null, 2), "json");
  }
}

function measureActivePaneLayout() {
  const controller = pipController ?? dockedController;
  if (!controller) {
    return { widthPx: null, statsColumns: null, compactActive: false };
  }
  return controller.measureLayout();
}

function scanLiveDomSafety() {
  /** @type {Document[]} */
  const docs = [document];
  if (pipWindowRef && !pipWindowRef.closed) {
    docs.push(pipWindowRef.document);
  }
  let scannedElements = 0;
  let inlineScripts = 0;
  let inlineEventAttrs = 0;

  for (const doc of docs) {
    const elements = doc.querySelectorAll("*");
    scannedElements += elements.length;
    for (const el of elements) {
      if (el.tagName === "SCRIPT" && !el.hasAttribute("src") && (el.textContent ?? "").trim().length > 0) {
        inlineScripts += 1;
      }
      for (const attr of el.attributes) {
        if (attr.name.toLowerCase().startsWith("on")) {
          inlineEventAttrs += 1;
        }
      }
    }
  }
  return { scannedElements, inlineScripts, inlineEventAttrs };
}

async function getLiveCspHeader() {
  const existing = lastEdgeMeta.headers["content-security-policy"];
  if (typeof existing === "string" && existing.length > 0) {
    return existing;
  }
  try {
    const response = await fetch("/api/routes", { method: "HEAD" });
    const csp = response.headers.get("content-security-policy");
    if (csp) {
      lastEdgeMeta.headers["content-security-policy"] = csp;
      renderEdgeHeadersInspector();
    }
    return csp;
  } catch {
    return null;
  }
}

function checkLocalStorageAccess() {
  try {
    const probeKey = `${STORAGE_KEY}_probe`;
    window.localStorage.setItem(probeKey, "1");
    const val = window.localStorage.getItem(probeKey);
    window.localStorage.removeItem(probeKey);
    return val === "1";
  } catch {
    return false;
  }
}

/**
 * Execute a real runtime probe and dispatch its measured result via BroadcastChannel.
 * @param {string} checkId
 * @param {CoprocessorSource} source
 * @param {WorkspacePath} routePath
 */
async function runProbeAndDispatch(checkId, source, routePath) {
  const ua = navigator.userActivation;
  const result = await executeRuntimeProbe(checkId, {
    hasDocumentPipApi,
    isFramed,
    hasBroadcastChannel,
    hasNavigationApi,
    useNavigationApi,
    origin: window.location.origin,
    userActivation: ua
      ? { isActive: Boolean(ua.isActive), hasBeenActive: Boolean(ua.hasBeenActive) }
      : null,
    probeHandshake: (activePath) => channelRouter.probeHandshake(activePath, 250),
    measureContainerLayout: measureActivePaneLayout,
    getCspHeader: getLiveCspHeader,
    scanDomSafety: scanLiveDomSafety,
    inspectDockedFallback: () => {
      const dockedEl = document.getElementById("docked-coprocessor");
      const mounted = Boolean(
        dockedEl &&
          (dockedEl.querySelector(".coprocessor-root") ||
            dockedEl.querySelector(".pip-active-placeholder"))
      );
      return {
        dockedElementPresent: Boolean(dockedEl),
        activeSurface: pipWindowRef ? "document-pip" : "docked",
        mounted,
      };
    },
    checkStorageAccess: checkLocalStorageAccess,
    state,
    wireEntries,
  });

  const payload = {
    type: "RUN_CHECK",
    source,
    timestamp: Date.now(),
    path: routePath,
    checkId,
    status: result.status,
    detail: result.detail,
  };

  if (source === "host") {
    channelRouter.dispatchFromHost(payload);
  } else {
    channelRouter.dispatchFromPane(payload);
  }
}

function updateEmbedBanner() {
  const bannerEl = document.getElementById("embed-pip-banner");
  const openStandaloneEl = document.getElementById("btn-embed-open-standalone");
  const surfacePillEl = document.getElementById("embed-surface-pill");
  const routePillEl = document.getElementById("embed-route-pill");

  if (bannerEl) {
    bannerEl.hidden = !isEmbedMode;
  }
  const activePath =
    document.getElementById("workspace-main")?.dataset.routePath ?? state.currentPath;
  if (openStandaloneEl instanceof HTMLAnchorElement) {
    const standaloneUrl = new URL(activePath, window.location.origin);
    openStandaloneEl.href = standaloneUrl.href;
  }
  if (surfacePillEl) {
    surfacePillEl.textContent = pipWindowRef
      ? "Document PiP Active"
      : "Docked BroadcastChannel";
  }
  if (routePillEl) {
    routePillEl.textContent = activePath;
  }
}

function updateStatusStrip() {
  const surfaceEl = document.getElementById("status-surface-mode");
  const navModeEl = document.getElementById("status-nav-mode");
  const activeRouteEl = document.getElementById("status-active-route");
  const launchBtn = document.getElementById("btn-launch-pip");
  const navBtn = document.getElementById("btn-toggle-nav-mode");

  if (surfaceEl) {
    if (pipWindowRef) {
      surfaceEl.textContent = "Document PiP Active (420×520)";
    } else if (hasDocumentPipApi && !isFramed && !pipFallbackReason) {
      surfaceEl.textContent = "Document PiP Available (Docked Ready)";
    } else {
      surfaceEl.textContent = pipFallbackReason
        ? `Docked BroadcastChannel Mode (${pipFallbackReason})`
        : isFramed
          ? "Docked BroadcastChannel Mode (Blocked in framed embed)"
          : "Docked BroadcastChannel Mode (No PiP API)";
    }
  }

  if (navModeEl) {
    if (!hasNavigationApi) {
      navModeEl.textContent = "Standard Reload (Navigation API absent)";
    } else if (useNavigationApi) {
      navModeEl.textContent = "Navigation API (Same-Document)";
    } else {
      navModeEl.textContent = "Full-Page Reload Mode (Manual)";
    }
  }

  if (activeRouteEl) {
    activeRouteEl.replaceChildren();
    const code = document.createElement("code");
    code.textContent = state.currentPath;
    activeRouteEl.appendChild(code);
  }

  if (launchBtn) {
    launchBtn.textContent = pipWindowRef
      ? "Close Document PiP"
      : hasDocumentPipApi && !isFramed
        ? "Open Document PiP (420×520)"
        : "Focus Docked Coprocessor";
  }

  if (navBtn instanceof HTMLButtonElement) {
    if (!hasNavigationApi) {
      navBtn.textContent = "Nav Mode: Standard Reload";
      navBtn.disabled = true;
      navBtn.setAttribute("aria-pressed", "false");
    } else {
      navBtn.disabled = false;
      navBtn.setAttribute("aria-pressed", useNavigationApi ? "true" : "false");
      navBtn.textContent = useNavigationApi
        ? "Nav Mode: Navigation API"
        : "Nav Mode: Full-Page Reload";
    }
  }

  updateEmbedBanner();
}

function renderHostWorkspaceView() {
  const mainEl = document.getElementById("workspace-main");
  if (!mainEl) return;

  const currentHostPath = mainEl.dataset.routePath ?? "/";
  const route = getRouteByPath(currentHostPath) ?? WORKSPACE_ROUTES[0];
  const pinnedIds = new Set(state.pinnedNotes.map((n) => n.spanId).filter(Boolean));

  /** @type {Map<string, HTMLElement>} */
  const spanCards = new Map();
  mainEl.querySelectorAll(".span-card").forEach((el) => {
    if (el instanceof HTMLElement && el.dataset.spanId) {
      spanCards.set(el.dataset.spanId, el);
    }
  });
  /** @type {Map<string, HTMLElement>} */
  const spanStates = new Map();
  mainEl.querySelectorAll("[data-span-state]").forEach((el) => {
    if (el instanceof HTMLElement && el.dataset.spanState) {
      spanStates.set(el.dataset.spanState, el);
    }
  });
  /** @type {Map<string, HTMLElement>} */
  const checkBadges = new Map();
  mainEl.querySelectorAll("[data-check-badge]").forEach((el) => {
    if (el instanceof HTMLElement && el.dataset.checkBadge) {
      checkBadges.set(el.dataset.checkBadge, el);
    }
  });
  /** @type {Map<string, HTMLElement>} */
  const checkDetails = new Map();
  mainEl.querySelectorAll("[data-check-detail]").forEach((el) => {
    if (el instanceof HTMLElement && el.dataset.checkDetail) {
      checkDetails.set(el.dataset.checkDetail, el);
    }
  });

  for (const span of route.spans) {
    const card = spanCards.get(span.id);
    const label = spanStates.get(span.id);
    const isPinned = pinnedIds.has(span.id);
    if (card) {
      card.classList.toggle("is-pinned", isPinned);
    }
    if (label) {
      label.textContent = isPinned ? "Pinned in Coprocessor" : "Not pinned";
    }
  }

  const routeChecks = state.checklists[route.path] ?? {};
  for (const item of route.checklist) {
    const badge = checkBadges.get(item.id);
    const detailEl = checkDetails.get(item.id);
    const entry = routeChecks[item.id];
    if (badge && entry) {
      badge.dataset.status = entry.status;
      badge.textContent =
        entry.runCount > 0 ? `${entry.status} (${entry.runCount}×)` : entry.status;
    }
    if (detailEl && entry) {
      if (entry.detail) {
        detailEl.hidden = false;
        detailEl.dataset.status = entry.status;
        detailEl.textContent = entry.detail;
      } else {
        detailEl.hidden = true;
        detailEl.textContent = "";
      }
    }
  }

  const ledgerEl = document.getElementById("host-notes-ledger");
  if (ledgerEl) {
    if (state.pinnedNotes.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-note";
      empty.textContent =
        "No notes pinned yet. Pin a document span above, capture selected text, or submit a note from the Coprocessor pane.";
      ledgerEl.replaceChildren(empty);
    } else {
      const fragment = document.createDocumentFragment();
      for (const note of [...state.pinnedNotes].reverse()) {
        const card = document.createElement("article");
        card.className = "ledger-note";

        const meta = document.createElement("div");
        meta.className = "ledger-note-meta";

        const routeTag = document.createElement("span");
        routeTag.className = "tag-pill";
        routeTag.textContent = note.path;

        const sourceSpan = document.createElement("span");
        sourceSpan.textContent = `source:${note.source} · tag:${note.tag} · ${formatTime(note.pinnedAt)}`;

        meta.append(routeTag, sourceSpan);

        const textEl = document.createElement("p");
        textEl.className = "ledger-note-text";
        textEl.textContent = note.text;

        card.append(meta, textEl);
        fragment.appendChild(card);
      }
      ledgerEl.replaceChildren(fragment);
    }
  }

  document.querySelectorAll(".workspace-nav .nav-tab").forEach((link) => {
    const href = link.getAttribute("data-route-link");
    const active = href === currentHostPath;
    link.classList.toggle("is-active", active);
    if (active) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });

  const openTabLink = document.getElementById("btn-open-tab");
  if (openTabLink) {
    openTabLink.setAttribute("href", currentHostPath);
  }
}

/**
 * Read active or cached host DOM selection inside #workspace-main.
 * @returns {CapturedHostSelection | null}
 */
function getEffectiveHostSelection() {
  const mainEl = document.getElementById("workspace-main");
  const routePath = mainEl?.dataset.routePath ?? state.currentPath;
  const live = readLiveHostSelection(window, mainEl, routePath);
  if (live) {
    cachedHostSelection = live;
    return live;
  }
  if (cachedHostSelection && cachedHostSelection.routePath === routePath) {
    return cachedHostSelection;
  }
  return null;
}

/**
 * Build and mount a reactive Coprocessor pane inside either Document PiP or #docked-coprocessor.
 * Uses only createElement / textContent / replaceChildren (zero innerHTML).
 *
 * @param {Document} doc
 * @param {HTMLElement} hostEl
 * @param {"pip" | "docked"} mode
 * @param {{ onDockBack?: () => void; onToggleWidth?: (btn: HTMLButtonElement) => void }} [options={}]
 * @returns {CoprocessorPaneController}
 */
function createCoprocessorPane(doc, hostEl, mode, options = {}) {
  const root = doc.createElement("section");
  root.className = "coprocessor-root";
  root.setAttribute("aria-label", "Coprocessor controls");

  const header = doc.createElement("header");
  header.className = "coprocessor-header";

  const titleGroup = doc.createElement("div");
  titleGroup.className = "coprocessor-title-group";

  const kicker = doc.createElement("span");
  kicker.className = "coprocessor-kicker";

  const titleEl = doc.createElement("h2");
  titleEl.className = "coprocessor-title";

  titleGroup.append(kicker, titleEl);

  const modePill = doc.createElement("span");
  modePill.className = "coprocessor-mode-pill";
  modePill.dataset.mode = mode;
  modePill.textContent = mode === "pip" ? "Document PiP Active" : "Docked BroadcastChannel";

  header.append(titleGroup, modePill);

  const statsRow = doc.createElement("div");
  statsRow.className = "coprocessor-stats";

  /** @param {string} labelText */
  function makeStat(labelText) {
    const box = doc.createElement("div");
    box.className = "coprocessor-stat-box";
    const label = doc.createElement("span");
    label.className = "coprocessor-stat-label";
    label.textContent = labelText;
    const val = doc.createElement("span");
    val.className = "coprocessor-stat-value";
    box.append(label, val);
    return { box, val };
  }

  const navStat = makeStat("Navs");
  const notesStat = makeStat("Notes");
  const checksStat = makeStat("Checks");
  statsRow.append(navStat.box, notesStat.box, checksStat.box);

  const containerMeter = doc.createElement("div");
  containerMeter.className = "coprocessor-container-meter";
  const widthLabel = doc.createElement("span");
  widthLabel.textContent = "Container width: measuring…";
  const layoutTag = doc.createElement("span");
  layoutTag.className = "coprocessor-layout-tag";
  containerMeter.append(widthLabel, layoutTag);

  const toolbar = doc.createElement("div");
  toolbar.className = "coprocessor-toolbar";

  const runRouteBtn = doc.createElement("button");
  runRouteBtn.type = "button";
  runRouteBtn.className = "btn btn-primary btn-small";
  runRouteBtn.textContent = "Run Route Probes";
  runRouteBtn.addEventListener("click", () => {
    const route = getRouteByPath(state.currentPath) ?? WORKSPACE_ROUTES[0];
    void (async () => {
      for (const item of route.checklist) {
        await runProbeAndDispatch(item.id, mode, route.path);
      }
    })();
  });

  const pingBtn = doc.createElement("button");
  pingBtn.type = "button";
  pingBtn.className = "btn btn-secondary btn-small";
  pingBtn.textContent = "Ping Host";
  pingBtn.addEventListener("click", () => {
    channelRouter.dispatchFromPane({
      type: "PING_COPROCESSOR",
      source: mode,
      timestamp: Date.now(),
      nonce: `${mode}-${Date.now().toString(36).slice(-4)}`,
      activePath: state.currentPath,
    });
  });

  const widthToggleBtn = doc.createElement("button");
  widthToggleBtn.type = "button";
  widthToggleBtn.className = "btn btn-secondary btn-small";
  widthToggleBtn.textContent = "Test <=380px";
  widthToggleBtn.addEventListener("click", () => {
    if (options.onToggleWidth) {
      options.onToggleWidth(widthToggleBtn);
    }
  });

  toolbar.append(runRouteBtn, pingBtn, widthToggleBtn);

  if (mode === "pip" && options.onDockBack) {
    const dockBtn = doc.createElement("button");
    dockBtn.type = "button";
    dockBtn.className = "btn btn-ghost btn-small";
    dockBtn.textContent = "Dock Back";
    dockBtn.addEventListener("click", options.onDockBack);
    toolbar.appendChild(dockBtn);
  }

  // Host DOM Selection Capture & Reversible Highlight / Undo Stack
  const domSection = doc.createElement("section");
  domSection.className = "coprocessor-section";
  const domHead = doc.createElement("div");
  domHead.className = "coprocessor-section-head";
  const domHeading = doc.createElement("h3");
  domHeading.className = "coprocessor-section-title";
  domHeading.textContent = "Host DOM Selection & Highlights";
  domHead.appendChild(domHeading);

  const domBox = doc.createElement("div");
  domBox.className = "coprocessor-dom-tools";

  const selectionPreview = doc.createElement("p");
  selectionPreview.className = "coprocessor-selection-preview";

  const domActions = doc.createElement("div");
  domActions.className = "coprocessor-dom-actions";

  const captureSelBtn = doc.createElement("button");
  captureSelBtn.type = "button";
  captureSelBtn.className = "btn btn-secondary btn-small";
  captureSelBtn.textContent = "Capture Selection";
  captureSelBtn.addEventListener("click", () => {
    const selection = getEffectiveHostSelection();
    if (!selection) {
      domActionStatus = "Select text inside #workspace-main in the host page first.";
      renderAllViews();
      return;
    }
    const sent = channelRouter.dispatchFromPane({
      type: "PIN_NOTE",
      source: mode,
      timestamp: Date.now(),
      path: selection.routePath,
      note: {
        id: `sel-${Date.now().toString(36)}`,
        ...(selection.spanId ? { spanId: selection.spanId } : {}),
        tag: "selection",
        text: selection.text,
      },
    });
    if (sent) {
      domActionStatus = `Captured selection (${selection.text.length} chars) to ${selection.routePath}.`;
      renderAllViews();
    }
  });

  const highlightBtn = doc.createElement("button");
  highlightBtn.type = "button";
  highlightBtn.className = "btn btn-secondary btn-small";
  highlightBtn.textContent = "Highlight Host";
  highlightBtn.addEventListener("click", () => {
    const mainEl = document.getElementById("workspace-main");
    const routePath = mainEl?.dataset.routePath ?? state.currentPath;
    const selection = getEffectiveHostSelection();
    const res = highlightStore.applyHighlight(document, mainEl, routePath, selection);
    if (res.ok && res.record) {
      domActionStatus = `Highlighted ${res.record.label} on ${routePath} (reversible).`;
    } else {
      domActionStatus = res.reason ?? "Could not highlight host element.";
    }
    renderAllViews();
  });

  const undoBtn = doc.createElement("button");
  undoBtn.type = "button";
  undoBtn.className = "btn btn-ghost btn-small";
  undoBtn.textContent = "Undo (0)";
  undoBtn.addEventListener("click", () => {
    const mainEl = document.getElementById("workspace-main");
    const activeRoutePath = mainEl?.dataset.routePath ?? state.currentPath;
    const undone = highlightStore.undoLast(mainEl, activeRoutePath);
    if (undone.ok && undone.undone) {
      domActionStatus = `Undid ${undone.undone.label} (${undone.undone.routePath}).`;
    } else {
      domActionStatus = "Undo stack is empty.";
    }
    renderAllViews();
  });

  const domStatusEl = doc.createElement("p");
  domStatusEl.className = "coprocessor-dom-status";
  domStatusEl.hidden = true;

  domActions.append(captureSelBtn, highlightBtn, undoBtn);
  domBox.append(selectionPreview, domActions, domStatusEl);
  domSection.append(domHead, domBox);

  // Active Route Verification Checklist
  const checklistSection = doc.createElement("section");
  checklistSection.className = "coprocessor-section";
  const checklistHead = doc.createElement("div");
  checklistHead.className = "coprocessor-section-head";
  const checklistHeading = doc.createElement("h3");
  checklistHeading.className = "coprocessor-section-title";
  checklistHeading.textContent = "Active Route Runtime Probes";
  checklistHead.appendChild(checklistHeading);
  const checklistList = doc.createElement("ul");
  checklistList.className = "coprocessor-checks";
  checklistSection.append(checklistHead, checklistList);

  // Pinned Notes
  const notesSection = doc.createElement("section");
  notesSection.className = "coprocessor-section";
  const notesHead = doc.createElement("div");
  notesHead.className = "coprocessor-section-head";
  const notesHeading = doc.createElement("h3");
  notesHeading.className = "coprocessor-section-title";
  notesHeading.textContent = "Pinned Notes";
  const clearBtn = doc.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "btn btn-ghost btn-small";
  clearBtn.textContent = "Clear";
  clearBtn.addEventListener("click", () => {
    channelRouter.dispatchFromPane({
      type: "CLEAR_NOTES",
      source: mode,
      timestamp: Date.now(),
      scope: "all",
    });
  });
  notesHead.append(notesHeading, clearBtn);

  const noteForm = doc.createElement("form");
  noteForm.className = "coprocessor-note-form";
  const noteInput = doc.createElement("input");
  noteInput.type = "text";
  noteInput.className = "coprocessor-input";
  noteInput.placeholder = "Add note for active route…";
  noteInput.setAttribute("aria-label", "Add note for active route");
  noteInput.maxLength = 500;
  const noteSubmit = doc.createElement("button");
  noteSubmit.type = "submit";
  noteSubmit.className = "btn btn-secondary btn-small";
  noteSubmit.textContent = "Pin Note";
  noteForm.append(noteInput, noteSubmit);

  noteForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = noteInput.value.trim();
    if (!text) return;
    const sent = channelRouter.dispatchFromPane({
      type: "PIN_NOTE",
      source: mode,
      timestamp: Date.now(),
      path: state.currentPath,
      note: {
        id: `custom-${Date.now().toString(36)}`,
        text,
        tag: mode,
      },
    });
    if (sent) {
      noteInput.value = "";
    }
  });

  const notesList = doc.createElement("ul");
  notesList.className = "coprocessor-notes-list";

  notesSection.append(notesHead, noteForm, notesList);

  root.append(header, statsRow, containerMeter, toolbar, domSection, checklistSection, notesSection);
  hostEl.replaceChildren(root);

  let measuredWidth = Math.round(root.getBoundingClientRect().width || 0);
  /** @type {ResizeObserver | null} */
  let resizeObserver = null;
  if ("ResizeObserver" in window) {
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        measuredWidth = Math.round(entry.contentRect.width);
        widthLabel.textContent = `Container: ${measuredWidth}px`;
      }
    });
    resizeObserver.observe(root);
  } else {
    widthLabel.textContent = `Container: ${measuredWidth}px`;
  }

  /** @param {CoprocessorState} currentState */
  function update(currentState) {
    const route = getRouteByPath(currentState.currentPath) ?? WORKSPACE_ROUTES[0];
    kicker.textContent = `Route · ${route.path}`;
    titleEl.textContent = route.title;

    navStat.val.textContent = String(currentState.navigationCount);
    notesStat.val.textContent = String(currentState.pinnedNotes.length);

    const routeChecks = currentState.checklists[route.path] ?? {};
    const passedCount = route.checklist.filter(
      (item) => routeChecks[item.id]?.status === "passed"
    ).length;
    checksStat.val.textContent = `${passedCount}/${route.checklist.length}`;

    // Host DOM selection & undo stack state
    const hostMain = document.getElementById("workspace-main");
    const activeSelection = getEffectiveHostSelection();
    const undoDepth = highlightStore.getStack().length;
    if (activeSelection) {
      const snippet =
        activeSelection.text.length > 72
          ? `${activeSelection.text.slice(0, 69)}...`
          : activeSelection.text;
      selectionPreview.textContent = `Selected host text: "${snippet}"`;
    } else {
      const spanCount = hostMain ? hostMain.querySelectorAll(".span-card").length : 0;
      const headingCount = hostMain ? hostMain.querySelectorAll("h2, h3").length : 0;
      selectionPreview.textContent = `Host DOM: ${headingCount} headings, ${spanCount} spans. Select any host text to capture or highlight.`;
    }
    undoBtn.textContent = `Undo (${undoDepth})`;
    undoBtn.disabled = undoDepth === 0;
    if (domActionStatus) {
      domStatusEl.hidden = false;
      domStatusEl.textContent = domActionStatus;
    } else {
      domStatusEl.hidden = true;
    }

    const checkNodes = route.checklist.map((item) => {
      const li = doc.createElement("li");
      li.className = "coprocessor-check-row";

      const info = doc.createElement("div");
      const lbl = doc.createElement("div");
      lbl.className = "coprocessor-check-label";
      lbl.textContent = item.label;
      const statusEl = doc.createElement("div");
      statusEl.className = "coprocessor-check-status";
      const entry = routeChecks[item.id];
      const status = entry?.status ?? "pending";
      statusEl.dataset.status = status;
      statusEl.textContent = status;
      info.append(lbl, statusEl);

      if (entry?.detail) {
        const detailEl = doc.createElement("p");
        detailEl.className = "coprocessor-check-detail";
        detailEl.textContent = entry.detail;
        info.appendChild(detailEl);
      }

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-small";
      btn.textContent = "Run";
      btn.addEventListener("click", () => {
        void runProbeAndDispatch(item.id, mode, route.path);
      });

      li.append(info, btn);
      return li;
    });
    checklistList.replaceChildren(...checkNodes);

    if (currentState.pinnedNotes.length === 0) {
      const empty = doc.createElement("li");
      empty.className = "coprocessor-empty";
      empty.textContent = "No pinned notes yet.";
      notesList.replaceChildren(empty);
    } else {
      const noteNodes = [...currentState.pinnedNotes].reverse().map((note) => {
        const li = doc.createElement("li");
        li.className = "coprocessor-note-item";
        const routeLine = doc.createElement("span");
        routeLine.className = "coprocessor-note-route";
        routeLine.textContent = `${note.path} · ${note.source}`;
        const textLine = doc.createElement("span");
        textLine.textContent = note.text;
        li.append(routeLine, textLine);
        return li;
      });
      notesList.replaceChildren(...noteNodes);
    }
  }

  function destroy() {
    if (resizeObserver) {
      resizeObserver.disconnect();
    }
  }

  function getMeasuredWidth() {
    return Math.round(root.getBoundingClientRect().width || measuredWidth);
  }

  function measureLayout() {
    const widthPx = getMeasuredWidth();
    const view = doc.defaultView;
    let statsColumns = null;
    if (view && typeof view.getComputedStyle === "function") {
      const cols = view.getComputedStyle(statsRow).gridTemplateColumns.trim();
      if (cols && cols !== "none") {
        statsColumns = cols.split(/\s+/).filter(Boolean).length;
      }
    }
    const compactActive = widthPx > 0 && widthPx <= 380 && (statsColumns === null || statsColumns === 1);
    return {
      widthPx: widthPx > 0 ? widthPx : null,
      statsColumns,
      compactActive,
    };
  }

  update(state);
  return { update, destroy, getMeasuredWidth, measureLayout };
}

function renderDockedSlot() {
  const dockedEl = document.getElementById("docked-coprocessor");
  if (!dockedEl) return;

  if (pipWindowRef) {
    if (dockedController) {
      dockedController.destroy();
      dockedController = null;
    }
    const card = document.createElement("div");
    card.className = "pip-active-placeholder";

    const heading = document.createElement("h3");
    heading.textContent = "Document PiP Window Active";

    const desc = document.createElement("p");
    desc.textContent = `Coprocessor pane is mounted inside the floating 420×520 Document Picture-in-Picture window and synced on ${CHANNEL_NAME} (route ${state.currentPath}, ${state.pinnedNotes.length} notes).`;

    const bringBackBtn = document.createElement("button");
    bringBackBtn.type = "button";
    bringBackBtn.className = "btn btn-secondary btn-small";
    bringBackBtn.textContent = "Return Pane to Docked Sidebar";
    bringBackBtn.addEventListener("click", () => {
      if (pipWindowRef && !pipWindowRef.closed) {
        pipWindowRef.close();
      }
    });

    card.append(heading, desc, bringBackBtn);
    dockedEl.replaceChildren(card);
    return;
  }

  if (!dockedController) {
    dockedController = createCoprocessorPane(document, dockedEl, "docked", {
      onToggleWidth: (btn) => {
        const currentWidth = dockedEl.getBoundingClientRect().width;
        const currentlyCompact = currentWidth <= 380;
        if (currentlyCompact) {
          dockedEl.style.inlineSize = "min(440px, 100%)";
          btn.textContent = "Test <=380px";
        } else {
          dockedEl.style.inlineSize = "356px";
          btn.textContent = "Test >380px";
        }
        renderWireInspector();
      },
    });
    const toggleBtn = dockedEl.querySelector(".coprocessor-toolbar button:nth-child(3)");
    if (toggleBtn) {
      const currentWidth = dockedEl.getBoundingClientRect().width;
      toggleBtn.textContent = currentWidth <= 380 ? "Test >380px" : "Test <=380px";
    }
  } else {
    dockedController.update(state);
  }
}

function renderAllViews() {
  updateStatusStrip();
  renderHostWorkspaceView();
  renderDockedSlot();
  if (pipController && pipWindowRef && !pipWindowRef.closed) {
    pipController.update(state);
  }
  renderWireInspector();
  renderEdgeHeadersInspector();
}

/**
 * @param {Document} pipDoc
 */
function copyStylesheetsToPipWindow(pipDoc) {
  for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
    if (!(link instanceof HTMLLinkElement)) continue;
    const clone = pipDoc.createElement("link");
    clone.rel = "stylesheet";
    clone.href = link.href;
    pipDoc.head.appendChild(clone);
  }
}

async function openDocumentPipOrFallback() {
  if (pipWindowRef && !pipWindowRef.closed) {
    pipWindowRef.close();
    return;
  }

  if (!hasDocumentPipApi || isFramed || !window.documentPictureInPicture) {
    pipFallbackReason = isFramed ? "Blocked in framed embed" : "API unavailable in browser";
    focusDockedFallback();
    renderAllViews();
    return;
  }

  try {
    const pipWin = await window.documentPictureInPicture.requestWindow({
      width: 420,
      height: 520,
    });
    pipFallbackReason = "";
    pipWindowRef = pipWin;
    pipWin.document.title = "Coprocessor — Document PiP";
    copyStylesheetsToPipWindow(pipWin.document);
    pipWin.document.body.className = "pip-window-body";

    let compactState = false;
    pipController = createCoprocessorPane(pipWin.document, pipWin.document.body, "pip", {
      onDockBack: () => {
        pipWin.close();
      },
      onToggleWidth: (btn) => {
        compactState = !compactState;
        const targetWidth = compactState ? 356 : 440;
        try {
          pipWin.resizeTo(targetWidth, 520);
        } catch {
          // Some window managers restrict programmatic resize; fall back to container width constraint.
        }
        pipWin.document.body.style.maxInlineSize = compactState ? "360px" : "";
        btn.textContent = compactState ? "Expand 440px" : "Test 356px";
        renderWireInspector();
      },
    });

    pipWin.addEventListener("pagehide", () => {
      if (pipController) {
        pipController.destroy();
        pipController = null;
      }
      pipWindowRef = null;
      renderAllViews();
    });

    channelRouter.dispatchFromHost({
      type: "PING_COPROCESSOR",
      source: "host",
      timestamp: Date.now(),
      nonce: "pip-opened",
      activePath: state.currentPath,
    });
    renderAllViews();
  } catch (error) {
    const message = error instanceof Error ? error.name : "Unsupported";
    pipFallbackReason = message;
    pipWindowRef = null;
    focusDockedFallback();
    renderAllViews();
  }
}

/**
 * 2-second user-activation-timeout falsification probe:
 * deliberately invokes documentPictureInPicture.requestWindow() after a 2-second timer
 * so transient user activation expires and NotAllowedError is observed empirically.
 */
function runActivationTimeoutFalsificationProbe() {
  if (activationProbeRunning) return;
  const resultEl = document.getElementById("activation-probe-result");
  const probeBtn = document.getElementById("btn-probe-activation-timeout");

  activationProbeRunning = true;
  if (probeBtn instanceof HTMLButtonElement) {
    probeBtn.disabled = true;
  }

  const isActiveAtClick = navigator.userActivation?.isActive ?? null;
  const showResult = (/** @type {"running" | "confirmed" | "warn"} */ outcome, /** @type {string} */ text) => {
    if (!resultEl) return;
    resultEl.hidden = false;
    resultEl.dataset.outcome = outcome;
    resultEl.textContent = text;
  };

  showResult(
    "running",
    `2.0s activation expiry timer started (t=0ms userActivation.isActive=${String(isActiveAtClick)}). Do not click until the timer fires…`
  );

  const countdownTimer = window.setTimeout(() => {
    if (activationProbeRunning) {
      showResult("running", "1.0s remaining before invoking documentPictureInPicture.requestWindow()…");
    }
  }, 1000);

  window.setTimeout(async () => {
    window.clearTimeout(countdownTimer);
    const isActiveAtFire = navigator.userActivation?.isActive ?? null;

    if (!hasDocumentPipApi || !window.documentPictureInPicture) {
      const msg = `Probe complete (2000ms): window.documentPictureInPicture is unavailable in this browser (userActivation.isActive=${String(isActiveAtFire)}).`;
      showResult("warn", msg);
      appendWireEntry("← ACTIVATION_PROBE", "UNAVAILABLE", {
        delayMs: 2000,
        isActiveAtClick,
        isActiveAtFire,
        hasDocumentPipApi,
      }, msg);
      activationProbeRunning = false;
      if (probeBtn instanceof HTMLButtonElement) probeBtn.disabled = false;
      return;
    }

    try {
      const openedWin = await window.documentPictureInPicture.requestWindow({
        width: 420,
        height: 520,
      });
      openedWin.close();
      const msg = `Unexpectedly succeeded after 2000ms (userActivation.isActive=${String(isActiveAtFire)}). Transient activation may have been refreshed by another click during the 2s wait; retry without clicking.`;
      showResult("warn", msg);
      appendWireEntry("← ACTIVATION_PROBE", "OPENED", {
        delayMs: 2000,
        isActiveAtClick,
        isActiveAtFire,
      }, msg);
    } catch (error) {
      const errName = error instanceof Error ? error.name : "Error";
      const errMessage = error instanceof Error ? error.message : String(error);
      const isExpected = errName === "NotAllowedError";
      const msg = isExpected
        ? `CONFIRMED ${errName} after 2000ms (t=0 isActive=${String(isActiveAtClick)}, t=2000ms isActive=${String(isActiveAtFire)}): ${errMessage}`
        : `Rejected with ${errName} after 2000ms (isActive=${String(isActiveAtFire)}): ${errMessage}`;
      showResult(isExpected ? "confirmed" : "warn", msg);
      appendWireEntry("← ACTIVATION_PROBE", errName, {
        delayMs: 2000,
        isActiveAtClick,
        isActiveAtFire,
        isFramed,
        errorName: errName,
        errorMessage: errMessage,
      }, msg);
    } finally {
      activationProbeRunning = false;
      if (probeBtn instanceof HTMLButtonElement) probeBtn.disabled = false;
    }
  }, 2000);
}

function focusDockedFallback() {
  const dockedEl = document.getElementById("docked-coprocessor");
  if (!dockedEl) return;
  dockedEl.classList.add("is-highlighted");
  dockedEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  window.setTimeout(() => {
    dockedEl.classList.remove("is-highlighted");
  }, 1500);
}

/**
 * @param {string | null} message
 * @param {string} [failedPath=""]
 */
function setNavErrorBanner(message, failedPath = "") {
  const banner = document.getElementById("nav-error-banner");
  if (!banner) return;
  if (!message) {
    banner.hidden = true;
    banner.replaceChildren();
    return;
  }
  banner.hidden = false;
  const textSpan = document.createElement("span");
  textSpan.textContent = message;
  banner.replaceChildren(textSpan);
  if (failedPath) {
    const reloadLink = document.createElement("a");
    reloadLink.className = "btn btn-small";
    reloadLink.href = failedPath;
    reloadLink.textContent = `Load ${failedPath} directly`;
    banner.appendChild(reloadLink);
  }
}

/**
 * Guarded Navigation API route swap:
 * Never emits ROUTE_SYNC if fetch fails, HTTP status is non-2xx, or #workspace-main is missing.
 *
 * @param {WorkspaceRoute} route
 * @param {URL} destUrl
 * @param {AbortSignal} signal
 */
async function handleInterceptedRoute(route, destUrl, signal) {
  try {
    const response = await fetch(destUrl.pathname, {
      signal,
      headers: { "X-Coprocessor-Nav": "navigation-api" },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} while fetching ${destUrl.pathname}`);
    }
    const htmlText = await response.text();
    const parsedDoc = new DOMParser().parseFromString(htmlText, "text/html");
    const nextMain = parsedDoc.getElementById("workspace-main");
    const currentMain = document.getElementById("workspace-main");
    if (!nextMain || !currentMain) {
      throw new Error(`Missing #workspace-main landmark in response for ${destUrl.pathname}`);
    }

    const adoptedMain = document.importNode(nextMain, true);
    currentMain.replaceWith(adoptedMain);
    setNavErrorBanner(null);

    document.title = `${route.title} — Document PiP Coprocessor`;
    lastEdgeMeta = {
      ...lastEdgeMeta,
      route: route.path,
      status: response.status,
      headers: {
        "content-type": response.headers.get("content-type"),
        "x-workspace-route": response.headers.get("x-workspace-route"),
        "content-security-policy": response.headers.get("content-security-policy"),
        "cache-control": response.headers.get("cache-control"),
      },
    };

    const swappedMain = document.getElementById("workspace-main");
    highlightStore.reapplyForRoute(document, swappedMain, route.path);

    channelRouter.dispatchFromHost({
      type: "ROUTE_SYNC",
      source: "host",
      timestamp: Date.now(),
      path: route.path,
      navigationMode: "navigation-api",
      documentTitle: route.title,
    });
    renderAllViews();
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return;
    }
    const reason = err instanceof Error ? err.message : "Network fetch failed";
    appendWireEntry(
      "← NAV_FETCH",
      "ERROR",
      { attemptedPath: route.path, error: reason },
      "Aborted ROUTE_SYNC because #workspace-main DOM swap did not succeed"
    );
    setNavErrorBanner(
      `Navigation fetch failed for ${route.path} (${reason}). ROUTE_SYNC was suppressed so coprocessor state stays aligned with the mounted document.`,
      route.path
    );
    throw err;
  }
}

function setupNavigationApi() {
  if (!hasNavigationApi || !window.navigation) return;
  window.navigation.addEventListener("navigate", (event) => {
    if (!useNavigationApi) return;
    if (
      !event.canIntercept ||
      event.hashChange ||
      event.downloadRequest !== null ||
      event.formData !== null
    ) {
      return;
    }
    const destUrl = new URL(event.destination.url);
    if (destUrl.origin !== window.location.origin) return;
    const route = getRouteByPath(destUrl.pathname);
    if (!route) return;

    event.intercept({
      handler: () => handleInterceptedRoute(route, destUrl, event.signal),
    });
  });
}

/**
 * @param {string} spanId
 */
function pinSpanById(spanId) {
  const mainEl = document.getElementById("workspace-main");
  const currentPath = mainEl?.dataset.routePath ?? state.currentPath;
  const route = getRouteByPath(currentPath) ?? WORKSPACE_ROUTES[0];
  const span = route.spans.find((s) => s.id === spanId) ?? route.spans[0];
  if (!span) return;

  channelRouter.dispatchFromHost({
    type: "PIN_NOTE",
    source: "host",
    timestamp: Date.now(),
    path: route.path,
    note: {
      id: span.id,
      spanId: span.id,
      tag: span.tag,
      text: `${span.section}: ${span.excerpt}`,
    },
  });
}

/**
 * @param {string} checkId
 */
function runCheckById(checkId) {
  const mainEl = document.getElementById("workspace-main");
  const currentPath = mainEl?.dataset.routePath ?? state.currentPath;
  const route = getRouteByPath(currentPath) ?? WORKSPACE_ROUTES[0];
  void runProbeAndDispatch(checkId, "host", route.path);
}

function cycleNextRoute() {
  const mainEl = document.getElementById("workspace-main");
  const currentPath = mainEl?.dataset.routePath ?? state.currentPath;
  const currentIdx = WORKSPACE_ROUTES.findIndex((r) => r.path === currentPath);
  const nextRoute = WORKSPACE_ROUTES[(currentIdx + 1) % WORKSPACE_ROUTES.length];
  const link = document.querySelector(`.workspace-nav a[data-route-link="${nextRoute.path}"]`);
  if (link instanceof HTMLAnchorElement) {
    link.click();
  } else {
    window.location.assign(nextRoute.path);
  }
}

function bindDocumentEvents() {
  document.addEventListener("selectionchange", () => {
    const mainEl = document.getElementById("workspace-main");
    const routePath = mainEl?.dataset.routePath ?? state.currentPath;
    const live = readLiveHostSelection(window, mainEl, routePath);
    if (live) {
      cachedHostSelection = live;
      if (dockedController) dockedController.update(state);
      if (pipController && pipWindowRef && !pipWindowRef.closed) {
        pipController.update(state);
      }
    }
  });

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const pinBtn = target.closest("[data-pin-span]");
    if (pinBtn) {
      const spanId = pinBtn.getAttribute("data-pin-span");
      if (spanId) pinSpanById(spanId);
      return;
    }

    const runBtn = target.closest("[data-run-check]");
    if (runBtn) {
      const checkId = runBtn.getAttribute("data-run-check");
      if (checkId) runCheckById(checkId);
      return;
    }

    const runAllBtn = target.closest("[data-run-all-checks]");
    if (runAllBtn) {
      const routePath = runAllBtn.getAttribute("data-run-all-checks") ?? state.currentPath;
      const route = getRouteByPath(routePath) ?? WORKSPACE_ROUTES[0];
      void (async () => {
        for (const item of route.checklist) {
          await runProbeAndDispatch(item.id, "host", route.path);
        }
      })();
      return;
    }

    if (target.closest("[data-clear-all-notes]")) {
      channelRouter.dispatchFromHost({
        type: "CLEAR_NOTES",
        source: "host",
        timestamp: Date.now(),
        scope: "all",
      });
      return;
    }

    const tryBtn = target.closest("[data-try-action]");
    if (tryBtn) {
      const action = tryBtn.getAttribute("data-try-action");
      if (action === "launch-pip") {
        void openDocumentPipOrFallback();
      } else if (action === "probe-activation-timeout") {
        runActivationTimeoutFalsificationProbe();
      } else if (action === "cycle-route") {
        cycleNextRoute();
      } else if (action === "pin-and-check") {
        const currentRoute =
          getRouteByPath(
            document.getElementById("workspace-main")?.dataset.routePath ?? state.currentPath
          ) ?? WORKSPACE_ROUTES[0];
        if (currentRoute.spans[0]) pinSpanById(currentRoute.spans[0].id);
        if (currentRoute.checklist[0]) runCheckById(currentRoute.checklist[0].id);
      }
    }
  });

  document.getElementById("btn-launch-pip")?.addEventListener("click", () => {
    void openDocumentPipOrFallback();
  });

  document.getElementById("btn-toggle-docked")?.addEventListener("click", () => {
    focusDockedFallback();
  });

  document.getElementById("btn-toggle-nav-mode")?.addEventListener("click", () => {
    if (!hasNavigationApi) return;
    useNavigationApi = !useNavigationApi;
    renderAllViews();
  });

  document.getElementById("btn-probe-activation-timeout")?.addEventListener("click", () => {
    runActivationTimeoutFalsificationProbe();
  });

  document.getElementById("btn-ping-bus")?.addEventListener("click", () => {
    channelRouter.dispatchFromHost({
      type: "PING_COPROCESSOR",
      source: "host",
      timestamp: Date.now(),
      nonce: `manual-${Date.now().toString(36).slice(-4)}`,
      activePath: state.currentPath,
    });
  });

  document.getElementById("btn-simulate-invalid")?.addEventListener("click", () => {
    const accordion = document.querySelector(".wire-accordion");
    if (accordion instanceof HTMLDetailsElement) {
      accordion.open = true;
    }
    channelRouter.dispatchSimulatedInvalid();
  });

  document.getElementById("btn-clear-wire")?.addEventListener("click", () => {
    wireEntries.length = 0;
    renderWireInspector();
  });
}

async function fetchEdgeRouteMetadata() {
  try {
    const response = await fetch("/api/routes");
    const payload = await response.json();
    lastEdgeMeta = {
      route: state.currentPath,
      status: response.status,
      headers: {
        "content-type": response.headers.get("content-type"),
        "x-workspace-api": response.headers.get("x-workspace-api"),
        "content-security-policy": response.headers.get("content-security-policy"),
        "cache-control": response.headers.get("cache-control"),
      },
      apiPayload: payload,
    };
    renderEdgeHeadersInspector();
  } catch {
    // Keep default metadata if offline.
  }
}

function highlightStaticCodeBlocks() {
  for (const codeEl of document.querySelectorAll("pre.blueprint-code code")) {
    if (!(codeEl instanceof HTMLElement)) continue;
    const rawLang = codeEl.dataset?.lang;
    const lang =
      rawLang === "js" || rawLang === "json" || rawLang === "wire" || rawLang === "plain"
        ? rawLang
        : "js";
    highlightElement(codeEl, undefined, lang);
  }
}

function boot() {
  setupEmbedHeightBridge();
  highlightStaticCodeBlocks();
  setupNavigationApi();
  bindDocumentEvents();
  renderAllViews();
  void fetchEdgeRouteMetadata();

  if (state.currentPath !== initialRoute.path) {
    channelRouter.dispatchFromHost({
      type: "ROUTE_SYNC",
      source: "tab",
      timestamp: Date.now(),
      path: initialRoute.path,
      navigationMode: "full-reload",
      documentTitle: initialRoute.title,
    });
  } else {
    channelRouter.dispatchFromHost({
      type: "PING_COPROCESSOR",
      source: "host",
      timestamp: Date.now(),
      nonce: "boot",
      activePath: initialRoute.path,
    });
  }
}

boot();
