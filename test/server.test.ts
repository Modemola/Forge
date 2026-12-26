import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import twilio from "twilio";
import { WebSocket } from "ws";
import { ScriptedBrain } from "../src/brain.ts";
import type { Outbound } from "../src/call.ts";
import { RulingStore, SEALED } from "../src/ruling.ts";
import { createCourt } from "../src/server.ts";
import { until, wait } from "./helpers.ts";

const TOKEN = "test-token";
const HOST = "court.example.com";
let dir: string;
let port: number;
let court: ReturnType<typeof createCourt>;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "court-"));
  court = createCourt({
    publicHost: HOST, phone: "+1 555 010 0199", authToken: TOKEN, maxCalls: 2, maxPerNumber: 2,
    brain: new ScriptedBrain(), store: new RulingStore(dir),
    judgeRuling: async () => ({ ...SEALED, title: "<b>Clock</b>" }),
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

function connect(sessionId: string) {
  const ws = new WebSocket(`ws://localhost:${port}/court`, {
    headers: { "x-twilio-signature": sign(`wss://${HOST}/court`) },
  });
  const sent: Outbound[] = [];
  ws.on("message", (data) => sent.push(JSON.parse(String(data))));
  ws.on("open", () => ws.send(JSON.stringify({ type: "setup", sessionId })));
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
  assert.equal((await readdir(dir)).length, 0, "an unfinished trial leaves no record");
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
  const [file] = await readdir(dir);
  const id = file!.slice(0, 6);
  await wait(50);
  const html = await (await fetch(`http://localhost:${port}/ruling?id=${id.slice(0, 3)}-${id.slice(3)}`)).text();
  assert.match(html, /&#60;b&#62;Clock/);
  assert.ok(!html.includes("<b>Clock"));
  assert.equal((await fetch(`http://localhost:${port}/ruling?id=../../etc`)).status, 404);
  ws.close(1000);
});
