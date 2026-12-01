# pip-web-coprocessor

A standalone Cloudflare Workers and Web Platform prototype demonstrating a persistent floating coprocessor pane powered by `Document Picture-in-Picture`, `BroadcastChannel`, `Navigation API`, and CSS `@container` queries.

Motivating essays:
- [My Chrome extensions are just prompts](https://aifoc.us/my-chrome-extensions-are-just-prompts/)
- [Super apps](https://aifoc.us/super-apps/)

Primary specifications:
- [Document Picture-in-Picture API](https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API)
- [BroadcastChannel API](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel)
- [Navigation API](https://developer.mozilla.org/en-US/docs/Web/API/Navigation_API)

## Architecture

1. **Pure Protocol & State (`public/lib/coprocessor-protocol.js`, `.d.ts`)**
   - Defines `WORKSPACE_ROUTES` (`/`, `/workspace/specs`, `/workspace/audit`, `/workspace/notes`) with route checklists and inspectable document spans.
   - `validateCoprocessorMessage(msg)` enforces schema invariants across `ROUTE_SYNC`, `PIN_NOTE`, `RUN_CHECK`, `CLEAR_NOTES`, and `PING_COPROCESSOR`.
   - `applyCoprocessorState(prevState, msg)` implements a pure reducer tracking `currentPath`, `navigationCount`, `pinnedNotes`, `checklists`, and `lastCommand`.

2. **Edge Worker (`src/worker.ts`)**
   - Serves server-rendered HTML documents for `/`, `/workspace/specs`, `/workspace/audit`, and `/workspace/notes` and JSON route descriptors at `GET /api/routes`.
   - Emits `Content-Security-Policy` with `script-src 'self'` and `frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*;`.

3. **Client Runtime (`public/app.js`, `public/styles.css`, `public/pip-pane.css`)**
   - Opens a 420×520 always-on-top Document PiP window via `window.documentPictureInPicture.requestWindow()` when available, or renders the same pane in `#docked-coprocessor` when unsupported or restricted by iframe policy.
   - Adapts pane layout below 380px using `@container (max-width: 380px)`.
   - Intercepts same-origin route transitions with `Navigation API` (`navigation.addEventListener("navigate", ...)`), with a manual toggle for full-page reloads.
   - Synchronizes state across the host page, coprocessor pane, and peer browser tabs over `BroadcastChannel("pip_coprocessor_bus")`.
   - Constructs all dynamic DOM elements via `document.createElement` and `.textContent` with zero `innerHTML`.

## Local Development & Verification

```sh
npm install
npm run check
npm run dev
```
