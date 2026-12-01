import {
  CHANNEL_NAME,
  STORAGE_KEY,
  WORKSPACE_ROUTES,
  applyCoprocessorState,
  createInitialCoprocessorState,
  getRouteByPath,
  normalizeCoprocessorState,
  validateCoprocessorMessage,
} from "/lib/coprocessor-protocol.js";
import { highlightElement } from "/lib/syntax-highlight.js";

const tabId = typeof crypto?.randomUUID === "function"
  ? crypto.randomUUID().slice(0, 8)
  : String(Math.floor(Math.random() * 1e8));

const HOST_SENDER_ID = `host-${tabId}`;
const PANE_SENDER_ID = `pane-${tabId}`;

const hasBroadcastChannel = "BroadcastChannel" in window;
const hasNavigationApi =
  "navigation" in window &&
  typeof window.navigation?.addEventListener === "function";
const hasDocumentPipApi =
  "documentPictureInPicture" in window &&
  typeof window.documentPictureInPicture?.requestWindow === "function";
const isFramed = window.self !== window.top;

const hostChannel = hasBroadcastChannel ? new BroadcastChannel(CHANNEL_NAME) : null;
const paneChannel = hasBroadcastChannel ? new BroadcastChannel(CHANNEL_NAME) : null;

const initialRoute =
  getRouteByPath(
    document.getElementById("workspace-main")?.dataset.routePath ?? window.location.pathname
  ) ?? WORKSPACE_ROUTES[0];

let state = loadPersistedState(initialRoute.path);
let useNavigationApi = hasNavigationApi;
let pipWindowRef = null;
let pipFallbackReason = "";
let dockedWidthPreview = "auto";
let lastEdgeMeta = {
  route: initialRoute.path,
  status: 200,
  headers: {},
  apiPayload: null,
};

const wireEntries = [];
let dockedController = null;
let pipController = null;

function loadPersistedState(fallbackPath) {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialCoprocessorState(fallbackPath);
    const parsed = JSON.parse(raw);
    const normalized = normalizeCoprocessorState(parsed, fallbackPath);
    return normalized;
  } catch {
    return createInitialCoprocessorState(fallbackPath);
  }
}

function savePersistedState(nextState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}

function formatTime(epochMs) {
  const date = new Date(epochMs);
  return date.toISOString().slice(11, 23);
}

