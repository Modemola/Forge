// Makes the artwork in src/web/art. Only needed after changing a model:
//   npm install --no-save three@0.180 playwright && node tools/render.mjs [name...]
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const three = process.env.THREE_DIR ?? dirname(createRequire(import.meta.url).resolve("three/package.json"));
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)("playwright");
const out = process.env.ART_DIR ?? join(here, "../src/web");

const types = { ".js": "text/javascript", ".html": "text/html" };
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path === "/") {
    const imports = { three: "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" };
    return res.writeHead(200, { "content-type": "text/html" }).end(`<script type="importmap">${JSON.stringify({ imports })}</script>`);
  }
  const file = path.startsWith("/three/") ? join(three, path.slice(7)) : join(here, path);
  const body = await readFile(file).catch(() => null);
  res.writeHead(body ? 200 : 404, { "content-type": types[extname(file)] ?? "text/plain" }).end(body);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
page.on("pageerror", (error) => console.error("page:", error.message));
page.on("console", (line) => line.type() === "error" && console.error("page:", line.text()));
await page.goto(`http://127.0.0.1:${server.address().port}/`);
const wanted = process.argv.slice(2);
const names = await page.evaluate(async () => Object.keys((await import("/models.js")).THINGS));
await mkdir(out, { recursive: true });
const samples = Number(process.env.SAMPLES) || undefined;
const faces = {};
for (const name of names.filter((n) => !wanted.length || wanted.includes(n))) {
  const began = Date.now();
  const { url, face } = await page.evaluate(
    async ([key, count]) => {
      const { kit, photograph } = await import("/studio.js");
      const { THINGS, SHOTS } = await import("/models.js");
      const k = kit();
      THINGS[key](k);
      return photograph(k, { width: 680, height: 562, ...SHOTS?.[key], ...(count && { samples: count }) });
    },
    [name, samples],
  );
  const type = /image\/(\w+)/.exec(url)[1];
  const body = Buffer.from(url.split(",")[1], "base64");
  await writeFile(join(out, `${name}.${type}`), body);
  if (face) faces[name] = face;
  console.log(name, `${Math.round(body.length / 1024)} kB`, `${Date.now() - began} ms`, face ?? "");
}
// Where each live face sits, as percentages of its picture.
const list = join(out, "faces.js");
const known = await readFile(list, "utf8").then((text) => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), () => ({}));
const all = Object.entries({ ...known, ...faces }).sort(([a], [b]) => (a < b ? -1 : 1));
if (Object.keys(faces).length) await writeFile(list, `// Made by tools/render.mjs: left, top and size of each face.\nexport const FACES = {\n${all.map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n};\n`);
await browser.close();
server.close();
