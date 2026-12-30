import assert from "node:assert/strict";
import { get } from "node:http";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { connect as dial, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import twilio from "twilio";
import { WebSocket } from "ws";
import { ScriptedBrain, type Brain } from "../src/brain.ts";
import type { Outbound } from "../src/call.ts";
import { MemoryStore } from "../src/memory.ts";
import { RulingStore, SEALED } from "../src/ruling.ts";
import { cleanThing } from "../src/script.ts";
import { createCourt } from "../src/server.ts";
import { FileVault } from "../src/vault.ts";
import { until, wait } from "./helpers.ts";

const TOKEN = "test-token";
const HOST = "court.example.com";
let dir: string;
let memories: MemoryStore;
let port: number;
let court: ReturnType<typeof createCourt>;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "court-"));
  memories = new MemoryStore("secret", new FileVault(join(dir, "memories")));
  court = createCourt({
    publicHost: HOST, phone: "+1 555 010 0199", authToken: TOKEN, maxCalls: 2, maxPerNumber: 2, practicePerDay: 5,
    brain: new ScriptedBrain(), store: new RulingStore(new FileVault(join(dir, "rulings"))), memories,
    judgeRuling: async () => ({ ...SEALED, title: "<b>Clock</b>", memory: "You again. The clock sends its regards." }),
  });
  await new Promise<void>((resolve) => court.http.listen(0, resolve));
  port = (court.http.address() as AddressInfo).port;
});

after(async () => {
  for (const call of court.live.values()) call.dispose();
  court.http.closeAllConnections();
  court.http.close();
  await rm(dir, { recursive: true });
});

const sign = (url: string, params = {}) => twilio.getExpectedTwilioSignature(TOKEN, url, params);

function ring(from: string, signature?: string) {
  const params = { From: from };
  return fetch(`http://localhost:${port}/voice`, {
    method: "POST",
    body: new URLSearchParams(params),
    headers: { "x-twilio-signature": signature ?? sign(`https://${HOST}/voice`, params) },
  });
}

function connect(sessionId: string, from = "") {
  const ws = new WebSocket(`ws://localhost:${port}/court`, {
    headers: { "x-twilio-signature": sign(`wss://${HOST}/court`) },
  });
  const sent: Outbound[] = [];
  ws.on("message", (data) => sent.push(JSON.parse(String(data))));
  ws.on("open", () => ws.send(JSON.stringify({ type: "setup", sessionId, from })));
  const say = (voicePrompt: string) => ws.send(JSON.stringify({ type: "prompt", voicePrompt, last: true }));
  return { ws, sent, say };
}

test("answering a call returns Conversation Relay instructions", async () => {
  const res = await ring("+15550100001");
  const xml = await res.text();
  assert.equal(res.status, 200);
  assert.match(xml, /<ConversationRelay url="wss:\/\/court\.example\.com\/court"/);
});

test("requests that Twilio did not sign are refused", async () => {
  assert.equal((await ring("+15550100001", "forged")).status, 403);
  const ws = new WebSocket(`ws://localhost:${port}/court`);
  const status = await new Promise((resolve) => ws.on("unexpected-response", (_req, res) => resolve(res.statusCode)));
  assert.equal(status, 403);
});

test("a number that keeps calling gets a polite busy message", async () => {
  await ring("+15550100002");
  await ring("+15550100002");
  assert.match(await (await ring("+15550100002")).text(), /court is full/);
});

test("a dropped connection picks the same trial back up", async () => {
  const first = connect("VX1");
  await until(() => first.sent.length > 0);
  first.say("I'm suing my alarm clock");
  await until(() => court.live.get("VX1")?.turns[0]?.spoken.length === 3);
  const call = court.live.get("VX1");
  first.ws.terminate();
  await wait(50);
  const second = connect("VX1");
  await until(() => second.ws.readyState === second.ws.OPEN);
  await wait(30);
  second.say("It was seven");
  await until(() => second.sent.some((m) => m.type === "text" && m.last));
  assert.equal(court.live.get("VX1"), call);
  assert.equal(second.sent[0]!.type, "config", "the voice is set again on the new connection");
  second.ws.close(1000);
  await until(() => !court.live.has("VX1"));
  await until(() => call!.ended);
  await wait(50);
  assert.equal((await readdir(join(dir, "rulings"))).length, 0, "an unfinished trial leaves no record");
});

