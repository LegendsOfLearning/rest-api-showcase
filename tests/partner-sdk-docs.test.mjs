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
