import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { ScriptedBrain } from "../src/brain.ts";
import { RulingStore, sealed, SEALED, spokenWinner } from "../src/ruling.ts";
import { toAppeal } from "../src/appeal.ts";
import { createCourt } from "../src/server.ts";
import { chooseDatabase, FileVault, RedisVault, type Vault } from "../src/vault.ts";
import { until, wait } from "./helpers.ts";

/** A stand-in for Upstash that knows the few commands the court uses. */
const data = new Map<string, string>();
const commands: string[][] = [];
let up = true;
let server: Server;
let url: string;
let dir: string;

function run([name, key = "", value = "", ...options]: string[]) {
  if (name === "GET") return data.get(key) ?? null;
  if (name === "DEL") return data.delete(key) ? 1 : 0;
  if (options.includes("NX") && data.has(key)) return null;
  data.set(key, value);
  return "OK";
}

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "vault-"));
  server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const reply = (status: number, content: object) => res.writeHead(status).end(JSON.stringify(content));
    if (!up) return reply(503, {});
    if (req.headers.authorization !== "Bearer secret") return reply(401, { error: "WRONGPASS" });
    commands.push(JSON.parse(body));
    reply(200, { result: run(commands.at(-1)!) });
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://localhost:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => {
  data.clear();
  commands.length = 0;
  up = true;
});
after(async () => {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true });
});

const redis = () => new RedisVault({ url, token: "secret", retryMs: 20 }, "ruling:");

test("files and the database behave the same", async () => {
  for (const vault of [new FileVault(join(dir, "same")), redis()] as Vault[]) {
    assert.equal(await vault.get("1"), null);
    assert.equal(await vault.set("1", "first", true), true);
    assert.equal(await vault.set("1", "second", true), false);
    assert.equal(await vault.get("1"), "first");
    await vault.set("1", "third");
    assert.equal(await vault.get("1"), "third");
    await vault.delete("1");
    await vault.delete("1");
    assert.equal(await vault.get("1"), null);
  }
});

test("rulings outlive a restart, and expire after 60 days", async () => {
  const id = await new RulingStore(redis()).reserve();
  await new RulingStore(redis()).save(id, { ...SEALED, memory: "a private greeting" });
  const stored = await new RulingStore(redis()).get(id);
  assert.equal(stored?.status, "ready");
  assert.doesNotMatch([...data.values()].join(), /private greeting/);
  for (const command of commands.filter(([name]) => name === "SET")) {
    assert.deepEqual(command.slice(3, 5), ["EX", String(60 * 24 * 60 * 60)]);
  }
});

test("while the database is down, a ruling can be read, and it is sent later", async () => {
  up = false;
  const vault = redis();
  const store = new RulingStore(vault);
  const id = await store.reserve();
  await store.save(id, SEALED);
  assert.equal((await store.get(id))?.status, "ready");
  assert.equal(await vault.flush(), false);
  assert.equal(data.size, 0);
  up = true;
  await until(() => data.size === 1);
  assert.equal(JSON.parse(data.get(`ruling:${id}`)!).status, "ready");
  assert.equal(await vault.flush(), true);
});

test("quick changes to one ruling land in order", async () => {
  const vault = redis();
  await Promise.all(["one", "two", "three"].map((value) => vault.set("1", value)));
  assert.equal(data.get("ruling:1"), "three");
  assert.equal(await vault.flush(), true);
});

test("a request to be forgotten is not lost while the database is down", async () => {
  const vault = redis();
  await vault.set("caller", "joke");
  up = false;
  await vault.delete("caller");
  assert.equal(await vault.get("caller"), null);
  up = true;
  await until(() => data.size === 0);
});

test("an unreachable database is not reported as a missing case", async () => {
  const court = createCourt({
    publicHost: "court.example.com", phone: "", authToken: null, maxCalls: 2, maxPerNumber: 2, practicePerDay: 5,
    brain: new ScriptedBrain(), store: new RulingStore(redis()), memories: null, judgeRuling: async () => SEALED,
  });
  await new Promise<void>((resolve) => court.http.listen(0, resolve));
  const page = `http://localhost:${(court.http.address() as AddressInfo).port}/ruling?id=123456`;
  assert.equal((await fetch(page)).status, 404);
  up = false;
  const closed = await fetch(page);
  assert.equal(closed.status, 503);
  assert.match(await closed.text(), /records room is locked/);
  court.http.closeAllConnections();
  court.http.close();
});