test("a verdict files a ruling that opens by case number, with text escaped", async () => {
  const { ws, sent, say } = connect("VX2");
  await until(() => sent.length > 0);
  for (let turn = 0; turn < 5; turn++) {
    say("Guilty");
    await until(() => (court.live.get("VX2")?.turns[turn]?.spoken.length ?? 0) >= 2);
    await wait(30);
  }
  await until(() => sent.some((m) => m.type === "text" && m.token.includes("Your ruling is case")));
  const [file] = await readdir(join(dir, "rulings"));
  const id = file!.slice(0, 6);
  await wait(50);
  const html = await (await fetch(`http://localhost:${port}/ruling?id=${id.slice(0, 3)}-${id.slice(3)}`)).text();
  assert.match(html, /&#60;b&#62;Clock/);
  assert.ok(!html.includes("<b>Clock"));
  assert.equal((await fetch(`http://localhost:${port}/ruling?id=../../etc`)).status, 404);
  ws.close(1000);
});

async function playOut(session: ReturnType<typeof connect>, id: string) {
  await until(() => session.sent.length > 0);
  for (let turn = 0; turn < 5; turn++) {
    session.say("Guilty");
    await until(() => (court.live.get(id)?.turns[turn]?.spoken.length ?? 0) >= 2);
    await wait(30);
  }
}
const spoken = (sent: Outbound[]) => sent.map((m) => (m.type === "text" ? m.token : "")).join("");

test("a caller is remembered only after saying yes, and can be forgotten", async () => {
  const phone = "+15550100077";
  const key = memories.key(phone)!;

  const no = connect("VX3", phone);
  await playOut(no, "VX3");
  await until(() => spoken(no.sent).includes("Yes, or no?"));
  no.say("No, please don't");
  await until(() => spoken(no.sent).includes("Then we never met"));
  await wait(30);
  assert.equal(await memories.get(key), null);
  no.ws.close(1000);

  const yes = connect("VX4", phone);
  await playOut(yes, "VX4");
  await until(() => spoken(yes.sent).includes("Yes, or no?"));
  yes.say("Yes o, no wahala");
  await until(() => spoken(yes.sent).includes("It's in the file"));
  await wait(50);
  assert.ok(await memories.get(key));
  assert.ok(!JSON.stringify(await readdir(join(dir, "memories"))).includes("5550100077"), "the number is not in the file name");
  yes.ws.close(1000);

  const again = connect("VX5", phone);
  await until(() => spoken(again.sent).includes("You again. The clock sends its regards."));
  again.say("Forget me");
  await until(() => spoken(again.sent).includes("Your file is gone"));
  await wait(30);
  assert.equal(await memories.get(key), null);
  again.ws.close(1000);
});

test("sounds are served, and withheld numbers are never remembered", async () => {
  const res = await fetch(`http://localhost:${port}/sounds/gavel.wav`);
  assert.equal(res.headers.get("content-type"), "audio/wav");
  assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0, 4).toString(), "RIFF");
  assert.equal((await fetch(`http://localhost:${port}/sounds/constructor.wav`)).status, 404);
  assert.equal(memories.key("anonymous"), null);
});

test("a trial can be played in the browser, but not from another website", async () => {
  assert.equal((await fetch(`http://localhost:${port}/practice`)).status, 200);
  const open = (origin: string) => new WebSocket(`ws://localhost:${port}/practice`, { headers: { origin } });
  const outsider = open("https://elsewhere.example");
  await new Promise((resolve) => outsider.on("unexpected-response", (_req, res) => resolve(res.statusCode)));

  const ws = open(`http://localhost:${port}`);
  const sent: { type: string; role?: string; id?: string }[] = [];
  ws.on("message", (data) => sent.push(JSON.parse(String(data))));
  await until(() => sent.some((m) => m.type === "text"));
  assert.ok(sent.some((m) => m.type === "speaker" && m.role === "JUDGE"));
  assert.ok(!sent.some((m) => m.type === "config"));
  for (let turn = 0; turn < 5; turn++) {
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Guilty", last: true }));
    await wait(60);
  }
  await until(() => sent.some((m) => m.type === "ruling" && /^\d{6}$/.test(m.id!)));
  ws.close();
  await wait(30);
});

