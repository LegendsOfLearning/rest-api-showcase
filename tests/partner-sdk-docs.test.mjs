import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const require = createRequire(import.meta.url);

function load(file) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require, process, URL });
  return exports;
}

test("the integration guide renders local, public SDK downloads and a stable section link", async () => {
  const docs = load("src/app/docs/page.tsx");
  const { middleware } = load("src/middleware.ts");
  const html = renderToStaticMarkup(await docs.default());
  assert.match(html, /id="player-sdk-v1"/);
  assert.match(html, /href="#player-sdk-v1"/);
  assert.match(html, /state\.gameplayMs/);
  assert.match(html, /connectPlayer/);
  const request = pathname => middleware({
    url: new URL(pathname, "https://example.org").href,
    nextUrl: { pathname, search: "" },
    cookies: { get: () => undefined }
  });
  for (const file of ["index.mjs", "index.d.mts"]) {
    const path = "/partner-sdk/v1/" + file;
    assert.ok(html.includes('href="' + path + '" download'));
    assert.match(readFileSync("public" + path, "utf8"), /connectPlayer/);
    assert.equal(request(path).headers.get("x-middleware-next"), "1");
  }
  assert.equal(request("/partner-sdk/v1/private").status, 307);
  assert.equal(request("/api/assignments").status, 307);
});

test("partner guides use two OAuth apps on the production API and check the application ID", async () => {
  const docs = load("src/app/docs/page.tsx");
  const guides = [
    renderToStaticMarkup(await docs.default()),
    ...["README.md", "public/partner-sdk/v1/README.md", "public/partner-api-node/v1/README.md"]
      .map(file => readFileSync(file, "utf8")),
  ];
  for (const guide of guides) {
    assert.doesNotMatch(guide, /staging|smartlittlecookies|sandbox/i);
    assert.match(guide, /https:\/\/api\.legendsoflearning\.com\/api\/v3/);
    assert.match(guide, /separate OAuth applications/i);
    assert.match(guide, /test app/i);
    assert.match(guide, /live (app|learners)/i);
    assert.match(guide, /GET \/applications\/me/);
    assert.match(guide, /expected application ID/i);
  }
  assert.match(guides[0], /login\?environment=production/);
  assert.match(guides[3], /environment: 'production'/);
  assert.match(guides[3], /app\.id !== Number\(process\.env\.LEGENDS_APPLICATION_ID\)/);
});

test("session monitoring starts on the server and leaves browser tracking optional", async () => {
  const docs = load("src/app/docs/page.tsx");
  const html = renderToStaticMarkup(await docs.default());
  assert.match(html, /id="assignment-sessions"/);
  assert.match(html, /href="#assignment-sessions"/);
  assert.ok(html.indexOf("getAssignmentSessions") < html.indexOf("connectPlayer"));
  assert.match(html, /GET \/api\/v3\/assignments\/\{id\}\/sessions/);
  assert.match(html, /assignments:read/);
  assert.match(html, /gameplay_ms/);
  assert.match(html, /activity_completed/);
  assert.match(html, /verifySessionWebhook/);
  assert.match(html, /partner-rest-api#session-webhooks/);
  assert.match(html, /session\.started/);
  assert.match(html, /game\.completed/);
  assert.match(html, /activity\.completed/);
  for (const file of ["index.mjs", "index.d.mts"]) {
    const path = "/partner-api-node/v1/" + file;
    assert.ok(html.includes('href="' + path + '" download'));
    assert.match(readFileSync("public" + path, "utf8"), /getAssignmentSessions/);
    assert.doesNotMatch(readFileSync("public/partner-sdk/v1/" + file, "utf8"), /getAssignmentSessions/);
  }
});
