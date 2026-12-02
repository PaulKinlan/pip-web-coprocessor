import {
  CHANNEL_NAME,
  WORKSPACE_ROUTES,
  getRouteByPath,
} from "../public/lib/coprocessor-protocol.js";
import {
  renderArchitectureDiagramHtml,
  renderMainContentHtml,
  renderPageHtml,
} from "./templates.ts";

export { renderArchitectureDiagramHtml, renderMainContentHtml, renderPageHtml };

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*",
].join("; ") + ";";

export function buildCspHeader(): string {
  return CSP_DIRECTIVES;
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

function isRunningUnderTestRunner(): boolean {
  const g = globalThis as {
    process?: {
      env?: Record<string, string | undefined>;
      argv?: string[];
    };
  };
  if (!g.process) return false;
  if (g.process.env?.NODE_TEST_CONTEXT) return true;
  if (Array.isArray(g.process.argv) && g.process.argv.includes("--test")) return true;
  return false;
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      const pathname = url.pathname;

      if (!isRunningUnderTestRunner()) {
        console.log(
          JSON.stringify({
            message: "incoming request",
            method: request.method,
            path: pathname,
          })
        );
      }

      if (pathname === "/index.html" && (request.method === "GET" || request.method === "HEAD")) {
        const redirectTarget = new URL("/", url);
        redirectTarget.search = url.search;
        return new Response(null, {
          status: 302,
          headers: buildSecurityHeaders({
            Location: `${redirectTarget.pathname}${redirectTarget.search}`,
          }),
        });
      }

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
