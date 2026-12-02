import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  CHANNEL_NAME,
  WORKSPACE_ROUTES,
  applyCoprocessorState,
  createInitialCoprocessorState,
  getRouteByPath,
  normalizeCoprocessorState,
  validateCoprocessorMessage,
} from "../public/lib/coprocessor-protocol.js";
import worker, { buildCspHeader } from "../src/worker.ts";

describe("coprocessor-protocol workspace routes", () => {
  it("defines the 4 canonical workspace routes with checklists and spans", () => {
    const paths = WORKSPACE_ROUTES.map((r) => r.path);
    assert.deepEqual(paths, ["/", "/workspace/specs", "/workspace/audit", "/workspace/notes"]);
    for (const route of WORKSPACE_ROUTES) {
      assert.ok(route.checklist.length >= 3, `${route.path} should expose checklist items`);
      assert.ok(route.spans.length >= 3, `${route.path} should expose inspectable spans`);
    }
  });

  it("normalizes trailing slashes and rejects unknown paths", () => {
    assert.equal(getRouteByPath("/")?.id, "overview");
    assert.equal(getRouteByPath("/workspace/specs/")?.id, "specs");
    assert.equal(getRouteByPath("/workspace/unknown"), null);
  });
});

describe("validateCoprocessorMessage", () => {
  it("accepts valid messages for all 5 protocol types", () => {
    const now = 1764620000000;
    const validPayloads = [
      { type: "ROUTE_SYNC", source: "host", timestamp: now, path: "/workspace/specs", navigationMode: "navigation-api" },
      {
        type: "PIN_NOTE",
        source: "pip",
        timestamp: now + 1,
        path: "/workspace/audit",
        note: { id: "n1", text: "Verify CSP frame-ancestors header", spanId: "span-audit-csp-frame", tag: "security" },
      },
      {
        type: "RUN_CHECK",
        source: "docked",
        timestamp: now + 2,
        path: "/workspace/notes",
        checkId: "notes-cross-route-retention",
        status: "passed",
        detail: "1 cross-route note retained across 2 navigations.",
      },
      { type: "CLEAR_NOTES", source: "pip", timestamp: now + 3, scope: "route", path: "/workspace/audit" },
      { type: "PING_COPROCESSOR", source: "tab", timestamp: now + 4, nonce: "boot", activePath: "/" },
    ];

    for (const payload of validPayloads) {
      const res = validateCoprocessorMessage(payload);
      assert.equal(res.valid, true, `Expected valid for ${payload.type}: ${res.valid ? "" : res.error}`);
    }
  });

  it("rejects malformed, out-of-bounds, and schema-violating messages", () => {
    const now = 1764620000000;
    const invalidPayloads = [
      null,
      [],
      { type: "UNKNOWN_TYPE", source: "host", timestamp: now },
      { type: "ROUTE_SYNC", source: "extension", timestamp: now, path: "/" },
      { type: "ROUTE_SYNC", source: "host", timestamp: -5, path: "/" },
      { type: "ROUTE_SYNC", source: "host", timestamp: now, path: "/workspace/nonexistent" },
      { type: "PIN_NOTE", source: "host", timestamp: now, path: "/", note: { id: "n1", text: "   " } },
      { type: "PIN_NOTE", source: "host", timestamp: now, path: "/", note: { id: "n2", text: "x".repeat(501) } },
      { type: "RUN_CHECK", source: "pip", timestamp: now, path: "/workspace/specs", checkId: "overview-pip-capability" },
      { type: "RUN_CHECK", source: "pip", timestamp: now, path: "/workspace/specs", checkId: "specs-user-activation", status: "skipped" },
      { type: "RUN_CHECK", source: "pip", timestamp: now, path: "/workspace/specs", checkId: "specs-user-activation", status: "failed", detail: "d".repeat(241) },
      { type: "CLEAR_NOTES", source: "pip", timestamp: now, scope: "route" },
      { type: "PING_COPROCESSOR", source: "host", timestamp: now, activePath: "/bad-route" },
    ];

    for (const payload of invalidPayloads) {
      const res = validateCoprocessorMessage(payload);
      assert.equal(res.valid, false, `Expected invalid for ${JSON.stringify(payload)}`);
    }
  });
});

