import {
  CHANNEL_NAME,
  WORKSPACE_ROUTES,
  getRouteByPath,
  type WorkspaceRoute,
} from "../public/lib/coprocessor-protocol.js";

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*",
].join("; ") + ";";

export function buildCspHeader(): string {
  return CSP_DIRECTIVES;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildSecurityHeaders(extra: Record<string, string> = {}, cacheControl = "no-store"): Headers {
  const headers = new Headers({
    "Content-Security-Policy": CSP_DIRECTIVES,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": cacheControl,
    ...extra,
  });
  return headers;
}

export function renderMainContentHtml(route: WorkspaceRoute): string {
  const spansHtml = route.spans
    .map(
      (span) => `
      <article class="span-card" data-span-id="${escapeHtml(span.id)}">
        <div class="span-meta">
          <span class="span-section">${escapeHtml(span.section)}</span>
          <span class="tag-pill">${escapeHtml(span.tag)}</span>
        </div>
        <blockquote class="span-excerpt">${escapeHtml(span.excerpt)}</blockquote>
        <p class="span-detail">${escapeHtml(span.detail)}</p>
        <div class="span-actions">
          <button type="button" class="btn btn-small" data-pin-span="${escapeHtml(span.id)}">Pin Span to Coprocessor</button>
          <span class="span-pin-state" data-span-state="${escapeHtml(span.id)}">Not pinned</span>
        </div>
      </article>`
    )
    .join("");

  const checklistHtml = route.checklist
    .map(
      (item) => `
      <li class="check-row" data-check-id="${escapeHtml(item.id)}">
        <div class="check-copy">
          <div class="check-head">
            <span class="check-title">${escapeHtml(item.label)}</span>
            <span class="status-badge" data-check-badge="${escapeHtml(item.id)}" data-status="pending">pending</span>
          </div>
          <p class="check-rule">${escapeHtml(item.promptRule)}</p>
          <p class="check-signal">Expected signal: <code>${escapeHtml(item.expectedSignal)}</code></p>
        </div>
        <div class="check-actions">
          <button type="button" class="btn btn-small" data-run-check="${escapeHtml(item.id)}">Run Check</button>
        </div>
      </li>`
    )
    .join("");

  return `<main id="workspace-main" data-route-path="${escapeHtml(route.path)}" data-route-title="${escapeHtml(route.title)}">
    <header class="route-header">
      <div class="route-kicker">
        <span class="route-path-badge">${escapeHtml(route.path)}</span>
        <span class="route-role">${escapeHtml(route.documentRole)}</span>
      </div>
      <h2>${escapeHtml(route.title)}</h2>
      <p class="route-subtitle">${escapeHtml(route.subtitle)}</p>
    </header>

    <section class="workspace-block" aria-labelledby="spans-heading">
      <div class="block-header">
        <h3 id="spans-heading">Inspectable Document Spans</h3>
        <span class="block-hint">Pin any span to transmit a <code>PIN_NOTE</code> frame over <code>${escapeHtml(CHANNEL_NAME)}</code>.</span>
      </div>
      <div class="spans-list">
        ${spansHtml}
      </div>
    </section>

    <section class="workspace-block" aria-labelledby="checklist-heading">
      <div class="block-header">
        <h3 id="checklist-heading">Route Prompt &amp; Verification Checklist</h3>
        <button type="button" class="btn btn-small" data-run-all-checks="${escapeHtml(route.path)}">Run All Route Checks</button>
      </div>
      <ul class="checklist-list">
        ${checklistHtml}
      </ul>
    </section>

    <section class="workspace-block" aria-labelledby="ledger-heading">
      <div class="block-header">
        <h3 id="ledger-heading">Synchronized Notes Ledger</h3>
        <button type="button" class="btn btn-small" data-clear-all-notes>Clear All Notes</button>
      </div>
      <div id="host-notes-ledger" class="notes-ledger">
        <p class="empty-note">No notes pinned yet. Pin a document span above or submit a custom note from the Coprocessor pane.</p>
      </div>
    </section>
  </main>`;
}

export function renderPageHtml(route: WorkspaceRoute): string {
  const navLinksHtml = WORKSPACE_ROUTES.map((r) => {
    const isCurrent = r.path === route.path;
    return `<a href="${escapeHtml(r.path)}" class="nav-tab${isCurrent ? " is-active" : ""}" data-route-link="${escapeHtml(r.path)}"${isCurrent ? ' aria-current="page"' : ""}>${escapeHtml(r.navLabel)}</a>`;
  }).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(route.title)} — Document PiP Coprocessor</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Newsreader:opsz,wght@6..72,400;6..72,600&display=swap">
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/pip-pane.css">
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <nav class="breadcrumbs" aria-label="Related essays">
        <a href="https://aifoc.us/" target="_blank" rel="noopener">aifoc.us</a>
        <span aria-hidden="true">/</span>
        <a href="https://aifoc.us/my-chrome-extensions-are-just-prompts/" target="_blank" rel="noopener">my chrome extensions are just prompts</a>
        <span aria-hidden="true">/</span>
        <a href="https://aifoc.us/super-apps/" target="_blank" rel="noopener">Super apps</a>
      </nav>
      <div class="spec-links">
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API" target="_blank" rel="noopener">Document PiP Spec</a>
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel" target="_blank" rel="noopener">BroadcastChannel</a>
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API" target="_blank" rel="noopener">Navigation API</a>
        <a href="https://github.com/PaulKinlan/pip-web-coprocessor" target="_blank" rel="noopener">GitHub</a>
      </div>
    </div>
  </header>

  <div class="page-shell">
    <section class="masthead">
      <p class="eyebrow">Web Platform Prototype · Edge + Multi-Window State</p>
      <h1>Document Picture-in-Picture Coprocessor</h1>
      <p class="lede">
        A persistent floating sidecar built purely with origin-scoped web APIs:
        <code>window.documentPictureInPicture</code> hosts an adaptive tool pane,
        <code>Navigation API</code> handles same-document route transitions across edge-rendered HTML pages, and
        <code>BroadcastChannel</code> synchronizes checklists and pinned notes across windows and tabs.
      </p>
      <dl class="status-strip" id="runtime-status-bar">
        <div class="status-item">
          <dt>Coprocessor Surface</dt>
          <dd id="status-surface-mode">Checking capability…</dd>
        </div>
        <div class="status-item">
          <dt>Navigation Mode</dt>
          <dd id="status-nav-mode">Detecting Navigation API…</dd>
        </div>
        <div class="status-item">
          <dt>Channel Bus</dt>
          <dd><code>${escapeHtml(CHANNEL_NAME)}</code></dd>
        </div>
        <div class="status-item">
          <dt>Active Route</dt>
          <dd id="status-active-route"><code>${escapeHtml(route.path)}</code></dd>
        </div>
      </dl>
    </section>

    <section class="why-callout" aria-label="Problem statement and falsifiable hypothesis">
      <div class="why-callout-grid">
        <div class="why-callout-item">
          <span class="why-label">Problem &amp; Hypothesis</span>
          <p>
            In-page helper panels tear down on page navigation, pushing tools into browser extensions. Combining
            <code>documentPictureInPicture</code>, <code>BroadcastChannel</code>, the Navigation API, and CSS
            <code>@container</code> queries sustains a persistent cross-route companion on a normal web origin.
          </p>
        </div>
        <div class="why-callout-item">
          <span class="why-label">Confirm Signal</span>
          <p>
            Navigating across <code>/</code>, <code>/workspace/specs</code>, <code>/workspace/audit</code>, and
            <code>/workspace/notes</code> updates the floating Document PiP (or docked) companion immediately without
            losing pinned notes, checklist state, or duplicating bus listeners.
          </p>
        </div>
        <div class="why-callout-item">
          <span class="why-label">Falsify Signal</span>
          <p>
            User-activation gates on <code>requestWindow()</code>, framed embed restrictions, or unsupported browsers and
            mobile viewports force heavy reliance on the docked <code>BroadcastChannel</code> fallback.
          </p>
        </div>
      </div>
    </section>

    <nav class="lab-jump-bar" aria-label="Quick section navigation">
      <a class="jump-pill jump-pill-demo" href="#live-demo">&#9654; Live Multi-Route Workspace</a>
      <a class="jump-pill jump-pill-code" href="#developer-code">&lt;/&gt; How This Is Set Up</a>
    </nav>

    <div id="live-demo" class="live-demo-anchor" tabindex="-1"></div>

    <section class="try-section" aria-label="3 things to try">
      <div class="section-head">
        <h2>3 Things To Try</h2>
        <span class="section-sub">Execute live runtime transitions directly or trigger them from the floating pane.</span>
      </div>
      <div class="try-grid">
        <article class="try-card">
          <h3>1. Open Floating Document PiP / Docked Coprocessor</h3>
          <p>
            Launch the 420×520 always-on-top Document PiP window (in Chromium) or focus the Docked BroadcastChannel pane if PiP is unavailable or framed.
          </p>
          <button type="button" class="btn btn-primary btn-small" data-try-action="launch-pip">Open Coprocessor Surface</button>
        </article>
        <article class="try-card">
          <h3>2. Navigate Across Workspace Routes &amp; Watch Route Sync</h3>
          <p>
            Step across <code>/</code>, <code>/workspace/specs</code>, <code>/workspace/audit</code>, and <code>/workspace/notes</code> via Navigation API or open a second tab to verify live sync.
          </p>
          <button type="button" class="btn btn-secondary btn-small" data-try-action="cycle-route">Cycle Next Route</button>
        </article>
        <article class="try-card">
          <h3>3. Pin Document Findings &amp; Run Checks From Inside Coprocessor</h3>
          <p>
            Pin the first span from the active route and execute a checklist verification, then watch frames arrive in the Wire Inspector below.
          </p>
          <button type="button" class="btn btn-secondary btn-small" data-try-action="pin-and-check">Pin Span + Run Check</button>
        </article>
      </div>
    </section>

    <section class="toolbar-bar" aria-label="Workspace navigation and coprocessor controls">
      <nav class="workspace-nav" aria-label="Workspace routes">
        ${navLinksHtml}
      </nav>
      <div class="toolbar-actions">
        <button type="button" id="btn-launch-pip" class="btn btn-primary">Open Document PiP (420×520)</button>
        <button type="button" id="btn-toggle-docked" class="btn btn-secondary">Focus Docked Pane</button>
        <button type="button" id="btn-toggle-nav-mode" class="btn btn-secondary" aria-pressed="true">Nav Mode: Navigation API</button>
        <a id="btn-open-tab" class="btn btn-ghost" href="${escapeHtml(route.path)}" target="_blank" rel="noopener">Open Route in New Tab</a>
      </div>
    </section>

    <div class="workspace-grid">
      ${renderMainContentHtml(route)}
      <aside id="docked-coprocessor" class="coprocessor-shell" aria-label="Coprocessor Pane">
        <div class="coprocessor-loading">Initializing Coprocessor Pane…</div>
      </aside>
    </div>

    <section class="inspector-section" aria-label="Protocol and edge telemetry">
      <details class="wire-accordion" name="wire" open>
        <summary>
          <span>BroadcastChannel Wire Inspector (<code>${escapeHtml(CHANNEL_NAME)}</code>)</span>
          <span class="wire-meta" id="wire-event-count">0 frames</span>
        </summary>
        <div class="wire-panel">
          <div class="wire-actions">
            <button type="button" id="btn-ping-bus" class="btn btn-small">Send PING_COPROCESSOR</button>
            <button type="button" id="btn-simulate-invalid" class="btn btn-small">Test Schema Rejection</button>
            <button type="button" id="btn-clear-wire" class="btn btn-small">Clear Log</button>
          </div>
          <pre class="code-view" tabindex="0"><code id="wire-log-code" data-lang="wire">Initializing BroadcastChannel listener on ${escapeHtml(CHANNEL_NAME)}...</code></pre>
        </div>
      </details>

      <details class="wire-accordion" name="wire">
        <summary>
          <span>Live Coprocessor State &amp; Container Query Metrics</span>
          <span class="wire-meta" id="state-seq-label">seq 0</span>
        </summary>
        <div class="wire-panel">
          <pre class="code-view" tabindex="0"><code id="state-json-code" data-lang="json">{}</code></pre>
        </div>
      </details>

      <details class="wire-accordion" name="wire">
        <summary>
          <span>Edge HTTP Headers, CSP &amp; Route Descriptor (<code>GET /api/routes</code>)</span>
          <span class="wire-meta" id="edge-route-label">${escapeHtml(route.path)}</span>
        </summary>
        <div class="wire-panel">
          <pre class="code-view" tabindex="0"><code id="edge-headers-code" data-lang="json">Loading /api/routes descriptor...</code></pre>
        </div>
      </details>
    </section>

    <figure class="diagram-card">
      <svg viewBox="0 0 880 248" width="880" height="248" role="img" aria-labelledby="arch-diagram-title arch-diagram-desc">
        <title id="arch-diagram-title">Runtime flow between Multi-Page Host Routes, BroadcastChannel Bus, and Persistent Document PiP Window</title>
        <desc id="arch-diagram-desc">Edge-rendered workspace routes connect via BroadcastChannel pip_coprocessor_bus to either a 420 by 520 Document Picture-in-Picture window or a docked fallback pane adapted with CSS container queries.</desc>
        <rect x="1" y="1" width="878" height="246" rx="8" fill="#faf8f4" stroke="#cfc8b8" />

        <rect x="24" y="24" width="256" height="200" rx="6" fill="#ffffff" stroke="#161614" stroke-width="1.5" />
        <text x="40" y="50" fill="#161614" font-family="Newsreader, Georgia, serif" font-size="16" font-weight="600">Multi-Page Host Routes</text>
        <text x="40" y="70" fill="#57534e" font-family="Inter, sans-serif" font-size="11">Cloudflare Worker SSR HTML</text>
        <rect x="40" y="84" width="104" height="24" rx="4" fill="#f6f3ec" stroke="#cfc8b8" />
        <text x="48" y="100" fill="#161614" font-family="JetBrains Mono, monospace" font-size="11">/</text>
        <rect x="152" y="84" width="112" height="24" rx="4" fill="#f6f3ec" stroke="#cfc8b8" />
        <text x="160" y="100" fill="#161614" font-family="JetBrains Mono, monospace" font-size="11">/workspace/specs</text>
        <rect x="40" y="116" width="104" height="24" rx="4" fill="#f6f3ec" stroke="#cfc8b8" />
        <text x="48" y="132" fill="#161614" font-family="JetBrains Mono, monospace" font-size="11">/workspace/audit</text>
        <rect x="152" y="116" width="112" height="24" rx="4" fill="#f6f3ec" stroke="#cfc8b8" />
        <text x="160" y="132" fill="#161614" font-family="JetBrains Mono, monospace" font-size="11">/workspace/notes</text>
        <text x="40" y="166" fill="#1d4ed8" font-family="JetBrains Mono, monospace" font-size="11">navigation.on("navigate")</text>
        <text x="40" y="184" fill="#57534e" font-family="Inter, sans-serif" font-size="11">or peer tabs on full reload</text>
        <text x="40" y="204" fill="#57534e" font-family="Inter, sans-serif" font-size="11">Origin-scoped DOM + CSP</text>

        <line x1="280" y1="104" x2="326" y2="104" stroke="#1d4ed8" stroke-width="2" />
        <polygon points="326,104 318,99 318,109" fill="#1d4ed8" />
        <line x1="326" y1="144" x2="280" y2="144" stroke="#161614" stroke-width="1.5" stroke-dasharray="4 3" />
        <polygon points="280,144 288,139 288,149" fill="#161614" />
        <text x="284" y="94" fill="#1d4ed8" font-family="JetBrains Mono, monospace" font-size="9">ROUTE_SYNC</text>
        <text x="284" y="162" fill="#57534e" font-family="JetBrains Mono, monospace" font-size="9">PIN / CHECK</text>

        <rect x="330" y="48" width="220" height="152" rx="6" fill="#18181b" stroke="#18181b" />
        <text x="348" y="76" fill="#f4f4f5" font-family="Newsreader, Georgia, serif" font-size="16" font-weight="600">BroadcastChannel Bus</text>
        <rect x="348" y="88" width="184" height="24" rx="4" fill="#27272a" stroke="#3f3f46" />
        <text x="358" y="104" fill="#93c5fd" font-family="JetBrains Mono, monospace" font-size="11">pip_coprocessor_bus</text>
        <text x="348" y="134" fill="#d4d4d8" font-family="JetBrains Mono, monospace" font-size="10">validateCoprocessorMessage()</text>
        <text x="348" y="152" fill="#d4d4d8" font-family="JetBrains Mono, monospace" font-size="10">applyCoprocessorState()</text>
        <text x="348" y="176" fill="#a1a1aa" font-family="Inter, sans-serif" font-size="11">Same-origin structured clone</text>

        <line x1="550" y1="104" x2="596" y2="104" stroke="#1d4ed8" stroke-width="2" />
        <polygon points="596,104 588,99 588,109" fill="#1d4ed8" />
        <line x1="596" y1="144" x2="550" y2="144" stroke="#161614" stroke-width="1.5" stroke-dasharray="4 3" />
        <polygon points="550,144 558,139 558,149" fill="#161614" />
        <text x="554" y="94" fill="#1d4ed8" font-family="JetBrains Mono, monospace" font-size="9">STATE</text>
        <text x="554" y="162" fill="#57534e" font-family="JetBrains Mono, monospace" font-size="9">COMMANDS</text>

        <rect x="600" y="24" width="256" height="200" rx="6" fill="#ffffff" stroke="#1d4ed8" stroke-width="2" />
        <text x="616" y="50" fill="#161614" font-family="Newsreader, Georgia, serif" font-size="16" font-weight="600">Persistent Coprocessor</text>
        <rect x="616" y="64" width="224" height="52" rx="4" fill="#f6f3ec" stroke="#cfc8b8" />
        <text x="626" y="84" fill="#161614" font-family="Inter, sans-serif" font-size="12" font-weight="600">Document PiP Window</text>
        <text x="626" y="102" fill="#1d4ed8" font-family="JetBrains Mono, monospace" font-size="10">requestWindow({ 420 × 520 })</text>
        <rect x="616" y="126" width="224" height="48" rx="4" fill="#faf8f4" stroke="#e4dfd3" />
        <text x="626" y="146" fill="#161614" font-family="Inter, sans-serif" font-size="12" font-weight="600">Docked Fallback Mode</text>
        <text x="626" y="164" fill="#57534e" font-family="JetBrains Mono, monospace" font-size="10">#docked-coprocessor (all browsers)</text>
        <text x="616" y="202" fill="#166534" font-family="JetBrains Mono, monospace" font-size="10">@container (max-width: 380px)</text>
      </svg>
      <figcaption>
        Architecture boundary: edge-rendered HTML documents synchronize via <code>BroadcastChannel("pip_coprocessor_bus")</code> with a persistent Document PiP window or docked fallback pane styled by CSS Container Queries.
      </figcaption>
    </figure>

    <section id="developer-code" class="dev-blueprint" aria-label="How this lab is set up">
      <div class="blueprint-header">
        <span class="blueprint-eyebrow">How This Is Set Up</span>
        <h2>Origin-Scoped Companion Window vs. Browser Extension</h2>
        <p class="blueprint-intro">Keeping a persistent companion tool window synchronized across <code>/workspace/*</code> transitions using standard origin-scoped Web APIs instead of a Manifest V3 extension.</p>
        <div class="blueprint-files" aria-label="Implementation source files">
          <span class="blueprint-files-label">Source files:</span>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/src/worker.ts" target="_blank" rel="noopener noreferrer">src/worker.ts</a>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/public/lib/coprocessor-protocol.js" target="_blank" rel="noopener noreferrer">public/lib/coprocessor-protocol.js</a>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/public/pip-pane.css" target="_blank" rel="noopener noreferrer">public/pip-pane.css</a>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/public/app.js" target="_blank" rel="noopener noreferrer">public/app.js</a>
        </div>
      </div>
      <div class="blueprint-compare">
        <div class="blueprint-col">
          <span class="blueprint-col-label blueprint-label-today">Extension baseline (Manifest V3)</span>
          <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">// manifest.json + extension service worker
{
  "manifest_version": 3,
  "permissions": ["sidePanel", "tabs", "storage"],
  "host_permissions": ["https://workspace.example/*"],
  "background": { "service_worker": "sw.js" }
}
// background/sw.js
chrome.tabs.onUpdated.addListener((tabId, info) =&gt; {
  if (info.url) chrome.runtime.sendMessage({ tabId, url: info.url });
});</code></pre>
        </div>
        <div class="blueprint-col">
          <span class="blueprint-col-label blueprint-label-future">Origin-scoped Web APIs (this lab)</span>
          <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">// public/app.js — Document PiP + BroadcastChannel + Navigation API
const hostChannel = new BroadcastChannel("pip_coprocessor_bus");
const pipWin = await window.documentPictureInPicture.requestWindow({
  width: 420,
  height: 520,
});
copyStylesheetsToPipWindow(pipWin.document);
createCoprocessorPane(pipWin.document, pipWin.document.body, "pip", options);

window.navigation.addEventListener("navigate", (event) =&gt; {
  const destUrl = new URL(event.destination.url);
  const route = getRouteByPath(destUrl.pathname);
  if (route &amp;&amp; event.canIntercept) {
    event.intercept({ handler: () =&gt; handleInterceptedRoute(route, destUrl, event.signal) });
  }
});</code></pre>
        </div>
      </div>
      <details class="blueprint-details blueprint-setup" open>
        <summary>Page Markup, Protocol Schema &amp; Container Queries</summary>
        <p class="blueprint-setup-note">Matches <code>src/worker.ts</code>, <code>public/lib/coprocessor-protocol.js</code>, <code>public/pip-pane.css</code>, and <code>public/app.js</code>.</p>
        <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">&lt;!-- 1. Edge-rendered Workspace Shell (src/worker.ts -&gt; renderPageHtml) --&gt;
&lt;link rel="stylesheet" href="/styles.css"&gt;
&lt;link rel="stylesheet" href="/pip-pane.css"&gt;
&lt;div class="workspace-grid"&gt;
  &lt;main id="workspace-main" data-route-path="/" data-route-title="Coprocessor Workspace Overview"&gt;...&lt;/main&gt;
  &lt;aside id="docked-coprocessor" class="coprocessor-shell" aria-label="Coprocessor Pane"&gt;&lt;/aside&gt;
&lt;/div&gt;
&lt;script type="module" src="/app.js"&gt;&lt;/script&gt;

// 2. Protocol Schema &amp; @container Rules (coprocessor-protocol.js + pip-pane.css)
export const CHANNEL_NAME = "pip_coprocessor_bus";
export const VALID_MESSAGE_TYPES = ["ROUTE_SYNC", "PIN_NOTE", "RUN_CHECK", "CLEAR_NOTES", "PING_COPROCESSOR"];
export const VALID_SOURCES = ["host", "pip", "docked", "tab"];
/* public/pip-pane.css */
.coprocessor-root { container: coprocessor / inline-size; display: grid; gap: 0.8rem; padding: 0.95rem; }
.coprocessor-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.45rem; }
@container (max-width: 380px) {
  .coprocessor-header, .coprocessor-toolbar { flex-direction: column; align-items: stretch; }
  .coprocessor-stats, .coprocessor-check-row, .coprocessor-note-form { grid-template-columns: minmax(0, 1fr); }
}</code></pre>
      </details>
      <details class="blueprint-details">
        <summary>Same-Document Route Swap &amp; Reducer Contract</summary>
        <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">// public/app.js — Navigation API handler swaps SSR #workspace-main without closing PiP