test("a case left unfinished by a crash does not stay pending for ever", async () => {
  const store = new RulingStore(redis());
  const id = await store.reserve();
  assert.equal((await store.get(id))?.status, "pending");
  assert.equal(await store.get(id, Date.now() + 2 * 60 * 60 * 1000), null);
});

test("database settings are tidied and checked", () => {
  const read = (UPSTASH_REDIS_REST_URL?: string, UPSTASH_REDIS_REST_TOKEN?: string) =>
    chooseDatabase({ UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN });
  assert.equal(read(), null);
  assert.deepEqual(read('"https://x.upstash.io/"', " abc "), { url: "https://x.upstash.io", token: "abc" });
  assert.throws(() => read("https://x.upstash.io"), /both/);
  assert.throws(() => read("redis://x.upstash.io", "abc"), /https/);
});

const DAY = 24 * 60 * 60 * 1000;

test("an appeal does not give the old card another sixty days", async () => {
  for (const vault of [redis(), new FileVault(join(dir, "dates"))] as Vault[]) {
    const id = "123456";
    const date = new Date(Date.now() - 59 * DAY).toISOString();
    await vault.set(id, JSON.stringify({ id, status: "ready", date, ruling: SEALED }));
    const store = new RulingStore(vault);
    await store.save("654321", SEALED, toAppeal((await store.get(id))!)!);
    assert.equal((await store.get(id))!.appealedBy, "654321");
  }
  const last = commands.filter(([name, key]) => name === "SET" && key === "ruling:123456").at(-1)!;
  assert.ok(Number(last[4]) <= DAY / 1000, last[4]);
  assert.ok(Date.now() - (await stat(join(dir, "dates", "123456.json"))).mtimeMs > 58 * DAY);
});

test("an appeal decided while the database is down is linked once it is back", async () => {
  const store = new RulingStore(redis(), 20);
  const id = await store.reserve();
  await store.save(id, SEALED);
  const appeal = toAppeal((await store.get(id))!)!;
  up = false;
  await store.save("654321", SEALED, appeal);
  up = true;
  await until(() => /654321/.test(data.get(`ruling:${id}`) ?? ""));
});

test("a change made the moment another finishes is still sent", async () => {
  const vault = redis();
  await vault.set("1", "one");
  const first = vault.set("1", "two");
  for (let i = 0; i < 40; i++) void Promise.resolve().then(() => {});
  await first.then(() => vault.set("1", "three"));
  assert.equal(data.get("ruling:1"), "three");
  assert.equal(await vault.flush(), true);
  await wait(5);
});

test("when nobody can write the card, it still agrees with the verdict", () => {
  const turns = (text: string) => [{ caller: "x", cue: "", spoken: [{ role: "JUDGE" as const, text }] }];
  const appeal = (winner: "plaintiff" | "defendant") => ({ id: "1", title: "t", thing: "the kettle", winner, reason: "", sentence: "", quote: "", round: 1 });
  assert.equal(sealed(turns("I find for the kettle.")).winner, "defendant");
  assert.equal(sealed(turns("I find for the plaintiff.")), SEALED);
  assert.equal(sealed(turns("My ruling stands."), appeal("defendant")).winner, "defendant");
  assert.equal(sealed(turns("I overturn my ruling."), appeal("defendant")).winner, "plaintiff");
  assert.equal(sealed(turns("And that is all."), appeal("defendant")).winner, "defendant", "nothing is overturned by accident");
  assert.equal(spokenWinner(turns("I find for your kettle.")), "defendant");
  assert.equal(spokenWinner(turns("I find for plaintiff.")), "plaintiff");
  assert.equal(spokenWinner(turns("I find for you.")), "plaintiff");
  assert.equal(spokenWinner(turns("I find the kettle guilty.")), "plaintiff");
  assert.equal(spokenWinner(turns("I find the kettle not guilty.")), "defendant");
  assert.equal(spokenWinner(turns("Court is adjourned.")), null);
});
