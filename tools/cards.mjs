// Makes the two pictures that show faces: the shelf on the home page and the
// link preview. Run after render.mjs: node tools/cards.mjs
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../src/web/", import.meta.url));
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)("playwright");
const types = { ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const body = await readFile(web + req.url.slice(1)).catch(() => Buffer.from("<!doctype html>"));
  res.writeHead(200, { "content-type": types[extname(req.url)] ?? "text/html" }).end(body);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const browser = await chromium.launch();
const { LINES } = await import("../src/web/cast.js");

async function shoot(name, width, height, scale, css, build, arg) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.setContent(`<link rel="stylesheet" href="/court.css"><style>${css}</style><body></body>`);
  await page.evaluate(build, arg);
  await page.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode())]));
  await page.waitForTimeout(200);
  const png = (await page.screenshot({ omitBackground: true })).toString("base64");
  const type = name.endsWith("jpg") ? "image/jpeg" : "image/webp";
  const url = await page.evaluate(
    async ([data, kind]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
      canvas.getContext("2d").drawImage(image, 0, 0);
      return canvas.toDataURL(kind, 0.86);
    },
    [png, type],
  );
  const body = Buffer.from(url.split(",")[1], "base64");
  await writeFile(web + name, body);
  console.log(name, `${Math.round(body.length / 1024)} kB`);
  await page.close();
}

await shoot("shelf.webp", 1000, 82, 2, "html,body{background:transparent;margin:0;min-height:0}body{display:flex}.actor{position:relative;width:96px;margin:1px 2px;flex:none}", async (kinds) => {
  const { thing } = await import("/cast.js");
  document.body.innerHTML = kinds.map((kind) => `<div class="actor">${thing(kind)}</div>`).join("");
}, Object.keys(LINES));

await shoot("share.jpg", 1200, 630, 1, `body{margin:0;overflow:hidden;background:url(/backdrop.webp) 46% 30%/auto 128%}
body:before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(255,196,40,.94) 34%,rgba(255,196,40,.1) 78%)}
h1{position:absolute;left:26px;top:52px;width:640px}.bubble{position:absolute;left:62px;top:356px;width:500px;font-size:35px;padding:24px 28px}
.bubble:after{left:auto;right:-11px;bottom:52px;translate:0 0;background:#fff}.actor{position:absolute;left:594px;top:44px;width:590px}.wood{position:absolute;left:606px;top:470px;width:570px;height:291px}.wood b{font-size:54px;margin-top:-34px}`, async () => {
  const { thing } = await import("/cast.js");
  document.body.innerHTML = `<h1><img src="/title.webp"></h1><div class="bubble">I will rest when the fuel finish.</div><div class="actor" data-mood="smug">${thing("generator")}</div><div class="wood"><b>Defendant</b></div>`;
});
await browser.close();
server.close();