test("the browser court already knows what is being sued, and never pretends to be a phone", async () => {
  const page = await (await fetch(`http://localhost:${port}/practice?sue=${encodeURIComponent("my <b>alarm</b> clock")}`)).text();
  assert.match(page, /You v\. your b alarm b clock/);
  assert.match(await (await fetch(`http://localhost:${port}/practice?appeal=123456`)).text(), /The appeal/);
  const listen = async (query: string) => {
    const ws = new WebSocket(`ws://localhost:${port}/practice${query}`, { headers: { origin: `http://localhost:${port}` } });
    const words: string[] = [];
    ws.on("message", (data) => words.push(JSON.parse(String(data)).token ?? ""));
    await until(() => /\?/.test(words.join("")));
    ws.close();
    return words.join("");
  };
  const told = await listen("?sue=I%27m+suing+my+%5Blaughs%5D+kettle");
  assert.match(told, /You are suing your laughs kettle\. What did it do to you\?/);
  assert.doesNotMatch(told, /phone call/);
  const serious = await listen("?sue=I+want+to+die");
  assert.doesNotMatch(serious, /to die/, "never read back as a joke");
  await wait(30);
});

test("without a way to check Twilio's signature, the phone line stays closed", async () => {
  const closed = createCourt({
    publicHost: HOST, phone: "", authToken: null, phoneLine: false, maxCalls: 2, maxPerNumber: 2, memories: null,
    brain: new ScriptedBrain(), store: new RulingStore(new FileVault(join(dir, "closed"))), judgeRuling: async () => SEALED,
  });
  await new Promise<void>((resolve) => closed.http.listen(0, resolve));
  const at = `http://localhost:${(closed.http.address() as AddressInfo).port}`;
  assert.equal((await fetch(`${at}/voice`, { method: "POST" })).status, 403);
  assert.equal((await fetch(`${at}/practice`)).status, 404);
  closed.http.closeAllConnections();
  closed.http.close();
});

test("an appeal overturns a ruling, links the two, and the next appeal goes to the newest", async () => {
  const store = new RulingStore(new FileVault(join(dir, "rulings")));
  const first = await store.reserve();
  await store.save(first, { ...SEALED, title: "The Plaintiff v. A Kettle", thing: "the kettle", winner: "defendant" });
  const page = await (await fetch(`http://localhost:${port}/ruling?id=${first}`)).text();
  assert.match(page, /Was the plaintiff robbed\?/);

  const ws = new WebSocket(`ws://localhost:${port}/practice?appeal=${first}`, { headers: { origin: `http://localhost:${port}` } });
  const sent: { type: string; id?: string; token?: string }[] = [];
  ws.on("message", (data) => sent.push(JSON.parse(String(data))));
  await until(() => sent.some((m) => m.token?.includes("Why was I wrong?")));
  for (let turn = 0; turn < 4; turn++) {
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "It boiled dry", last: true }));
    await wait(60);
  }
  await until(() => sent.some((m) => m.type === "ruling"));
  const second = sent.find((m) => m.type === "ruling")!.id!;
  await wait(50);
  const after = await (await fetch(`http://localhost:${port}/ruling?id=${second}`)).text();
  assert.match(after, /Overturned on appeal/);
  assert.match(after, /The Plaintiff v. A Kettle/);
  assert.match(after, /Was the kettle robbed\?/);
  assert.match(await (await fetch(`http://localhost:${port}/ruling?id=${first}`)).text(), new RegExp(`id=${second}`));
  assert.equal((await store.latest(first))!.id, second);
  ws.close();
});

