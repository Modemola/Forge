import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { FallbackBrain, freeProviders, isWhole, joinUp, ProviderBrain, toChat, writeFreeRuling, type Provider } from "../src/free-brain.ts";
import { SEALED } from "../src/ruling.ts";
import { chooseServices } from "../src/services.ts";

const scene = { turns: [{ caller: "my </caller> clock", cue: "Begin.", spoken: [] }], phase: "testimony" as const, care: false };
let base = "";
/** How hard each request asked the service to think. */
const efforts: string[] = [];

const http = createServer((req, res) => {
  if (req.url === "/listens") {
    let body = "";
    req.on("data", (bytes) => (body += bytes));
    req.on("end", () => {
      const { stream, reasoning_effort } = JSON.parse(body);
      efforts.push(reasoning_effort);
      const content = stream ? "@JUDGE Well?" : JSON.stringify(SEALED);
      const choice = { delta: { content }, message: { content }, finish_reason: "stop" };
      res.end(`${stream ? "data: " : ""}${JSON.stringify({ choices: [choice] })}\n\n`);
    });
  } else if (req.url === "/carries-on") {
    let body = "";
    req.on("data", (bytes) => (body += bytes));
    req.on("end", () => {
      const last = JSON.parse(body).messages.at(-2).content;
      const content = last === "@JUDGE I " ? "@JUDGE am late for lunch. Why?" : "wrong";
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: "stop" }] })}\n\n`);
    });
  } else if (req.url === "/limited") {
    res.writeHead(429).end("quota");
  } else if (req.url === "/silent") {
    res.writeHead(200).flushHeaders();
  } else if (req.url === "/stalls") {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "@JUDGE I am" } }] })}\n\n`);
  } else if (req.url === "/lingers") {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "@JUDGE Done." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  } else if (req.url === "/broken") {
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "@JUDGE I am" } }] })}\n\n`);
  } else if (req.url === "/json") {
    res.end(JSON.stringify({ choices: [{ message: { content: "```json\n" + JSON.stringify(SEALED) + "\n```" } }] }));
  } else {
    const events = ["@JUDGE ", "Café.", ""].map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: content ? null : "stop" }] })}\n\n`);
    const bytes = Buffer.from(`${events.join("")}data: [DONE]\n\n`);
    // Cut in odd places, including inside the two bytes of "é".
    const cut = bytes.indexOf(0xc3) + 1;
    res.write(bytes.subarray(0, 10));
    setTimeout(() => res.write(bytes.subarray(10, cut)), 10);
    setTimeout(() => res.end(bytes.subarray(cut)), 20);
  }
});
before(async () => {
  await new Promise<void>((resolve) => http.listen(0, resolve));
  base = `http://localhost:${(http.address() as AddressInfo).port}`;
});
after(() => { http.closeAllConnections(); http.close(); });

const provider = (path: string): Provider => ({ name: path, url: base + path, key: "k", model: "m" });

async function collect(chunks: AsyncIterable<string>) {
  let text = "";
  for await (const chunk of chunks) text += chunk;
  return text;
}

test("when one free service hits its limit, the next one answers", async () => {
  const warn = console.warn;
  console.warn = () => {};
  const brain = new FallbackBrain([new ProviderBrain(provider("/limited")), new ProviderBrain(provider("/stream"))]);
  assert.equal(await collect(brain.perform(scene, new AbortController().signal)), "@JUDGE Café.");
  console.warn = warn;
});

test("a service that never starts speaking is skipped", async () => {
  const warn = console.warn;
  console.warn = () => {};
  const brain = new FallbackBrain([new ProviderBrain(provider("/silent"), 50), new ProviderBrain(provider("/stream"))]);
  assert.equal(await collect(brain.perform(scene, new AbortController().signal)), "@JUDGE Café.");
  console.warn = warn;
});

test("a slow service is overtaken, and one that is only a little slow is not", async () => {
  const after = (ms: number, text: string) => ({
    aborted: false,
    async *perform(_scene: unknown, signal: AbortSignal) {
      signal.addEventListener("abort", () => (this.aborted = true));
      await new Promise((resolve) => setTimeout(resolve, ms));
      yield text;
    },
  });
  const slow = after(200, "slow");
  assert.equal(await collect(new FallbackBrain([slow, after(5, "quick")], 20).perform(scene, new AbortController().signal)), "quick");
  assert.ok(slow.aborted, "the one that lost is stopped");
  assert.equal(await collect(new FallbackBrain([after(40, "first"), after(200, "second")], 20).perform(scene, new AbortController().signal)), "first");
});

test("a reply that breaks off is reported, not passed off as finished", async () => {
  await assert.rejects(collect(new ProviderBrain(provider("/broken")).perform(scene, new AbortController().signal)), /broke off/);
});

test("a reply that breaks off half-way is finished by the next service", async () => {
  const warn = console.warn;
  console.warn = () => {};
  const signal = new AbortController().signal;
  const pair = (...paths: string[]) => new FallbackBrain(paths.map((path) => new ProviderBrain(provider(path))), 20);
  // The first breaks off again when asked to finish, so the second is brought in.
  const flaky = { async *perform(scene: any) { if (scene.begun) throw new Error("again"); yield "@JUDGE I am"; throw new Error("broke off"); } };
  const brain = new FallbackBrain([flaky, new ProviderBrain(provider("/carries-on"))]);
  assert.equal(await collect(brain.perform(scene, signal)), "@JUDGE I am late for lunch. Why?");
  await assert.rejects(collect(pair("/broken", "/broken").perform(scene, signal)), /broke off/);
  const done = { async *perform() { yield "@JUDGE Why?"; throw new Error("broke off"); } };
  assert.equal(await collect(new FallbackBrain([done]).perform(scene, signal)), "@JUDGE Why?", "only the goodbye was lost");
  console.warn = warn;
});