describe("applyCoprocessorState reducer", () => {
  it("transitions across all 4 routes, pins notes, runs checks, and stays pure", () => {
    const s0 = createInitialCoprocessorState("/");
    const t0 = 1764620000000;

    // Initial handshake does not increment navigationCount
    const sInit = applyCoprocessorState(s0, {
      type: "ROUTE_SYNC",
      source: "host",
      timestamp: t0,
      path: "/",
      navigationMode: "initial",
    });
    assert.equal(sInit.navigationCount, 0);

    // Navigate across /workspace/specs -> /workspace/audit -> /workspace/notes
    const s1 = applyCoprocessorState(sInit, {
      type: "ROUTE_SYNC",
      source: "host",
      timestamp: t0 + 10,
      path: "/workspace/specs",
      navigationMode: "navigation-api",
    });
    const s2 = applyCoprocessorState(s1, {
      type: "PIN_NOTE",
      source: "host",
      timestamp: t0 + 20,
      path: "/workspace/specs",
      note: { id: "spec-note", spanId: "span-specs-pip-constraints", text: "Origin inherited from opener" },
    });
    const s3 = applyCoprocessorState(s2, {
      type: "ROUTE_SYNC",
      source: "host",
      timestamp: t0 + 30,
      path: "/workspace/audit",
      navigationMode: "navigation-api",
    });
    const s4 = applyCoprocessorState(s3, {
      type: "RUN_CHECK",
      source: "pip",
      timestamp: t0 + 40,
      path: "/workspace/audit",
      checkId: "audit-csp-headers",
      status: "passed",
      detail: "Edge CSP verified: script-src 'self', object-src 'none', frame-ancestors.",
    });
    const s5 = applyCoprocessorState(s4, {
      type: "ROUTE_SYNC",
      source: "tab",
      timestamp: t0 + 50,
      path: "/workspace/notes",
      navigationMode: "full-reload",
    });

    assert.equal(s0.navigationCount, 0);
    assert.equal(s0.pinnedNotes.length, 0);
    assert.equal(s5.currentPath, "/workspace/notes");
    assert.equal(s5.navigationCount, 3);
    assert.equal(s5.pinnedNotes.length, 1);
    assert.equal(s5.pinnedNotes[0].path, "/workspace/specs");
    assert.equal(s5.checklists["/workspace/audit"]["audit-csp-headers"].status, "passed");
    assert.equal(s5.checklists["/workspace/audit"]["audit-csp-headers"].runCount, 1);
    assert.match(s5.checklists["/workspace/audit"]["audit-csp-headers"].detail ?? "", /object-src 'none'/);
    assert.equal(s5.lastCommand?.type, "ROUTE_SYNC");

    // Invalid message leaves state unchanged
    const sIgnored = applyCoprocessorState(s5, { type: "PIN_NOTE", source: "host", timestamp: t0 + 60, path: "/invalid" });
    assert.equal(sIgnored, s5);

    // Scoped clear removes matching route notes; full clear empties notes
    const s6 = applyCoprocessorState(s5, {
      type: "PIN_NOTE",
      source: "pip",
      timestamp: t0 + 70,
      path: "/workspace/notes",
      note: { id: "notes-note", text: "Keep this until full clear" },
    });
    const s7 = applyCoprocessorState(s6, {
      type: "CLEAR_NOTES",
      source: "pip",
      timestamp: t0 + 80,
      scope: "route",
      path: "/workspace/specs",
    });
    assert.equal(s7.pinnedNotes.length, 1);
    assert.equal(s7.pinnedNotes[0].id, "notes-note");

    const s8 = applyCoprocessorState(s7, {
      type: "CLEAR_NOTES",
      source: "host",
      timestamp: t0 + 90,
      scope: "all",
    });
    assert.equal(s8.pinnedNotes.length, 0);

    const s9 = applyCoprocessorState(s8, {
      type: "PING_COPROCESSOR",
      source: "pip",
      timestamp: t0 + 100,
      nonce: "check-alive",
    });
    assert.equal(s9.pingCount, 1);
    assert.equal(s9.lastPingAt, t0 + 100);
  });

  it("normalizes corrupted persistence snapshots safely", () => {
    const recovered = normalizeCoprocessorState({ currentPath: "/bad", navigationCount: -9, pinnedNotes: [null] }, "/workspace/audit");
    assert.equal(recovered.currentPath, "/workspace/audit");
    assert.equal(recovered.navigationCount, 0);
    assert.deepEqual(recovered.pinnedNotes, []);
  });
});