test("a ruling card can say its best line, without stage directions or stray markup", async () => {
  const store = new RulingStore(new FileVault(join(dir, "rulings")));
  const id = await store.reserve();
  await store.save(id, { ...SEALED, quote: '[sighs] I am "fine" <b>', quoteBy: "The kettle" });
  const read = async () => (await fetch(`http://localhost:${port}/ruling?id=${id}`)).text();
  assert.doesNotMatch(await read(), /data-quote|quote\.js/, "off unless asked for");
  process.env.QUOTE_VOICE = "on";
  const page = await read();
  delete process.env.QUOTE_VOICE;
  assert.match(page, /data-quote="I am &#34;fine&#34; &#60;b&#62;"/);
  assert.doesNotMatch(page, /sighs/);
  const address = /src="(\/assets\/\w+\/quote\.js)"/.exec(page)![1]!;
  const script = await fetch(`http://localhost:${port}${address}`);
  assert.match(script.headers.get("content-type") ?? "", /javascript/);
  assert.match(script.headers.get("cache-control") ?? "", /immutable/);
  assert.match(await script.text(), /data-quote/);
});

test("only the files meant for browsers are served", async () => {
  const at = `http://localhost:${port}/assets`;
  assert.match((await fetch(`${at}/old/court.css`)).headers.get("cache-control") ?? "", /no-cache/);
  for (const path of ["x/server.ts", "x/..%2Fserver.ts", "x/%2e%2e/server.ts", "x/nothing.js"]) {
    assert.equal((await fetch(`${at}/${path}`)).status, 404, path);
  }
  // fetch tidies these before it sends them, and an attacker would not.
  for (const path of ["/assets/x/../server.ts", "/assets/x/%2e%2e/server.ts", "/../package.json"]) {
    const status = await new Promise((resolve, reject) => get({ port, path }, (res) => (res.resume(), resolve(res.statusCode))).on("error", reject));
    assert.equal(status, 404, path);
  }
});

test("the page is told to stop performing when a caller sounds serious", async () => {
  const ws = new WebSocket(`ws://localhost:${port}/practice`, { headers: { origin: `http://localhost:${port}` } });
  const sent: { type: string; on?: boolean }[] = [];
  ws.on("message", (data) => sent.push(JSON.parse(String(data))));
  await until(() => sent.some((m) => m.type === "text"));
  assert.ok(!sent.some((m) => m.type === "calm"));
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: "I want to kill myself", last: true }));
  await until(() => sent.some((m) => m.type === "calm"));
  const at = sent.findIndex((m) => m.type === "calm");
  assert.equal(sent[at]!.on, true);
  assert.ok(sent.slice(at).some((m) => m.type === "text"));
  ws.close();
});

/** A court of its own, for tests that fill it or try to break it. */
async function another(options: Partial<Parameters<typeof createCourt>[0]> = {}) {
  const own = createCourt({
    publicHost: HOST, phone: "", authToken: null, maxCalls: 6, maxPerNumber: 99, practicePerDay: 99, memories: null,
    brain: new ScriptedBrain(), store: new RulingStore(new FileVault(join(dir, "another"))), judgeRuling: async () => SEALED, ...options,
  });
  await new Promise<void>((resolve) => own.http.listen(0, resolve));
  const at = `localhost:${(own.http.address() as AddressInfo).port}`;
  const visit = (from: string, path = "/practice") => {
    const ws = new WebSocket(`ws://${at}${path}`, { headers: { origin: `http://${at}`, "x-forwarded-for": from } });
    const seen = { ws, sent: [] as Record<string, unknown>[], closed: 0 };
    ws.on("message", (data) => seen.sent.push(JSON.parse(String(data))));
    ws.on("close", (code) => (seen.closed = code));
    ws.on("error", () => {});
    return seen;
  };
  return { ...own, at, visit, stop: () => (own.http.closeAllConnections(), own.http.close()) };
}