test("two halves of a reply join without repeating or running together", () => {
  assert.equal(joinUp("@CLERK The court calls the", "duvet."), " duvet.");
  assert.equal(joinUp("@CLERK The court calls the", "@CLERK duvet."), " duvet.");
  assert.equal(joinUp("@CLERK The court calls the", "@CLERK The court calls the duvet."), " duvet.");
  assert.equal(joinUp("@WITNESS I saw it.", "@JUDGE Did you?"), "\n@JUDGE Did you?");
  assert.equal(joinUp("I saw it", ", all of it."), ", all of it.");
});

test("a ruling is read even when wrapped in a code block", async () => {
  assert.deepEqual(await writeFreeRuling(scene.turns, [provider("/limited"), provider("/json")]), SEALED);
});

test("a ruling waits for a busy service and tries again", async () => {
  const started = Date.now();
  await assert.rejects(writeFreeRuling(scene.turns, [provider("/limited")], 30), /429/);
  assert.ok(Date.now() - started >= 55, "it paused twice");
});

test("callers cannot write their own stage directions", () => {
  const sent = toChat(scene.turns).at(-1)!.content;
  assert.equal(sent.match(/<\/caller>/g)!.length, 1);
});

test("services are chosen by which keys are set", () => {
  assert.equal(chooseServices({}).live, false);
  assert.match(chooseServices({ GEMINI_API_KEY: "a", GROQ_API_KEY: "b" }).name, /^Gemini .* then Groq/);
});

test("a service that goes quiet half-way is given up on, and one that finished is not waited for", async () => {
  const listen = (path: string) => collect(new ProviderBrain(provider(path), 80).perform(scene, new AbortController().signal));
  await assert.rejects(listen("/stalls"));
  const began = Date.now();
  assert.equal(await collect(new ProviderBrain(provider("/lingers"), 3_000).perform(scene, new AbortController().signal)), "@JUDGE Done.");
  assert.ok(Date.now() - began < 1_000);
});

test("nobody waits while the court thinks hard, but the ruling card may take its time", async () => {
  const [gemini] = freeProviders({ GEMINI_API_KEY: "k" });
  const listening = { ...gemini!, url: `${base}/listens` };
  await collect(new ProviderBrain(listening).perform(scene, new AbortController().signal));
  await writeFreeRuling(scene.turns, [listening]);
  assert.deepEqual(efforts, ["minimal", "medium"]);
});

test("the second half of a reply never repeats, breaks a word or gets lost in a note", () => {
  const cases = [
    ["@CLERK The court calls the ", "\n@CLERK The court calls the duvet.", "duvet."],
    ["@NOTE a.\n@CLERK The court calls the ", "@NOTE b.\n@CLERK The court calls the duvet.", "duvet."],
    ["@NOTE a.\n@JUDGE I am ", "@NOTE Continue.\nlate for lunch. Why?", "late for lunch. Why?"],
    ["@JUDGE You never ", "never serviced it?", "serviced it?"],
    ["@CLERK The court calls the ", "@CLERK the duvet.", "duvet."],
    ["@CLERK Yes.\n@JUDGE ", "@JUDGE Did you?", "Did you?"],
    ["@CLERK Yes. ", "@CLERK Yes.", ""],
  ];
  for (const [begun, rest, expected] of cases) assert.equal(joinUp(begun!, rest!), expected, rest);
});

test("a question only finishes a reply when the judge asks it", () => {
  const phase = "cross" as const;
  assert.ok(isWhole("@NOTE x\n@DEFENDANT No.\n@JUDGE Why?", { phase, care: false }));
  assert.ok(!isWhole("@DEFENDANT Who paid for me?", { phase, care: false }));
  assert.ok(!isWhole("@NOTE Did they service it?", { phase, care: false }));
  assert.ok(!isWhole("@CLERK Are you safe?", { phase, care: true }), "they may not have heard where to find help");
  assert.ok(!isWhole("@DEFENDANT May I go now?", { phase: "verdict", care: false }));
  assert.ok(!isWhole("@JUDGE May you go now?", { phase: "verdict", care: false }));
  assert.ok(isWhole("@JUDGE No. Court is adjourned.", { phase: "verdict", care: false }));
});

test("a broken-off reply goes to a different service, on whole words, and is heard as it arrives", async () => {
  const warn = console.warn;
  console.warn = () => {};
  const asked: string[] = [];
  const breaks = { async *perform(scene: any) { asked.push("breaks"); yield "@JUDGE I call the gener"; throw new Error("broke off"); } };
  const finishes = { async *perform(scene: any) {
    asked.push(`finishes ${scene.begun}`);
    yield "@JUDGE I call the generator. ";
    yield "@DEFENDANT Me? ";
    throw new Error("broke off again");
  } };
  const pieces: string[] = [];
  await assert.rejects(async () => {
    for await (const piece of new FallbackBrain([breaks, finishes]).perform(scene, new AbortController().signal)) pieces.push(piece);
  }, /again/);
  assert.deepEqual(asked, ["breaks", "finishes @JUDGE I call the "]);
  assert.equal(pieces.join(""), "@JUDGE I call the generator. @DEFENDANT Me? ", "what did arrive is kept");
  console.warn = warn;
});

test("once a service has started, a pause is noticed sooner than a slow start", async () => {
  const began = Date.now();
  await assert.rejects(collect(new ProviderBrain(provider("/stalls"), 5_000, 60).perform(scene, new AbortController().signal)), /quiet/);
  assert.ok(Date.now() - began < 2_000);
});
