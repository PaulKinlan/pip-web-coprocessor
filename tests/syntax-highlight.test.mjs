import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  detectLanguage,
  highlightElement,
  tokenizeCode,
} from "../public/lib/syntax-highlight.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");

describe("CSP-safe syntax highlighter and security hygiene", () => {
  it("tokenizes JS + HTML + @container snippets losslessly", () => {
    const sample = [
      "<!-- 1. Edge-rendered Workspace Shell -->",
      '<main id="workspace-main" data-route-path="/">...</main>',
      "/* public/pip-pane.css */",
      "@container (max-width: 380px) { .coprocessor-stats { grid-template-columns: minmax(0, 1fr); } }",
      "const compact = width <= 380 && count < 10;",
      'const bus = new BroadcastChannel("pip_coprocessor_bus");',
    ].join("\n");

    assert.equal(detectLanguage(sample), "js");
    const tokens = tokenizeCode(sample, "js");
    assert.equal(tokens.map((t) => t.value).join(""), sample);

    const types = new Set(tokens.map((t) => t.type));
    assert.ok(types.has("cm"));
    assert.ok(types.has("tag"));
    assert.ok(types.has("attr"));
    assert.ok(types.has("str"));
    assert.ok(types.has("kw"));
    assert.ok(types.has("num"));
    assert.ok(types.has("fn"));
    assert.ok(tokens.some((t) => t.type === "kw" && t.value === "@container"));
  });

  it("tokenizes JSON state snapshots losslessly", () => {
    const sample = JSON.stringify(
      {
        activeSurface: "document-pip",
        status: "passed",
        error: "REJECTED",
        eventSeq: 7,
        isFramed: false,
      },
      null,
      2
    );

    assert.equal(detectLanguage(sample), "json");
    const tokens = tokenizeCode(sample, "json");
    assert.equal(tokens.map((t) => t.value).join(""), sample);

    assert.ok(tokens.some((t) => t.type === "key" && t.value === '"activeSurface"'));
    assert.ok(tokens.some((t) => t.type === "ok" && t.value === '"document-pip"'));
    assert.ok(tokens.some((t) => t.type === "ok" && t.value === '"passed"'));
    assert.ok(tokens.some((t) => t.type === "deny" && t.value === '"REJECTED"'));
    assert.ok(tokens.some((t) => t.type === "num" && t.value === "7"));
    assert.ok(tokens.some((t) => t.type === "kw" && t.value === "false"));
  });

  it("tokenizes BroadcastChannel wire logs losslessly", () => {
    const sample = [
      "[12:00:01.000] → HOST (POST)",
      '{"type":"ROUTE_SYNC","source":"host","path":"/workspace/specs"}',
      "[12:00:02.000] ← HOST_BUS (REJECTED) — Unknown route",
    ].join("\n");

    assert.equal(detectLanguage(sample), "wire");
    const tokens = tokenizeCode(sample, "wire");
    assert.equal(tokens.map((t) => t.value).join(""), sample);

    assert.ok(tokens.some((t) => t.type === "ok" && t.value === "(POST)"));
    assert.ok(tokens.some((t) => t.type === "deny" && t.value === "(REJECTED)"));
    assert.ok(tokens.some((t) => t.type === "key" && t.value === '"type"'));
  });

  it("renders into DOM via DocumentFragment without innerHTML", () => {
    const rendered = [];
    const fakeDoc = {
      createDocumentFragment() {
        const nodes = [];
        return {
          nodes,
          appendChild(node) {
            nodes.push(node);
            return node;
          },
        };
      },
      createTextNode(data) {
        return { kind: "text", text: data };
      },
      createElement(tagName) {
        return { kind: tagName, className: "", textContent: "" };
      },
    };
    const fakeEl = {
      textContent: 'export const CHANNEL_NAME = "pip_coprocessor_bus";',
      dataset: { lang: "js" },
      ownerDocument: fakeDoc,
      replaceChildren(fragment) {
        rendered.length = 0;
        for (const n of fragment.nodes) {
          rendered.push({
            className: n.className,
            text: n.kind === "text" ? n.text : n.textContent,
          });
        }
      },
    };

    highlightElement(fakeEl);
    assert.equal(fakeEl.dataset.highlighted, "true");
    assert.equal(
      rendered.map((n) => n.text).join(""),
      'export const CHANNEL_NAME = "pip_coprocessor_bus";'
    );
    assert.ok(rendered.some((n) => n.className === "hl-kw" && n.text === "export"));
    assert.ok(rendered.some((n) => n.className === "hl-str" && n.text === '"pip_coprocessor_bus"'));
  });

  it("keeps client scripts and worker free of unsafe HTML/script sinks", () => {
    const files = [
      "public/app.js",
      "public/lib/coprocessor-protocol.js",
      "public/lib/channel-router.js",
      "public/lib/runtime-probes.js",
      "public/lib/host-dom-actions.js",
      "public/lib/syntax-highlight.js",
      "src/worker.ts",
      "src/templates.ts",
    ];
    const sinkRe =
      /\.(innerHTML|outerHTML)\b|\b(insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|document\.write)\b|\beval\s*\(|\bnew\s+Function\b/;

    for (const rel of files) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      assert.equal(sinkRe.test(content), false, `Unsafe sink detected in ${rel}`);
    }
  });
});