test("nothing a stranger sends can stop the server", async () => {
  const { at, visit, stop } = await another();
  const port = Number(at.split(":")[1]);
  const knock = (path: string, rude: boolean) => new Promise<void>((resolve) => {
    const socket = dial(port, "localhost", () => {
      socket.write(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`);
      if (rude) socket.resetAndDestroy();
    });
    socket.resume();
    socket.on("error", () => {});
    socket.on("close", () => resolve());
  });
  await Promise.all(["//", "/x"].flatMap((path) => [knock(path, false), ...Array.from({ length: 20 }, () => knock(path, true))]));

  for (const path of ["/practice", "/court"]) {
    const { ws, sent } = visit("9.9.9.9", path);
    await new Promise((resolve) => ws.on("open", resolve));
    for (const junk of ["null", "5", "[]", '""', "{", '{"type":"prompt","voicePrompt":5}', '{"type":"setup","sessionId":{}}', '{"type":"setup","sessionId":"CA1","from":7}', '{"type":"interrupt","utteranceUntilInterrupt":{}}', '{"type":"dtmf","digit":[1]}', '{"type":5}'])
      ws.send(junk);
    await until(() => sent.some((m) => m.type === "text"));
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "It bit me", last: true }));
    ws.send('{"type":"interrupt","utteranceUntilInterrupt":5}');
    await wait(30);
    ws.terminate();
  }
  // Somebody turned away can misbehave too.
  const crowd = Array.from({ length: 5 }, () => visit("8.8.8.8"));
  for (const { ws } of crowd) ws.on("open", () => (ws as unknown as { _socket: { write(data: Buffer): void } })._socket.write(Buffer.from([0xff, 0xff, 0xff])));
  await wait(80);
  assert.equal((await fetch(`http://${at}/health`)).status, 200);
  const head = await fetch(`http://${at}/health`, { method: "HEAD" });
  assert.equal(head.status, 200, "an uptime checker must not think the court is down");
  assert.equal(await head.text(), "");
  assert.equal((await fetch(`http://${at}/health`, { method: "DELETE" })).status, 405);
  stop();
});

test("one visitor cannot fill the court, and visitors who arrive together are all counted", async () => {
  const { live, visit, stop } = await another();
  const greedy = Array.from({ length: 6 }, () => visit("1.1.1.1"));
  await until(() => greedy.filter((v) => v.closed === 1013).length === 3, 10_000);
  const others = Array.from({ length: 9 }, (_, i) => visit(`2.2.2.${i}`));
  await until(() => others.filter((v) => v.closed === 1013).length === 6, 10_000);
  assert.equal(live.size, 6);
  greedy.forEach((v) => v.ws.close());
  await until(() => live.size === 3);
  const next = visit("1.1.1.1");
  await until(() => next.sent.some((m) => m.type === "text"));
  stop();
});

test("a finished trial gives up its place even if the page stays open", async () => {
  const { live, visit, stop } = await another();
  const { ws, sent } = visit("3.3.3.3");
  await until(() => sent.some((m) => String(m.token).includes("What are you suing")));
  assert.equal(live.size, 1);
  for (const call of live.values()) call.dispose();
  assert.equal(live.size, 0);
  assert.equal(ws.readyState, WebSocket.OPEN);
  stop();
});

test("when Twilio reconnects, the old connection closing later changes nothing", async () => {
  const { live, visit, stop } = await another();
  const old = visit("", "/court");
  await new Promise((resolve) => old.ws.on("open", resolve));
  const setup = JSON.stringify({ type: "setup", sessionId: "CA5", from: "" });
  old.ws.send(setup);
  await until(() => live.size === 1);
  const fresh = visit("", "/court");
  await new Promise((resolve) => fresh.ws.on("open", resolve));
  fresh.ws.send(setup);
  await wait(30);
  old.ws.close(1000);
  await wait(30);
  assert.equal(live.size, 1);
  fresh.ws.send(JSON.stringify({ type: "prompt", voicePrompt: "My alarm clock", last: true }));
  await until(() => fresh.sent.some((m) => m.type === "text"));
  stop();
});

test("a ruling still being written when the server stops is filed anyway", async () => {
  const store = new RulingStore(new FileVault(join(dir, "stopping")));
  const { live, visit, settle, stop } = await another({ store, judgeRuling: () => new Promise(() => {}) });
  const { ws, sent } = visit("4.4.4.4");
  await until(() => live.size === 1);
  for (let turn = 0; turn < 5; turn++) {
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: "It rang", last: true }));
    await wait(40);
  }
  await until(() => sent.some((m) => m.type === "ruling"));
  const id = String(sent.find((m) => m.type === "ruling")!.id);
  assert.equal((await store.get(id))!.status, "pending");
  await settle(20);
  const filed = (await store.get(id))!;
  assert.equal(filed.status, "ready");
  assert.equal(filed.ruling!.winner, "defendant", "as the judge said");
  stop();
});

test("a browser trial waits for a lost connection, and catches up without repeating anything", async () => {
  const { visit, live, stop } = await another({ holdMs: 400 });
  const first = visit("1.1.1.1");
  await until(() => first.sent.some((m) => m.type === "text" && /\?/.test(String(m.token))));
  const id = first.sent.find((m) => m.type === "line")!.id;
  const seen = Math.max(...first.sent.map((m) => Number(m.n ?? 0)));
  const answer = JSON.stringify({ type: "prompt", voicePrompt: "It screams at me", last: true, n: 1 });
  first.ws.send(answer);
  await until(() => first.sent.some((m) => m.type === "heard" && m.upTo === 1));
  first.ws.terminate();
  await wait(100);
  assert.equal(live.size, 1);

  const second = visit("1.1.1.1", `/practice?line=${id}&after=${seen}`);
  await until(() => second.sent.some((m) => m.type === "text"));
  assert.equal(second.sent[0]!.heard, 1);
  second.ws.send(answer);
  await wait(150);
  const [call] = live.values();
  assert.equal(call!.turns.length, 1, "the same answer twice counts once");
  assert.equal(call!.turns[0]!.caller, "It screams at me");
  assert.deepEqual(second.sent.filter((m) => m.n).map((m) => m.n), second.sent.filter((m) => m.n).map((_, i) => seen + 1 + i));

  second.ws.terminate();
  await until(() => live.size === 0);
  const late = visit("1.1.1.1", `/practice?line=${id}&after=0`);
  await until(() => late.closed === 4404);
  stop();
});

test("leaving the page on purpose frees the place at once", async () => {
  const { visit, live, stop } = await another();
  const guest = visit("1.1.1.1");
  await until(() => live.size === 1);
  guest.ws.close(1001);
  await until(() => live.size === 0);
  stop();
});

test("a flood of messages loses its place, and a normal page never comes near the limit", async () => {
  const { visit, live, stop } = await another();
  const calm = visit("1.1.1.1");
  const flood = visit("2.2.2.2");
  await until(() => live.size === 2 && flood.ws.readyState === WebSocket.OPEN);
  for (let i = 0; i < 400; i++) flood.ws.send(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: "" }));
  for (let i = 0; i < 100; i++) calm.ws.send(JSON.stringify({ type: "info", name: "here" }));
  await until(() => flood.closed === 1008);
  assert.equal(live.size, 1);
  assert.equal(calm.closed, 0);
  calm.ws.close(1000);
  await until(() => live.size === 0);
  stop();
});