const response = await fetch(destUrl.pathname, { signal, headers: { "X-Coprocessor-Nav": "navigation-api" } });
const parsedDoc = new DOMParser().parseFromString(await response.text(), "text/html");
const nextMain = parsedDoc.getElementById("workspace-main");
const currentMain = document.getElementById("workspace-main");
if (nextMain &amp;&amp; currentMain) {
  currentMain.replaceWith(document.importNode(nextMain, true));
}
dispatchFromHost({ type: "ROUTE_SYNC", source: "host", timestamp: Date.now(), path: route.path, navigationMode: "navigation-api" });</code></pre>
      </details>
      <div class="blueprint-shifts">
        <div class="blueprint-shift-card">
          <span class="blueprint-shift-label">What is avoided</span>
          <p>Manifest V3 packaging, store review, host permissions, and an extension background service worker just to keep a companion panel alive across origin routes.</p>
        </div>
        <div class="blueprint-shift-card">
          <span class="blueprint-shift-label">What is explicit</span>
          <p>Opener-owned <code>documentPictureInPicture.requestWindow()</code> lifecycle, schema validation in <code>validateCoprocessorMessage()</code>, Navigation API DOM swaps, and <code>#docked-coprocessor</code> fallback.</p>
        </div>
        <div class="blueprint-shift-card">
          <span class="blueprint-shift-label">Platform limits tested</span>
          <p><code>window.documentPictureInPicture</code> is Chromium-only and disallowed inside cross-origin iframes; full reloads close the opener-owned PiP window, so peer tabs rehydrate via <code>localStorage</code> and <code>BroadcastChannel</code>.</p>
        </div>
      </div>
    </section>
  </div>

  <script type="module" src="/app.js"></script>
