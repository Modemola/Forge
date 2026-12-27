import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const DIR = new URL("./web/", import.meta.url);
const TYPES: Record<string, string> = {
  js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", txt: "text/plain; charset=utf-8", woff2: "font/woff2", jpg: "image/jpeg", webp: "image/webp",
};

export type Asset = { type: string; body: Buffer; gzip?: Buffer };

/** Everything the pages load, read once at start. Only these names can ever be served. */
const ASSETS = new Map<string, Asset>();
const hash = createHash("sha256");
for (const name of readdirSync(DIR).sort()) {
  const body = readFileSync(new URL(name, DIR));
  const type = TYPES[name.split(".").at(-1)!];
  if (!type) continue;
  hash.update(name).update(body);
  ASSETS.set(name, { type, body, ...(/^text/.test(type) && { gzip: gzipSync(body) }) });
}
const VERSION = hash.digest("hex").slice(0, 10);

export const findAsset = (path: string): Asset | undefined => ASSETS.get(/^\/assets\/\w+\/([\w.-]+)$/.exec(path)?.[1] ?? "");

/** The version in the address changes with the files, so browsers can keep them for good. */
export const asset = (name: string): string => `/assets/${VERSION}/${name}`;