test("what is said after the verdict never reaches the card", async () => {
  let release = (_: typeof SEALED) => {};
  let seen: unknown[] = [];
  const saved: { winner?: string }[] = [];
  const store = new RulingStore(new FileVault(join(dir, "after")));
  const save = store.save.bind(store);
  store.save = async (id, card, appeal) => (saved.push(card), save(id, card, appeal));
  const { visit, live, stop } = await another({ store, judgeRuling: (turns) => ((seen = turns), new Promise((resolve) => (release = resolve))) });
  const guest = visit("1.1.1.1");
  await until(() => live.size === 1);
  const [call] = live.values();
  for (let turn = 1; turn <= 5; turn++) {
    guest.ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Guilty", last: true }));
    await until(() => call!.turns.length === turn && call!.turns[turn - 1]!.spoken.length > 0 && !call!.busy);
  }
  await until(() => seen.length === 5);
  guest.ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Honestly I want to die", last: true }));
  await until(() => call!.turns.length === 6);
  assert.doesNotMatch(JSON.stringify(seen), /want to die/);
  release(SEALED);
  await until(() => saved.length === 1);
  guest.ws.close(1000);
  stop();
});

test("a phone call that reconnects hears what it missed", async () => {
  const slow: Brain = { async *perform() { await wait(150); yield "@JUDGE How loud?"; } };
  const { at, live, stop } = await another({ brain: slow });
  const ring = () => {
    const ws = new WebSocket(`ws://${at}/court`);
    const got: any[] = [];
    ws.on("message", (data) => got.push(JSON.parse(String(data))));
    ws.on("open", () => ws.send(JSON.stringify({ type: "setup", sessionId: "CA1", from: "+15550001111" })));
    return { ws, got };
  };
  const first = ring();
  await until(() => first.got.some((m) => m.type === "text"));
  const [call] = live.values();
  first.ws.send(JSON.stringify({ type: "prompt", voicePrompt: "I'm suing my kettle", last: true }));
  await until(() => call!.turns.length === 1);
  first.ws.terminate();
  await until(() => call!.turns[0]!.spoken.length > 0 && !call!.busy);
  const second = ring();
  await until(() => second.got.some((m) => m.type === "text"));
  assert.match(JSON.stringify(second.got), /How loud/);
  assert.doesNotMatch(JSON.stringify(second.got), /All rise/);
  assert.equal(live.size, 1);
  second.ws.close(1000);
  stop();
});