function appendWireEntry(direction, status, payload, note = "") {
  const entry = {
    time: formatTime(Date.now()),
    direction,
    status,
    payload,
    note,
  };
  wireEntries.unshift(entry);
  if (wireEntries.length > 40) {
    wireEntries.length = 40;
  }
  renderWireInspector();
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
    const paneWidth = pipController
      ? pipController.getMeasuredWidth()
      : dockedController
        ? dockedController.getMeasuredWidth()
        : null;
    highlightElement(
      stateJsonEl,
      JSON.stringify(
        {
          capabilities: {
            documentPictureInPicture: hasDocumentPipApi,
            isFramed,
            broadcastChannel: hasBroadcastChannel,
            navigationApi: hasNavigationApi,
            activeSurface: pipWindowRef ? "document-pip" : "docked",
            measuredPaneWidthPx: paneWidth,
            containerBreakpointActive: paneWidth !== null ? paneWidth <= 380 : null,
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

function processIncomingMessage(rawMessage, receiverLabel) {
  const check = validateCoprocessorMessage(rawMessage);
  if (!check.valid) {
    appendWireEntry(`← ${receiverLabel}`, "REJECTED", rawMessage, check.error);
    return;
  }
  appendWireEntry(`← ${receiverLabel}`, "VALID", check.message);
  state = applyCoprocessorState(state, check.message);
  savePersistedState(state);
  renderAllViews();
}

function dispatchFromHost(rawMessage) {
  const payload = {
    ...rawMessage,
    senderId: HOST_SENDER_ID,
  };
  const check = validateCoprocessorMessage(payload);
  if (!check.valid) {
    appendWireEntry("→ HOST", "INVALID", payload, check.error);
    return false;
  }
  appendWireEntry("→ HOST", "POST", check.message);
  if (hostChannel) {
    hostChannel.postMessage(check.message);
  } else {
    state = applyCoprocessorState(state, check.message);
    savePersistedState(state);
    renderAllViews();
  }
  return true;
}

function dispatchFromPane(rawMessage) {
  const payload = {
    ...rawMessage,
    senderId: PANE_SENDER_ID,
  };
  const check = validateCoprocessorMessage(payload);
  if (!check.valid) {
    appendWireEntry("→ PANE", "INVALID", payload, check.error);
    return false;
  }
  appendWireEntry("→ PANE", "POST", check.message);
  if (paneChannel) {
    paneChannel.postMessage(check.message);
  } else {
    state = applyCoprocessorState(state, check.message);
    savePersistedState(state);
    renderAllViews();
  }
  return true;
}

if (hostChannel) {
  hostChannel.addEventListener("message", (event) => {
    processIncomingMessage(event.data, "HOST_BUS");
  });
}

if (paneChannel) {
  paneChannel.addEventListener("message", (event) => {
    // Process local host->pane deliveries here; cross-tab deliveries are handled by hostChannel.
    if (event.data && typeof event.data === "object" && event.data.senderId === HOST_SENDER_ID) {
      processIncomingMessage(event.data, "PANE_BUS");
    }
  });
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
          ? "Docked BroadcastChannel Mode (Framed context)"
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

  if (navBtn) {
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
}

function renderHostWorkspaceView() {
  const mainEl = document.getElementById("workspace-main");
  if (!mainEl) return;

  const currentHostPath = mainEl.dataset.routePath ?? "/";
  const route = getRouteByPath(currentHostPath) ?? WORKSPACE_ROUTES[0];
  const pinnedIds = new Set(state.pinnedNotes.map((n) => n.spanId).filter(Boolean));

  const spanCards = new Map();
  mainEl.querySelectorAll(".span-card").forEach((el) => {
    if (el instanceof HTMLElement && el.dataset.spanId) {
      spanCards.set(el.dataset.spanId, el);
    }
  });
  const spanStates = new Map();
  mainEl.querySelectorAll("[data-span-state]").forEach((el) => {
    if (el instanceof HTMLElement && el.dataset.spanState) {
      spanStates.set(el.dataset.spanState, el);
    }
  });
  const checkBadges = new Map();
  mainEl.querySelectorAll("[data-check-badge]").forEach((el) => {
    if (el instanceof HTMLElement && el.dataset.checkBadge) {
      checkBadges.set(el.dataset.checkBadge, el);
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
    const entry = routeChecks[item.id];
    if (badge && entry) {
      badge.dataset.status = entry.status;
      badge.textContent = entry.runCount > 0 ? `${entry.status} (${entry.runCount}×)` : entry.status;
    }
  }

  const ledgerEl = document.getElementById("host-notes-ledger");
  if (ledgerEl) {
    if (state.pinnedNotes.length === 0) {
      const empty = document.createElement("p");
      empty.className = "empty-note";
      empty.textContent =
        "No notes pinned yet. Pin a document span above or submit a custom note from the Coprocessor pane.";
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
 * Build and mount a reactive Coprocessor pane inside either Document PiP or #docked-coprocessor.
 * Uses only createElement / textContent / replaceChildren (zero innerHTML).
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
  runRouteBtn.textContent = "Run Route Checks";
  runRouteBtn.addEventListener("click", () => {
    const route = getRouteByPath(state.currentPath) ?? WORKSPACE_ROUTES[0];
    for (const item of route.checklist) {
      dispatchFromPane({
        type: "RUN_CHECK",
        source: mode,
        timestamp: Date.now(),
        path: route.path,
        checkId: item.id,
        status: "passed",
      });
    }
  });

  const pingBtn = doc.createElement("button");
  pingBtn.type = "button";
  pingBtn.className = "btn btn-secondary btn-small";
  pingBtn.textContent = "Ping Host";
  pingBtn.addEventListener("click", () => {
    dispatchFromPane({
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
  widthToggleBtn.textContent = "Toggle <=380px";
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

  const checklistSection = doc.createElement("section");
  checklistSection.className = "coprocessor-section";
  const checklistHead = doc.createElement("div");
  checklistHead.className = "coprocessor-section-head";
  const checklistHeading = doc.createElement("h3");
  checklistHeading.className = "coprocessor-section-title";
  checklistHeading.textContent = "Active Route Prompt Checklist";
  checklistHead.appendChild(checklistHeading);
  const checklistList = doc.createElement("ul");
  checklistList.className = "coprocessor-checks";
  checklistSection.append(checklistHead, checklistList);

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
    dispatchFromPane({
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
    const sent = dispatchFromPane({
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

  root.append(header, statsRow, containerMeter, toolbar, checklistSection, notesSection);
  hostEl.replaceChildren(root);

  let measuredWidth = Math.round(root.getBoundingClientRect().width || 0);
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

  function update(currentState) {
    const route = getRouteByPath(currentState.currentPath) ?? WORKSPACE_ROUTES[0];
    kicker.textContent = `Route · ${route.path}`;
    titleEl.textContent = route.title;

    navStat.val.textContent = String(currentState.navigationCount);
    notesStat.val.textContent = String(currentState.pinnedNotes.length);

    const routeChecks = currentState.checklists[route.path] ?? {};
    const passedCount = route.checklist.filter((item) => routeChecks[item.id]?.status === "passed").length;
    checksStat.val.textContent = `${passedCount}/${route.checklist.length}`;

    const checkNodes = route.checklist.map((item) => {
      const li = doc.createElement("li");
      li.className = "coprocessor-check-row";

      const info = doc.createElement("div");
      const lbl = doc.createElement("div");
      lbl.className = "coprocessor-check-label";
      lbl.textContent = item.label;
      const statusEl = doc.createElement("div");
      statusEl.className = "coprocessor-check-status";
      const status = routeChecks[item.id]?.status ?? "pending";
      statusEl.dataset.status = status;
      statusEl.textContent = status;
      info.append(lbl, statusEl);

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-small";
      btn.textContent = "Run";
      btn.addEventListener("click", () => {
        dispatchFromPane({
          type: "RUN_CHECK",
          source: mode,
          timestamp: Date.now(),
          path: route.path,
          checkId: item.id,
          status: "passed",
        });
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

  update(state);
  return { update, destroy, getMeasuredWidth };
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
          dockedWidthPreview = "440px";
          dockedEl.style.inlineSize = "min(440px, 100%)";
          btn.textContent = "Test <=380px";
        } else {
          dockedWidthPreview = "356px";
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

function copyStylesheetsToPipWindow(pipDoc) {
  for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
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

  if (!hasDocumentPipApi || isFramed) {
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

    dispatchFromHost({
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

function focusDockedFallback() {
  const dockedEl = document.getElementById("docked-coprocessor");
  if (!dockedEl) return;
  dockedEl.classList.add("is-highlighted");
  dockedEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  window.setTimeout(() => {
    dockedEl.classList.remove("is-highlighted");
  }, 1500);
}

async function handleInterceptedRoute(route, destUrl, signal) {
  try {
    const response = await fetch(destUrl.pathname, {
      signal,
      headers: { "X-Coprocessor-Nav": "navigation-api" },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const htmlText = await response.text();
    const parsedDoc = new DOMParser().parseFromString(htmlText, "text/html");
    const nextMain = parsedDoc.getElementById("workspace-main");
    const currentMain = document.getElementById("workspace-main");
    if (nextMain && currentMain) {
      const adoptedMain = document.importNode(nextMain, true);
      currentMain.replaceWith(adoptedMain);
    }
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
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      return;
    }
  }

  dispatchFromHost({
    type: "ROUTE_SYNC",
    source: "host",
    timestamp: Date.now(),
    path: route.path,
    navigationMode: "navigation-api",
    documentTitle: route.title,
  });
  renderAllViews();
}

function setupNavigationApi() {
  if (!hasNavigationApi) return;
  window.navigation.addEventListener("navigate", (event) => {
    if (!useNavigationApi) return;
    if (!event.canIntercept || event.hashChange || event.downloadRequest !== null || event.formData !== null) {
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

function pinSpanById(spanId) {
  const mainEl = document.getElementById("workspace-main");
  const currentPath = mainEl?.dataset.routePath ?? state.currentPath;
  const route = getRouteByPath(currentPath) ?? WORKSPACE_ROUTES[0];
  const span = route.spans.find((s) => s.id === spanId) ?? route.spans[0];
  if (!span) return;

  dispatchFromHost({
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

function runCheckById(checkId) {
  const mainEl = document.getElementById("workspace-main");
  const currentPath = mainEl?.dataset.routePath ?? state.currentPath;
  const route = getRouteByPath(currentPath) ?? WORKSPACE_ROUTES[0];
  dispatchFromHost({
    type: "RUN_CHECK",
    source: "host",
    timestamp: Date.now(),
    path: route.path,
    checkId,
    status: "passed",
  });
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
      for (const item of route.checklist) {
        dispatchFromHost({
          type: "RUN_CHECK",
          source: "host",
          timestamp: Date.now(),
          path: route.path,
          checkId: item.id,
          status: "passed",
        });
      }
      return;
    }

    if (target.closest("[data-clear-all-notes]")) {
      dispatchFromHost({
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
      } else if (action === "cycle-route") {
        cycleNextRoute();
      } else if (action === "pin-and-check") {
        const currentRoute =
          getRouteByPath(document.getElementById("workspace-main")?.dataset.routePath ?? state.currentPath) ??
          WORKSPACE_ROUTES[0];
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

  document.getElementById("btn-ping-bus")?.addEventListener("click", () => {
    dispatchFromHost({
      type: "PING_COPROCESSOR",
      source: "host",
      timestamp: Date.now(),
      nonce: `manual-${Date.now().toString(36).slice(-4)}`,
      activePath: state.currentPath,
    });
  });

  document.getElementById("btn-simulate-invalid")?.addEventListener("click", () => {
    const invalidFrame = {
      type: "RUN_CHECK",
      source: "host",
      timestamp: Date.now(),
      path: "/workspace/nonexistent",
      checkId: "missing-check",
    };
    if (hostChannel) {
      hostChannel.postMessage(invalidFrame);
    } else {
      processIncomingMessage(invalidFrame, "LOCAL_SIM");
    }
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
    highlightElement(codeEl, undefined, codeEl.dataset?.lang || "js");
  }
}

function boot() {
  highlightStaticCodeBlocks();
  setupNavigationApi();
  bindDocumentEvents();
  renderAllViews();
  void fetchEdgeRouteMetadata();

  if (state.currentPath !== initialRoute.path) {
    dispatchFromHost({
      type: "ROUTE_SYNC",
      source: "tab",
      timestamp: Date.now(),
      path: initialRoute.path,
      navigationMode: "full-reload",
      documentTitle: initialRoute.title,
    });
  } else {
    dispatchFromHost({
      type: "PING_COPROCESSOR",
      source: "host",
      timestamp: Date.now(),
      nonce: "boot",
      activePath: initialRoute.path,
    });
  }
}

boot();
