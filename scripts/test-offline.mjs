// Checks the offline worker in a real browser, on the site in dist/:
//
//   npm run build && npm install --no-save playwright-core && node scripts/test-offline.mjs
//
// 1. a first visit saves the site, without loading the page twice
// 2. with the server gone, pages, the search and a shared Maker link still work
// 3. online, an address the worker has not saved goes to the server
// 4. after a deploy, an open page and the saved copy become the new version by themselves
//
// The "deploy" is a copy of dist/ in which the picker's script has another name, every page
// says so, and the old script is gone, as it is on the server.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { chromium } from "playwright-core";
import { encode, randomKaomoji } from "../src/lib/generator.js";

const DIST = new URL("../dist/", import.meta.url).pathname;
const PORT = 4399;
const SITE = `http://localhost:${PORT}`;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};

const filesUnder = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]));

function nextVersion() {
  const dir = mkdtempSync(join(tmpdir(), "kaomoji-next-"));
  cpSync(DIST, dir, { recursive: true });
  const old = readdirSync(join(dir, "_astro")).find((f) => f.startsWith("Picker."));
  renameSync(join(dir, "_astro", old), join(dir, "_astro", "Picker.next.js"));
  for (const f of filesUnder(dir).filter((f) => /\.(html|js)$/.test(f))) {
    const text = readFileSync(f, "utf8").replaceAll(old, "Picker.next.js").replaceAll("<body", '<body data-version="next"');
    writeFileSync(f, f.endsWith("/sw.js") ? text.replace(/revision:(["`])/g, "revision:$1next") : text);
  }
  return { dir, old };
}

// Answers as the live site does: no file is a 404 with the 404 page, and nothing is kept
// without asking again. /og/maker stands for the paths the Worker answers.
function serve(dir) {
  const log = [];
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, SITE);
    const send = (status, type, body) => {
      log.push({ status, pathname });
      res.writeHead(status, { "content-type": type, "cache-control": "public, max-age=0, must-revalidate" }).end(body);
    };
    if (pathname === "/og/maker") return send(200, "text/plain", "from the server");
    const file = join(dir, pathname, pathname.endsWith("/") ? "index.html" : "");
    if (existsSync(file) && statSync(file).isFile()) return send(200, TYPES[extname(file)] ?? "text/plain", readFileSync(file));
    if (pathname === "/404/") return send(200, TYPES[".html"], readFileSync(join(dir, "404.html")));
    return send(404, TYPES[".html"], readFileSync(join(dir, "404.html")));
  });
  return new Promise((ready) => server.listen(PORT, () => ready({
    log,
    stop: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }),
  })));
}

const next = nextVersion();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/usr/bin/chromium" });
let server = await serve(DIST);
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const loads = [];
  page.on("load", () => loads.push(page.url()));
  const version = () => page.evaluate(() => document.body.dataset.version ?? "first");
  const saved = () => page.evaluate(async () => {
    const names = await caches.keys();
    const keys = await Promise.all(names.map(async (n) => (await caches.open(n)).keys()));
    return keys.flat().map((r) => new URL(r.url).pathname);
  });

  await page.goto(`${SITE}/`);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === "activated", null, { timeout: 30_000 })
    .catch(() => assert.fail("no page registers the offline worker"));
  await page.waitForTimeout(1000);
  assert.equal(loads.length, 1, "a first visit loads the page once");
  const paths = await saved();
  assert.equal(new Set(paths).size, paths.length, "nothing is saved twice");
  assert.ok(!paths.some((p) => p.endsWith("/index.html")), "each page is saved once, under its own address");
  console.log(`ok  first visit: ${paths.length} files saved`);

  await server.stop();
  for (const path of ["/", "/kaomoji/happy/", "/t/shrug/", "/tags/", "/maker/", "/download/"]) {
    await page.goto(SITE + path);
    const canonical = await page.getAttribute('link[rel="canonical"]', "href");
    assert.equal(new URL(canonical).pathname, path, `offline, ${path} is itself`);
  }
  const { selection, value } = randomKaomoji();
  await page.goto(`${SITE}/maker/?k=${encode(selection)}`);
  await page.waitForFunction((v) => document.querySelector(".builder-preview")?.textContent === v, value, { timeout: 5000 })
    .catch(() => assert.fail("offline, a shared Maker link does not open its own face"));
  await page.goto(`${SITE}/`);
  await page.locator('astro-island[component-url*="Picker"]:not([ssr])').waitFor({ state: "attached", timeout: 5000 });
  await page.fill('input[type="search"]', "table flip");
  await page.waitForFunction(() => document.querySelector(".a-cell")?.textContent.includes("┻━┻"), null, { timeout: 5000 })
    .catch(() => assert.fail("offline, the search finds nothing"));
  console.log("ok  offline: pages, search and a shared Maker link");

  server = await serve(DIST);
  const missing = await page.goto(`${SITE}/t/no-such-tag/`);
  assert.equal(missing.status(), 404, "online, an unknown address is the server's 404, not the home page");
  const image = await page.goto(`${SITE}/og/maker?k=x`);
  assert.equal(await image.text(), "from the server", "online, the Worker's own paths reach it");
  console.log("ok  online: what is not saved goes to the server");

  await page.goto(`${SITE}/kaomoji/happy/`);
  assert.equal(await version(), "first");
  await server.stop();
  server = await serve(next.dir);
  loads.length = 0;
  await page.goto(`${SITE}/kaomoji/happy/`);
  await page.waitForFunction(() => document.body?.dataset.version === "next", null, { timeout: 30_000 })
    .catch(() => assert.fail("an open page stays on the old version"));
  await page.waitForTimeout(2000);
  assert.equal(loads.length, 2, "the old page and then the new one, and no more");
  assert.ok(!(await saved()).includes(`/_astro/${next.old}`), "the old script is no longer saved");
  assert.deepEqual(server.log.filter((r) => r.status === 404), [], "nothing asked for a file that is gone");
  await server.stop();
  await page.goto(`${SITE}/kaomoji/kawaii/`);
  assert.equal(await version(), "next", "offline after the deploy, the new version");
  console.log("ok  deploy: the open page and the saved copy are the new version");
} finally {
  await browser.close();
  await server.stop().catch(() => {});
  rmSync(next.dir, { recursive: true });
}