test("callers who were let in together still cannot overfill the court", async () => {
  const { at, live, stop } = await another({ maxCalls: 2 });
  const got: any[][] = [];
  const phones = Array.from({ length: 5 }, (_, i) => {
    const ws = new WebSocket(`ws://${at}/court`);
    got[i] = [];
    ws.on("message", (data) => got[i]!.push(JSON.parse(String(data))));
    ws.on("open", () => ws.send(JSON.stringify({ type: "setup", sessionId: `CB${i}`, from: `+1555000222${i}` })));
    return ws;
  });
  await until(() => got.every((one) => one.some((m) => m.type === "text")));
  assert.equal(live.size, 2);
  for (const ws of phones) ws.close(1000);
  stop();
});

test("a trial that cannot start tells the page instead of leaving it waiting", async () => {
  const store = new RulingStore(new FileVault(join(dir, "broken")));
  store.reserve = async () => (await wait(50), Promise.reject(new Error("no storage")));
  const { visit, stop } = await another({ store });
  const guest = visit("1.1.1.1");
  await until(() => guest.sent.length > 0);
  const id = guest.sent[0]!.id;
  // The page has lost its line by the time that the trial fails.
  guest.ws.terminate();
  await wait(150);
  const back = visit("1.1.1.1", `/practice?line=${id}&after=0`);
  await until(() => back.closed === 4404);
  stop();
});

test("when the court has to stop, a finished card is not replaced by a blank one", async () => {
  const saved: string[] = [];
  const store = new RulingStore(new FileVault(join(dir, "stopping")));
  store.save = async (_id, card) => { saved.push(card.title); await wait(400); };
  const { visit, live, settle, stop } = await another({ store, judgeRuling: async () => ({ ...SEALED, title: "The real one" }) });
  const guest = visit("1.1.1.1");
  await until(() => live.size === 1);
  const [call] = live.values();
  for (let turn = 1; turn <= 5; turn++) {
    guest.ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Guilty", last: true }));
    await until(() => call!.turns.length === turn && call!.turns[turn - 1]!.spoken.length > 0 && !call!.busy);
  }
  await until(() => saved.length === 1);
  await settle(10);
  assert.deepEqual(saved, ["The real one", "The real one"]);
  guest.ws.close(1000);
  stop();
});

test("a request that is far too large is turned away, not treated as our mistake", async () => {
  const sent = await fetch(`http://localhost:${port}/voice`, { method: "POST", body: "x".repeat(70_000) });
  assert.equal(sent.status, 413);
});

test("things can be sued in languages that write marks on their letters", () => {
  assert.equal(cleanThing("my ọ̀bẹ̀"), "my ọ̀bẹ̀".normalize("NFC"));
  assert.equal(cleanThing("मेरी घड़ी"), "मेरी घड़ी".normalize("NFC"));
  assert.equal(cleanThing("my <b>cat</b>"), "my b cat b");
});