describe("Cloudflare Worker routes and CSP headers", () => {
  const mockEnv = {
    ASSETS: {
      async fetch() {
        return new Response("Not found", { status: 404 });
      },
    },
  };
  const mockCtx = {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  };

  it("renders all 4 workspace routes with CSP frame-ancestors, no-cache headers, and hypothesis section", async () => {
    for (const route of WORKSPACE_ROUTES) {
      const req = new Request(`https://pip-web-coprocessor.example${route.path}`);
      const res = await worker.fetch(req, mockEnv, mockCtx);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("x-workspace-route"), route.path);
      assert.equal(res.headers.get("cache-control"), "no-cache");
      assert.equal(res.headers.get("x-frame-options"), null);
      assert.match(res.headers.get("content-type") ?? "", /^text\/html/);
      assert.equal(res.headers.get("content-security-policy"), buildCspHeader());
      assert.ok(
        (res.headers.get("content-security-policy") ?? "").includes("object-src 'none';"),
        "CSP must include object-src 'none'"
      );
      assert.ok(
        (res.headers.get("content-security-policy") ?? "").includes(
          "frame-ancestors 'self' https://aifoc.us https://*.aifoc.us http://localhost:* http://127.0.0.1:*;"
        )
      );

      const html = await res.text();
      assert.ok(html.includes(`data-route-path="${route.path}"`));
      assert.ok(html.includes('class="why-callout"'));
      assert.ok(html.includes("3 Things To Try"));
      assert.ok(html.includes('<details class="wire-accordion" name="wire" open>'));
      assert.ok(html.includes('id="embed-pip-banner"'));
      assert.ok(html.includes('id="btn-probe-activation-timeout"'));
      assert.ok(html.includes('class="arch-origin-zone"'));
      assert.ok(html.includes('class="arch-flow"'));
      assert.equal(
        /<svg[\s\S]*?<text\b/i.test(html),
        false,
        "SSR HTML must contain zero <text> elements inside <svg>"
      );
      assert.equal(
        /\son[a-z]+\s*=/i.test(html),
        false,
        "SSR HTML must contain zero inline on*= event handler attributes"
      );
      const blankAnchors = html.match(/<a\b[^>]*target="_blank"[^>]*>/g) ?? [];
      assert.ok(blankAnchors.length > 0, "Expected external target=_blank links");
      for (const anchor of blankAnchors) {
        assert.ok(
          anchor.includes('rel="noopener noreferrer"'),
          `External link missing rel="noopener noreferrer": ${anchor}`
        );
      }
      assert.ok(
        html.indexOf('id="live-demo"') < html.indexOf('id="developer-code"'),
        "Live workspace should appear before developer setup section"
      );
    }
  });

  it("redirects GET and HEAD /index.html cleanly to / preserving query string", async () => {
    const getRes = await worker.fetch(
      new Request("https://pip-web-coprocessor.example/index.html?embed=1"),
      mockEnv,
      mockCtx
    );
    assert.equal(getRes.status, 302);
    assert.equal(getRes.headers.get("location"), "/?embed=1");
    assert.equal(getRes.headers.get("content-security-policy"), buildCspHeader());

    const headRes = await worker.fetch(
      new Request("https://pip-web-coprocessor.example/index.html", { method: "HEAD" }),
      mockEnv,
      mockCtx
    );
    assert.equal(headRes.status, 302);
    assert.equal(headRes.headers.get("location"), "/");
  });

  it("applies no-cache and CSP headers to static assets served via env.ASSETS", async () => {
    const assetEnv = {
      ASSETS: {
        async fetch() {
          return new Response("body {}", {
            status: 200,
            headers: { "Content-Type": "text/css; charset=utf-8" },
          });
        },
      },
    };
    const res = await worker.fetch(
      new Request("https://pip-web-coprocessor.example/styles.css"),
      assetEnv,
      mockCtx
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    assert.equal(res.headers.get("x-frame-options"), null);
    assert.equal(res.headers.get("content-security-policy"), buildCspHeader());
  });

  it("serves GET /api/routes and rejects unsupported methods and unknown workspace routes", async () => {
    const apiRes = await worker.fetch(new Request("https://pip-web-coprocessor.example/api/routes"), mockEnv, mockCtx);
    assert.equal(apiRes.status, 200);
    const body = await apiRes.json();
    assert.equal(body.channel, CHANNEL_NAME);
    assert.equal(body.routeCount, 4);
    assert.equal(body.routes.length, 4);

    const postRes = await worker.fetch(
      new Request("https://pip-web-coprocessor.example/api/routes", { method: "POST" }),
      mockEnv,
      mockCtx
    );
    assert.equal(postRes.status, 405);

    const notFoundRes = await worker.fetch(
      new Request("https://pip-web-coprocessor.example/workspace/does-not-exist"),
      mockEnv,
      mockCtx
    );
    assert.equal(notFoundRes.status, 404);
  });

  it("contains zero innerHTML or unsafe HTML sink calls in client scripts", () => {
    const appJs = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
    const protocolJs = readFileSync(new URL("../public/lib/coprocessor-protocol.js", import.meta.url), "utf8");
    const sinkPattern = /\.(innerHTML|outerHTML)\b|\binsertAdjacentHTML\b/;
    assert.equal(sinkPattern.test(appJs), false, "public/app.js must not use innerHTML/outerHTML/insertAdjacentHTML");
    assert.equal(sinkPattern.test(protocolJs), false, "coprocessor-protocol.js must not use innerHTML/outerHTML/insertAdjacentHTML");
  });
});
