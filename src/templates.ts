import {
  CHANNEL_NAME,
  WORKSPACE_ROUTES,
  type WorkspaceRoute,
} from "../public/lib/coprocessor-protocol.js";

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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
          <p class="check-detail" data-check-detail="${escapeHtml(item.id)}" hidden></p>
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
        <span class="block-hint">Pin a passage or highlight text below to send a live note over <code>${escapeHtml(CHANNEL_NAME)}</code> to the companion window.</span>
      </div>
      <div class="spans-list">
        ${spansHtml}
      </div>
    </section>

    <section class="workspace-block" aria-labelledby="checklist-heading">
      <div class="block-header">
        <div>
          <h3 id="checklist-heading">Live Runtime &amp; Browser Checks</h3>
          <span class="block-hint">Each check inspects real browser APIs, CSP headers, or synced state rather than returning canned results.</span>
        </div>
        <button type="button" class="btn btn-small" data-run-all-checks="${escapeHtml(route.path)}">Run All Checks</button>
      </div>
      <ul class="checklist-list">
        ${checklistHtml}
      </ul>
    </section>

    <section class="workspace-block" aria-labelledby="ledger-heading">
      <div class="block-header">
        <div>
          <h3 id="ledger-heading">Synchronized Notes Ledger</h3>
          <span class="block-hint">Notes pinned here or in the floating companion stay in sync across route changes and extra tabs.</span>
        </div>
        <button type="button" class="btn btn-small" data-clear-all-notes>Clear All Notes</button>
      </div>
      <div id="host-notes-ledger" class="notes-ledger">
        <p class="empty-note">No notes pinned yet. Pin a document span above, capture selected text, or submit a note from the Coprocessor pane.</p>
      </div>
    </section>
  </main>`;
}

export function renderArchitectureDiagramHtml(): string {
  return `<figure class="diagram-card" aria-labelledby="arch-title">
      <div class="arch-head">
        <span class="arch-kicker">Architecture</span>
        <span id="arch-title" class="arch-heading">How multi-page routes stay synced with a floating companion window</span>
      </div>

      <div class="arch-origin-zone">
        <div class="arch-zone-label">Same-Origin Browser Boundary · Origin-scoped DOM, BroadcastChannel &amp; localStorage</div>
        <div class="arch-flow">
          <section class="arch-node arch-node-client" aria-label="Multi-page host routes">
            <span class="arch-node-tag">Host Page</span>
            <h3 class="arch-node-title">Multi-Page Workspace Routes</h3>
            <div class="arch-chip-row" aria-label="Workspace route paths">
              <span class="arch-chip arch-chip-neutral">/</span>
              <span class="arch-chip arch-chip-neutral">/workspace/specs</span>
              <span class="arch-chip arch-chip-neutral">/workspace/audit</span>
              <span class="arch-chip arch-chip-neutral">/workspace/notes</span>
            </div>
            <code class="arch-code-pill">navigation.addEventListener("navigate")</code>
            <ul class="arch-bullets">
              <li><code>event.intercept()</code> swaps <code>#workspace-main</code> without closing the PiP window</li>
              <li>Re-applies reversible host text highlights when returning to a route</li>
              <li>Extra tabs reload state from origin <code>localStorage</code></li>
            </ul>
          </section>

          <div class="arch-connector" aria-hidden="true">
            <span class="arch-edge-label">Route &amp; note sync</span>
            <svg class="arch-arrow" viewBox="0 0 24 24" width="20" height="20" fill="none">
              <path d="M12 4v14m0 0-5-5m5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>

          <section class="arch-node arch-node-broker" aria-label="BroadcastChannel Bus">
            <span class="arch-node-tag">Message Bus</span>
            <h3 class="arch-node-title">BroadcastChannel <code class="arch-inline-file">${escapeHtml(CHANNEL_NAME)}</code></h3>
            <code class="arch-code-pill">new BroadcastChannel("${escapeHtml(CHANNEL_NAME)}")</code>
            <ol class="arch-steps">
              <li>Validates message type, route path, and text length bounds</li>
              <li>Applies each valid event through a pure state reducer</li>
              <li>Delivers structured-clone updates to the companion pane and peer tabs</li>
              <li>Persists snapshots in <code>localStorage</code> for newly opened tabs</li>
            </ol>
            <p class="arch-footnote">Malformed messages are logged as <code>REJECTED</code> and never mutate state.</p>
          </section>

          <div class="arch-connector" aria-hidden="true">
            <span class="arch-edge-label">State &amp; checks</span>
            <svg class="arch-arrow" viewBox="0 0 24 24" width="20" height="20" fill="none">
              <path d="M12 4v14m0 0-5-5m5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </div>

          <div class="arch-outcomes" aria-label="Coprocessor rendering surfaces">
            <section class="arch-node arch-node-allow" aria-label="Document PiP window surface">
              <span class="arch-status arch-status-allow">Top-Level Chromium</span>
              <h3 class="arch-node-title">Floating Document PiP Window</h3>
              <code class="arch-code-pill arch-code-allow">requestWindow({ width: 420, height: 520 })</code>
              <div class="arch-chip-row" aria-label="Document PiP properties">
                <span class="arch-chip">Click-activated</span>
                <span class="arch-chip">@container (&lt;=380px)</span>
                <span class="arch-chip">Text Highlight + Undo</span>
              </div>
            </section>

            <section class="arch-node arch-node-fallback" aria-label="Docked fallback surface">
              <span class="arch-status arch-status-fallback">Framed / All Browsers</span>
              <h3 class="arch-node-title">Docked Fallback Pane</h3>
              <code class="arch-code-pill arch-code-fallback">#docked-coprocessor (BroadcastChannel)</code>
              <p class="arch-note">Runs automatically inside iframes or non-Chromium browsers using the same message bus and container-query layout.</p>
            </section>
          </div>
        </div>
      </div>

      <section class="arch-worker-bar" aria-label="Cloudflare Edge Worker">
        <div class="arch-worker-head">
          <h3 class="arch-worker-title">Cloudflare Edge Worker <code class="arch-inline-file">src/worker.ts</code></h3>
          <span class="arch-worker-badge">HTML &amp; CSP Server</span>
        </div>
        <p class="arch-worker-desc">
          Server-renders all four workspace routes, exposes <code>GET /api/routes</code>, and sends strict CSP headers (<code>script-src 'self'</code>, <code>object-src 'none'</code>, <code>frame-ancestors</code>) with <code>Cache-Control: no-cache</code>.
        </p>
      </section>

      <figcaption>
        Server-rendered workspace pages sync over <code>BroadcastChannel("${escapeHtml(CHANNEL_NAME)}")</code> with either an always-on-top Document PiP window or the docked fallback pane.
      </figcaption>
    </figure>`;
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
        <a href="https://aifoc.us/" target="_blank" rel="noopener noreferrer">aifoc.us</a>
        <span aria-hidden="true">/</span>
        <a href="https://aifoc.us/my-chrome-extensions-are-just-prompts/" target="_blank" rel="noopener noreferrer">my chrome extensions are just prompts</a>
        <span aria-hidden="true">/</span>
        <a href="https://aifoc.us/super-apps/" target="_blank" rel="noopener noreferrer">Super apps</a>
      </nav>
      <div class="spec-links">
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API" target="_blank" rel="noopener noreferrer">Document PiP Spec</a>
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel" target="_blank" rel="noopener noreferrer">BroadcastChannel</a>
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API" target="_blank" rel="noopener noreferrer">Navigation API</a>
        <a href="https://github.com/PaulKinlan/pip-web-coprocessor" target="_blank" rel="noopener noreferrer">GitHub</a>
      </div>
    </div>
  </header>

  <div class="page-shell">
    <section id="embed-pip-banner" class="embed-pip-banner" aria-label="Standalone top-level Document PiP launch banner" hidden>
      <div class="embed-banner-copy">
        <span class="embed-banner-tag">Framed Embed Mode</span>
        <p>
          <strong>Document Picture-in-Picture requires a top-level browsing context</strong> and is blocked inside iframes by browser specification.
          This embed runs the docked <code>BroadcastChannel</code> coprocessor; open standalone to launch the floating 420×520 PiP window.
        </p>
        <div class="embed-status-pills">
          <span class="embed-pill" id="embed-surface-pill">Docked BroadcastChannel</span>
          <span class="embed-pill" id="embed-route-pill">${escapeHtml(route.path)}</span>
        </div>
      </div>
      <div class="embed-banner-actions">
        <a id="btn-embed-open-standalone" class="btn btn-primary btn-small" href="${escapeHtml(route.path)}" target="_blank" rel="noopener noreferrer">Open Top-Level Tab for Document PiP &#8599;</a>
      </div>
    </section>

    <section class="masthead">
      <p class="eyebrow">Persistent Floating Assistant · Origin-Scoped Web APIs</p>
      <h1>Document Picture-in-Picture Coprocessor</h1>
      <p class="lede">
        Keep a floating companion panel open while moving across pages on a standard website—without packaging a browser extension.
        The <a href="https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API" target="_blank" rel="noopener noreferrer">Document Picture-in-Picture API</a>
        opens an always-on-top HTML window, the
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API" target="_blank" rel="noopener noreferrer">Navigation API</a>
        swaps server-rendered pages in place so that window stays alive,
        <a href="https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel" target="_blank" rel="noopener noreferrer"><code>BroadcastChannel</code></a>
        syncs notes and live checks across windows and tabs, and
        <a href="https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries" target="_blank" rel="noopener noreferrer">CSS Container Queries</a>
        adapt the panel layout when resized.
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

    <section class="why-callout" aria-label="Why this matters, what it opens up, and how the tests work">
      <div class="why-callout-grid">
        <div class="why-callout-item">
          <span class="why-label">Why This Matters</span>
          <p>
            Ordinary in-page assistant sidebars reset or disappear whenever a user navigates to another route, forcing
            teams into shipping Chrome extensions just to preserve a companion UI. Standard origin-scoped browser APIs
            let websites keep a floating tool panel alive across routes with zero extension install.
          </p>
        </div>
        <div class="why-callout-item">
          <span class="why-label">What This Opens Up</span>
          <p>
            Floating, persistent cross-page browser assistants for documentation review, audit checklists, live text
            clipping, and reversible host page highlighting—with an automatic docked <code>BroadcastChannel</code>
            fallback inside iframes or non-Chromium browsers.
          </p>
        </div>
        <div class="why-callout-item">
          <span class="why-label">How The Tests Work</span>
          <p>
            Launch the 420×520 Document PiP window (in a top-level Chromium tab) or use the docked pane, step across
            all four workspace routes without losing pinned notes or highlights, run live browser checks, and test the
            2-second user-activation expiry probe to observe <code>NotAllowedError</code>.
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
        <span class="section-sub">Test the floating companion window, cross-route persistence, and real browser checks.</span>
      </div>
      <div class="try-grid">
        <article class="try-card">
          <h3>1. Open Floating PiP or Test Activation Expiry</h3>
          <p>
            Open the always-on-top Document PiP window (in a top-level Chromium tab), or wait out the 2-second gesture
            window to watch the browser reject <code>requestWindow()</code> with <code>NotAllowedError</code>.
          </p>
          <div class="try-card-actions">
            <button type="button" class="btn btn-primary btn-small" data-try-action="launch-pip">Open Companion Window</button>
            <button type="button" class="btn btn-secondary btn-small" data-try-action="probe-activation-timeout">Test 2s Expiry</button>
          </div>
        </article>
        <article class="try-card">
          <h3>2. Switch Pages Without Losing State</h3>
          <p>
            Highlight host text from the companion pane, move across <code>/workspace/*</code> pages via the Navigation
            API, and confirm notes and highlights survive and undo cleanly.
          </p>
          <button type="button" class="btn btn-secondary btn-small" data-try-action="cycle-route">Go To Next Page</button>
        </article>
        <article class="try-card">
          <h3>3. Pin a Passage &amp; Run a Live Check</h3>
          <p>
            Pin the first document span to the companion ledger and run a real runtime probe that reports measured
            <code>passed</code> or <code>failed</code> evidence in the Wire Inspector.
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
        <button type="button" id="btn-probe-activation-timeout" class="btn btn-secondary">Test 2s Activation Timeout</button>
        <a id="btn-open-tab" class="btn btn-ghost" href="${escapeHtml(route.path)}" target="_blank" rel="noopener noreferrer">Open Route in New Tab</a>
      </div>
    </section>

    <div id="activation-probe-result" class="probe-banner" role="status" aria-live="polite" hidden></div>
    <div id="nav-error-banner" class="nav-error-banner" role="alert" hidden></div>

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

    ${renderArchitectureDiagramHtml()}

    <section id="developer-code" class="dev-blueprint" aria-label="How this lab is set up">
      <div class="blueprint-header">
        <span class="blueprint-eyebrow">How This Is Set Up</span>
        <h2>Origin-Scoped Companion Window vs. Browser Extension</h2>
        <p class="blueprint-intro">Keeping a persistent companion tool window synchronized across <code>/workspace/*</code> transitions using standard origin-scoped Web APIs instead of a Manifest V3 extension.</p>
        <div class="blueprint-files" aria-label="Implementation source files">
          <span class="blueprint-files-label">Source files:</span>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/src/worker.ts" target="_blank" rel="noopener noreferrer">src/worker.ts</a>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/src/templates.ts" target="_blank" rel="noopener noreferrer">src/templates.ts</a>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/public/lib/coprocessor-protocol.js" target="_blank" rel="noopener noreferrer">public/lib/coprocessor-protocol.js</a>
          <a class="blueprint-file-link" href="https://github.com/PaulKinlan/pip-web-coprocessor/blob/main/public/lib/runtime-probes.js" target="_blank" rel="noopener noreferrer">public/lib/runtime-probes.js</a>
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
        <p class="blueprint-setup-note">Matches <code>src/templates.ts</code>, <code>public/lib/coprocessor-protocol.js</code>, <code>public/pip-pane.css</code>, and <code>public/app.js</code>.</p>
        <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">&lt;!-- 1. Edge-rendered Workspace Shell (src/templates.ts -&gt; renderPageHtml) --&gt;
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
        <summary>Guarded Same-Document Route Swap &amp; Highlight Re-Application</summary>
        <pre class="code-view blueprint-code" tabindex="0"><code data-lang="js">// public/app.js — Navigation API handler aborts ROUTE_SYNC when fetch or DOM swap fails
const response = await fetch(destUrl.pathname, { signal, headers: { "X-Coprocessor-Nav": "navigation-api" } });
if (!response.ok) throw new Error(\`HTTP \${response.status}\`);
const parsedDoc = new DOMParser().parseFromString(await response.text(), "text/html");
const nextMain = parsedDoc.getElementById("workspace-main");
const currentMain = document.getElementById("workspace-main");
if (!nextMain || !currentMain) throw new Error("Missing #workspace-main in edge response");
currentMain.replaceWith(document.importNode(nextMain, true));
highlightStore.reapplyForRoute(document, document.getElementById("workspace-main"), route.path);
channelRouter.dispatchFromHost({ type: "ROUTE_SYNC", source: "host", timestamp: Date.now(), path: route.path, navigationMode: "navigation-api" });</code></pre>
      </details>
      <div class="blueprint-shifts">
        <div class="blueprint-shift-card">
          <span class="blueprint-shift-label">What is avoided</span>
          <p>Manifest V3 packaging, store review, host permissions, and an extension background service worker just to keep a companion panel alive across origin routes.</p>
        </div>
        <div class="blueprint-shift-card">
          <span class="blueprint-shift-label">What is explicit</span>
          <p>Opener-owned <code>documentPictureInPicture.requestWindow()</code> lifecycle, real runtime probe execution, schema validation in <code>validateCoprocessorMessage()</code>, Navigation API DOM swaps, and <code>#docked-coprocessor</code> fallback.</p>
        </div>
        <div class="blueprint-shift-card">
          <span class="blueprint-shift-label">Platform limits tested</span>
          <p><code>window.documentPictureInPicture</code> is Chromium-only, requires transient user activation (verified via the 2s timeout probe), and is disallowed inside cross-origin iframes; full reloads close the opener-owned PiP window.</p>
        </div>
      </div>
    </section>

    <details class="glossary-panel" aria-label="Key terms and further reading">
      <summary>Key terms &amp; further reading</summary>
      <dl class="glossary-list">
        <dt><a href="https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API" target="_blank" rel="noopener noreferrer">Document Picture-in-Picture API &#8599;</a></dt>
        <dd>A Chromium API that opens an always-on-top HTML window owned by the opener document, requires a recent user click, and is disallowed inside embedded iframes.</dd>
        <dt><a href="https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel" target="_blank" rel="noopener noreferrer"><code>BroadcastChannel</code> API &#8599;</a></dt>
        <dd>An origin-scoped browser message bus that lets tabs, docked panes, and PiP windows exchange structured-clone state updates without a server.</dd>
        <dt><a href="https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API" target="_blank" rel="noopener noreferrer">Navigation API &#8599;</a></dt>
        <dd>A modern routing API whose <code>navigate</code> event can intercept same-origin link clicks and swap page HTML in place so the opener-owned PiP window stays open.</dd>
        <dt><a href="https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries" target="_blank" rel="noopener noreferrer">CSS Container Queries (<code>@container</code>) &#8599;</a></dt>
        <dd>Style rules that respond to a component's own width rather than the full browser viewport, adapting the companion pane cleanly between a wide sidebar and a narrow PiP window.</dd>
        <dt><a href="https://developer.mozilla.org/en-US/docs/Web/Security/User_activation" target="_blank" rel="noopener noreferrer">Transient User Activation &#8599;</a></dt>
        <dd>The short browser window after a user click or keypress during which privileged calls like <code>requestWindow()</code> succeed before failing with <code>NotAllowedError</code>.</dd>
      </dl>
    </details>
  </div>

  <script type="module" src="/app.js"></script>
</body>
</html>`;
}