</body>
</html>`;
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      const pathname = url.pathname;

      console.log(
        JSON.stringify({
          message: "incoming request",
          method: request.method,
          path: pathname,
        })
      );

      if (pathname === "/api/routes") {
        if (request.method !== "GET" && request.method !== "HEAD") {
          return Response.json(
            { error: "Method not allowed" },
            { status: 405, headers: buildSecurityHeaders({ Allow: "GET, HEAD" }) }
          );
        }
        return Response.json(
          {
            channel: CHANNEL_NAME,
            routeCount: WORKSPACE_ROUTES.length,
            routes: WORKSPACE_ROUTES,
            capabilities: {
              documentPip: "window.documentPictureInPicture.requestWindow",
              broadcastChannel: "BroadcastChannel",
              navigationApi: "window.navigation",
            },
          },
          {
            status: 200,
            headers: buildSecurityHeaders({
              "X-Workspace-Api": "routes",
            }),
          }
        );
      }

      const route = getRouteByPath(pathname);
      if (route && (request.method === "GET" || request.method === "HEAD")) {
        const html = renderPageHtml(route);
        return new Response(request.method === "HEAD" ? null : html, {
          status: 200,
          headers: buildSecurityHeaders(
            {
              "Content-Type": "text/html; charset=utf-8",
              "X-Workspace-Route": route.path,
            },
            "no-cache"
          ),
        });
      }

      if (pathname.startsWith("/workspace/") || pathname.startsWith("/api/")) {
        return Response.json(
          { error: "Route not found", path: pathname },
          { status: 404, headers: buildSecurityHeaders() }
        );
      }

      if (env && env.ASSETS) {
        const assetResponse = await env.ASSETS.fetch(request);
        const headers = new Headers(assetResponse.headers);
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
        headers.set("Content-Security-Policy", CSP_DIRECTIVES);
        headers.set("Cache-Control", "no-cache");
        return new Response(assetResponse.body, {
          status: assetResponse.status,
          statusText: assetResponse.statusText,
          headers,
        });
      }

      return new Response("Not found", { status: 404, headers: buildSecurityHeaders() });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          error: errorMessage,
        })
      );
      return Response.json(
        { error: "Internal server error" },
        { status: 500, headers: buildSecurityHeaders() }
      );
    }
  },
} satisfies ExportedHandler<Env>;
