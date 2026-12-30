import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { ScriptedBrain } from "../src/brain.ts";
import { RulingStore, SEALED } from "../src/ruling.ts";
import { createCourt } from "../src/server.ts";
import { FileVault } from "../src/vault.ts";
import { until, wait } from "./helpers.ts";

// These drive the real page in a real browser. Playwright is not a dependency
// of the court, so without it they are skipped.
let chromium: any;
try {
  chromium = createRequire("/")("playwright").chromium;
} catch {}
const options = { skip: chromium ? false : "Playwright is not installed" };

let browser: any;
let court: ReturnType<typeof createCourt>;
let dir: string;
let site: string;
before(async () => {
  if (!chromium) return;
  dir = await mkdtemp(join(tmpdir(), "browser-"));
  court = createCourt({
    publicHost: "x", phone: "", authToken: null, maxCalls: 20, maxPerNumber: 99, practicePerDay: 99, memories: null,
    brain: new ScriptedBrain(), store: new RulingStore(new FileVault(dir)), judgeRuling: async () => SEALED,
  });
  await new Promise<void>((resolve) => court.http.listen(0, resolve));
  site = `http://localhost:${(court.http.address() as AddressInfo).port}`;
  browser = await chromium.launch();
});
after(async () => {
  if (!chromium) return;
  await browser.close();
  court.http.closeAllConnections();
  court.http.close();
  await rm(dir, { recursive: true });
});

/** A voice that takes a known time to say each letter, and a microphone that is never answered. */
const VOICE = `(() => {
  window.voices = []; let queue = [], now = null, timer;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  const next = () => { now = queue.shift(); if (!now) return; if (now.text.trim()) voices.push(now.voice?.name + ": " + now.text); const u = now; let at = 0; timer = setInterval(() => { at += 5; if (at < u.text.length) return u.onboundary?.({ charIndex: at }); clearInterval(timer); now = null; u.onend?.({}); next(); }, 60); };
  Object.defineProperty(window, "speechSynthesis", { value: {
    speak(u) { queue.push(u); if (!now) next(); }, cancel() { clearInterval(timer); queue = []; now = null; },
    getVoices: () => ["Albert", "Bells", "Daniel", "Samantha"].map((name) => ({ name, lang: "en-US" })) } });
  window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.ears = this; } stop() { this.onend?.(); } abort() {} };
})()`;

type Server = { send: (...messages: object[]) => void; got: any[]; close: (code?: number) => void };

/** Opens the courtroom with this test playing the part of the server. */
async function enter(query = "?sue=my+kettle", slowMs = 0, extra = "") {
  const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
  await page.addInitScript(VOICE);
  if (extra) await page.addInitScript(extra);
  let server!: Server;
  await page.routeWebSocket(/\/practice/, async (ws: any) => {
    const got: any[] = [];
    server = { got, send: (...messages) => messages.forEach((m) => ws.send(JSON.stringify(m))), close: (code = 1012) => ws.close({ code }) };
    ws.onMessage((text: string) => got.push(JSON.parse(text)));
    if (slowMs) await wait(slowMs);
  });
  await page.goto(`${site}/practice${query}`);
  await page.click("#start");
  await until(() => Boolean(server));
  const read = (id: string): Promise<string> => page.textContent(`#${id}`);
  const shows = async (id: string, words: RegExp) => {
    const end = Date.now() + 4000;
    while (!words.test(await read(id))) {
      if (Date.now() > end) assert.fail(`#${id} says "${await read(id)}", not ${words}`);
      await wait(15);
    }
  };
  return { page, server, read, shows };
}
const speaker = (role: string) => ({ type: "speaker", role });
const words = (token: string, interruptible = true) => ({ type: "text", token, last: true, interruptible });

test("the verdict cannot be talked over, even while it waits its turn", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("CLERK"), words("I am still looking for my pen, Your Honor, one moment please."));
  await shows("words", /pen/);
  server.send(speaker("JUDGE"), words("I find for the plaintiff.", false));
  await shows("talk", /The judge is ruling/);
  assert.match(await page.textContent("#words"), /pen/, "locked before it is said");
  assert.equal(await page.isDisabled("#talk"), true);
  await page.fill("#text", "wait");
  await page.press("#text", "Enter");
  await shows("words", /I find for the plaintiff/);
  assert.ok(!server.got.some((m) => m.type === "interrupt"));
  await page.waitForSelector(".verdict:visible");
  await page.close();
});

test("words already on their way when somebody objects are dropped, but never the verdict", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("JUDGE"), words("Let us go through the whole of this sorry business from the start."));
  await shows("words", /sorry business/);
  await page.click("#talk");
  await until(() => server.got.some((m) => m.type === "interrupt"));
  server.send({ type: "text", token: "And another ha", last: false, interruptible: true }, { type: "interrupted", honoured: true });
  server.send(speaker("CLERK"), words("Order in the court."));
  await shows("words", /^Order in the court/);
  assert.doesNotMatch(await page.textContent("#log"), /another/);

  await shows("talk", /Listening|Object/);
  server.send(speaker("JUDGE"), words("Now where were we before all of that noise, plaintiff?"));
  await shows("words", /noise/);
  await page.click("#talk");
  server.send(speaker("JUDGE"), words("I find for the kettle.", false), { type: "interrupted", honoured: false });
  await shows("words", /I find for the kettle/);
  await page.close();
});

test("the stamp only comes down for the real verdict", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("JUDGE"), words("Before I find for the plaintiff, I have one question."), words("Why?"));
  await shows("words", /Why/);
  await shows("talk", /Listening/);
  assert.equal(await page.isVisible(".verdict"), false);
  server.send(speaker("JUDGE"), words("I find for the kettle.", false), { type: "ruling", id: "123456" }, { type: "end" });
  await shows("outcome", /You lost/);
  assert.equal(await page.evaluate("document.activeElement.id"), "outcome");
  await page.close();
});

test("the court is told when somebody is part-way through an answer", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("JUDGE"), words("Well?"));
  await shows("talk", /Listening/);
  await page.type("#text", "it scre", { delay: 10 });
  await until(() => server.got.some((m) => m.type === "prompt" && m.last === false));
  assert.equal(server.got.filter((m) => m.last === false).length, 1, "not with every letter");
  assert.ok(!server.got.some((m) => m.last === true));
  await page.close();
});

test("a dropped line stops the talking and says so", options, async () => {
  const { page, server, read, shows } = await enter();
  server.send(speaker("JUDGE"), words("This is quite a long sentence to be saying."), words("And another one."), words("And more."));
  await shows("words", /quite a long/);
  server.close();
  await shows("outcome", /The line dropped/);
  await wait(900);
  assert.match(await read("outcome"), /The line dropped/);
  assert.ok(!(await page.evaluate("voices.join()")).includes("another"));
  await page.close();
});

test("an answer given before the line is open still arrives", options, async () => {
  const { page, server } = await enter("?sue=my+kettle", 600);
  await page.fill("#text", "it screams");
  await page.press("#text", "Enter");
  await until(() => server.got.some((m) => m.voicePrompt === "it screams"), 3000);
  await page.close();
});

test("muting while a sound is still loading does not stop the trial", options, async () => {
  const page = await browser.newPage();
  await page.route(/\/sounds\//, async (route: any) => (await wait(8000), route.abort().catch(() => {})));
  await page.addInitScript(VOICE);
  await page.goto(`${site}/practice?sue=my+cat`);
  await page.click("#start");
  await wait(150);
  await page.click("#mute");
  await page.waitForFunction("/All rise/.test(document.getElementById('words').textContent)", null, { timeout: 3000 });
  await page.close();
});

test("a serious answer in the box on the front page stops the comedy before it starts", options, async () => {
  const page = await browser.newPage();
  await page.addInitScript(VOICE);
  await page.goto(`${site}/practice?sue=${encodeURIComponent("myself, I want to kill myself")}`);
  assert.equal(await page.textContent("h1"), "Court is in session");
  await page.click("#start");
  await page.waitForFunction("/stop the comedy/.test(document.getElementById('words').textContent)", null, { timeout: 4000 });
  assert.equal(await page.evaluate("document.getElementById('stage').classList.contains('calm')"), true);
  assert.equal(await page.isVisible('.actor[data-role="DEFENDANT"].here'), false);
  await page.close();
});

test("joke voices are left out, long speeches scroll, and the transcript keeps the keyboard to itself", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("JUDGE"), words(`${"This is one very long speech indeed. ".repeat(12)}The end.`));
  await shows("words", /The end/);
  assert.ok((await page.evaluate("voices")).every((voice: string) => /^(Daniel|Samantha)/.test(voice)));
  await page.waitForFunction("document.getElementById('caption').scrollTop > 40", null, { timeout: 5000 });
  await page.click("#history");
  await page.evaluate("document.activeElement.blur()");
  await page.keyboard.press("Space");
  assert.ok(!server.got.some((m) => m.type === "interrupt"));
  assert.equal(await page.evaluate("document.getElementById('panel').inert"), true);
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate("document.activeElement.id"), "history");
  await page.close();
});

test("the dock on the front page shows what was typed last", options, async () => {
  const page = await browser.newPage();
  await page.goto(site);
  const kind = (wanted: string) => page.waitForFunction(`document.querySelector(".demo .actor").dataset.kind === "${wanted}"`, null, { timeout: 2000 });
  await page.fill("#sue", "my cat");
  await kind("cat");
  await page.click('.shelf button[data-kind="printer"]');
  await kind("printer");
  await page.fill("#sue", "my cat");
  await kind("cat");
  await page.close();
});

test("Chrome on an iPhone hides its own toolbars' height, so the buttons are kept above them", options, async () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1";
  const page = await browser.newPage({ userAgent: iphone, viewport: { width: 393, height: 759 }, screen: { width: 393, height: 852 } });
  await page.addInitScript(VOICE);
  await page.goto(`${site}/practice?sue=my+kettle`);
  await page.click("#start");
  const bottom = await page.evaluate(() => document.querySelector(".tools")!.getBoundingClientRect().bottom);
  assert.ok(bottom <= 852 - 182, `the last button ends at ${bottom}`);
  await page.close();
});

test("a connection that dies without a word is noticed, and the trial carries on where it was", options, async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 664 } });
  await page.addInitScript(VOICE);
  let dead = false;
  let lines = 0;
  await page.routeWebSocket(/\/practice/, (ws: any) => {
    const mine = ++lines;
    const real = ws.connectToServer();
    ws.onMessage((text: string) => { if (mine > 1 || !dead) real.send(text); });
    real.onMessage((text: string) => { if (mine > 1 || !dead) ws.send(text); });
  });
  await page.goto(`${site}/practice?sue=my+kettle`);
  await page.click("#start");
  await page.waitForFunction("/Listening/.test(document.getElementById('talk').textContent)");
  dead = true;
  await page.fill("#text", "it screams at me");
  await page.press("#text", "Enter");
  await page.waitForFunction("/Thinking/.test(document.getElementById('talk').textContent)");
  await page.waitForFunction("/Object/.test(document.getElementById('talk').textContent)", null, { timeout: 9000 });
  assert.equal(lines, 2);
  assert.equal(await page.textContent("#status").then((s: string) => /signal/.test(s)), false);
  const log = await page.textContent("#log");
  assert.equal(log.match(/All rise/g).length, 1, "nothing is said twice");
  assert.equal(log.match(/it screams at me/g).length, 1);
  await page.close();
});

const waitingSound = { type: "play", source: "/sounds/papers.wav", preemptible: true };

test("while the court is still thinking, a filler line does not open the microphone", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("JUDGE"), words("Well?"));
  await shows("talk", /Listening/);
  await page.fill("#text", "it burned my tea");
  await page.press("#text", "Enter");
  await page.evaluate("window.ears = null");
  server.send(waitingSound, words("One moment."), waitingSound);
  await shows("words", /One moment/);
  await shows("talk", /Thinking/);
  await wait(200);
  assert.equal(await page.evaluate("window.ears"), null);
  server.send(words("Tea?"));
  await shows("words", /Tea/);
  await shows("talk", /Listening/);
  await page.close();
});

test("words already said are sent, not lost, when the court speaks over them", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("JUDGE"), words("Well?"));
  await shows("talk", /Listening/);
  await page.evaluate("ears.onresult({ results: [[{ transcript: 'it screams at night' }]] })");
  server.send(speaker("CLERK"), words("Are you still there?"));
  await until(() => server.got.some((m) => m.last === true && m.voicePrompt === "it screams at night"));
  assert.doesNotMatch(await page.evaluate("voices.join()"), /still there/);
  server.send({ type: "interrupted", honoured: true }, speaker("JUDGE"), words("Every night?"));
  await shows("words", /Every night/);
  await page.close();
});

test("the first words of the verdict lock the court, and a line lost after it changes nothing", options, async () => {
  const { page, server, shows } = await enter();
  server.send(speaker("CLERK"), words("One moment please while I look for my pen."));
  await shows("words", /pen/);
  server.send(speaker("JUDGE"), { type: "text", token: "After all that, I find for the", last: false, interruptible: false });
  await shows("talk", /The judge is ruling/);
  await wait(900);
  await shows("talk", /The judge is ruling/);
  server.send({ type: "text", token: " plaintiff. The kettle must apologise.", last: true, interruptible: false }, { type: "ruling", id: "123456" });
  await shows("words", /I find for the plaintiff/);
  server.close();
  await shows("outcome", /You won/);
  assert.ok((await page.evaluate("voices.join()")).includes("apologise"), "heard to the end");
  await page.close();
});

test("a line that dies after the answer got through is noticed too", options, async () => {
  const page = await browser.newPage();
  await page.addInitScript(VOICE);
  let lines = 0;
  let dead = false;
  await page.routeWebSocket(/\/practice/, (ws: any) => {
    const mine = ++lines;
    const real = ws.connectToServer();
    ws.onMessage((text: string) => {
      if (mine === 1 && dead) return;
      if (/"last":true/.test(text)) answered = true;
      real.send(text);
    });
    real.onMessage((text: string) => {
      if (mine === 1 && dead) return;
      ws.send(text);
      if (mine === 1 && JSON.parse(text).type === "heard" && answered) dead = true;
    });
  });
  let answered = false;
  await page.goto(`${site}/practice?sue=my+kettle`);
  await page.click("#start");
  await page.waitForFunction("/Listening/.test(document.getElementById('talk').textContent)");
  await page.fill("#text", "it screams at me");
  await page.press("#text", "Enter");
  await until(() => dead);
  await page.waitForFunction("/Object/.test(document.getElementById('talk').textContent)", null, { timeout: 13_000 });
  assert.equal(lines, 2);
  await page.close();
});

test("on a phone held sideways, a long speech leaves the buttons on the screen", options, async () => {
  const { page, server, shows } = await enter();
  await page.setViewportSize({ width: 844, height: 340 });
  server.send(speaker("JUDGE"), words("This is a very long speech about a very small kettle. ".repeat(8)));
  await shows("words", /kettle/);
  assert.ok(await page.evaluate("document.getElementById('talk').getBoundingClientRect().bottom") <= 340);
  await page.close();
});

test("an iPhone is only asked for kinds of English that it knows", options, async () => {
  const page = await browser.newPage({ locale: "en-NG", timezoneId: "Africa/Lagos", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/130.0 Safari/604.1" });
  await page.addInitScript(VOICE);
  await page.goto(`${site}/practice?sue=my+kettle`);
  await page.click("#start");
  await page.waitForFunction("window.ears");
  assert.equal(await page.evaluate("ears.lang"), "en-GB");
  await page.evaluate("ears.onerror({ error: 'language-not-supported' }), ears.onend()");
  await page.click("#talk");
  assert.equal(await page.evaluate("ears.lang"), "en-US");
  await page.close();
});

/** The court asks something, and the microphone opens. */
async function asked({ server, page, shows }: Awaited<ReturnType<typeof enter>>, question = "Why?") {
  server.send(speaker("JUDGE"), words(question));
  await shows("talk", /Listening/);
  return (transcript: string) => page.evaluate((said: string) => (window as any).ears.onresult({ results: [[{ transcript: said }]] }), transcript);
}
const answers = (server: Server) => server.got.filter((m) => m.type === "prompt" && m.last).map((m) => m.voicePrompt);

test("what somebody says out loud is sent once, when they stop", options, async () => {
  const trial = await enter();
  const hear = await asked(trial);
  await hear("it bit");
  await hear("it bit me");
  assert.deepEqual(answers(trial.server), []);
  await trial.page.evaluate("window.ears.onend()");
  await trial.shows("words", /It bit me/);
  await until(() => answers(trial.server).length > 0);
  assert.deepEqual(answers(trial.server), ["it bit me"]);
  await trial.page.close();
});

test("a microphone that never says it has stopped does not hold up the trial", options, async () => {
  const trial = await enter("?sue=my+kettle", 0, "webkitSpeechRecognition.prototype.stop = () => {}");
  const hear = await asked(trial);
  await hear("it bit me");
  await trial.page.click("#talk");
  await until(() => answers(trial.server).length > 0, 4_000);
  assert.deepEqual(answers(trial.server), ["it bit me"]);
  await trial.shows("talk", /Thinking/);
  await trial.page.close();
});

test("a microphone from the last question cannot answer the next one", options, async () => {
  const trial = await enter();
  const errors: string[] = [];
  trial.page.on("pageerror", (error: Error) => errors.push(error.message));
  await (await asked(trial))("it bit me hard");
  await trial.page.evaluate("window.old = window.ears");
  await trial.page.fill("#text", "it bit me");
  await trial.page.press("#text", "Enter");
  await trial.page.evaluate("old.onerror({ error: 'not-allowed' })");
  await asked(trial, "When was that?");
  await trial.page.evaluate("old.onresult({ results: [[{ transcript: 'something else' }]] }); old.onend?.()");
  await trial.shows("talk", /Listening/);
  assert.doesNotMatch(await trial.read("words"), /omething else/);
  assert.deepEqual(answers(trial.server), ["it bit me"]);
  assert.deepEqual(errors, []);
  await trial.page.close();
});

test("the stamp says what the ruling card will say", options, async () => {
  await Promise.all(
    ([
      ["I find for the kettle. The plaintiff is guilty of neglect.", /You lost/],
      ["I find for your kettle.", /You lost/],
      ["I find for plaintiff.", /You won!/],
      ["I find the kettle guilty.", /You won!/],
      ["The ruling stands.", /You lost the appeal/],
      ["I overturn my ruling.", /You won the appeal/],
    ] as const).map(async ([said, outcome]) => {
      const { page, server, shows } = await enter();
      server.send(speaker("JUDGE"), words(said, false), { type: "ruling", id: "123456" }, { type: "end" });
      await shows("outcome", outcome);
      await page.close();
    }),
  );
});

test("a full court says so", options, async () => {
  const { page, server, shows } = await enter();
  server.close(1013);
  await shows("outcome", /The court is full/);
  await page.close();
});

test("a line that is slow, but works, is given the time it needs", options, async () => {
  const page = await browser.newPage();
  let lines = 0;
  await page.routeWebSocket(/\/practice/, (ws: any) => {
    const first = ++lines === 1;
    setTimeout(() => ws.send(JSON.stringify({ type: "line", id: "a", heard: 99 })), first ? 0 : 6_000);
    if (first) setTimeout(() => ws.close({ code: 4001 }), 200);
  });
  await page.goto(`${site}/practice`);
  await page.click("#start");
  await until(() => lines === 2, 5_000);
  const end = Date.now() + 18_000;
  while (!/Weak signal/.test(await page.textContent("#status"))) await wait(20);
  while (/Weak signal/.test(await page.textContent("#status"))) {
    if (Date.now() > end) assert.fail("it never came back");
    await wait(100);
  }
  assert.ok(lines <= 4, `${lines} lines`);
  await page.close();
});

test("the name of the case can be read on short screens too", options, async () => {
  for (const [width, height] of [[667, 331], [640, 280], [320, 454], [568, 320], [844, 340], [390, 664]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.goto(`${site}/practice?sue=my+alarm+clock`);
    const seen = await page.evaluate(`(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const h = document.querySelector(".lobby h1");
      return { hidden: h.scrollHeight - h.clientHeight, top: box(".lobby h1").top, gap: box("footer").top - box("#start").bottom };
    })()`);
    assert.ok(seen.hidden <= 6 && seen.top >= 0 && seen.gap >= 0, `${width}x${height} ${JSON.stringify(seen)}`);
    await page.close();
  }
});

test("a ruling can be shared even where the browser refuses to copy", options, async () => {
  const page = await browser.newPage();
  await page.addInitScript(`Object.defineProperty(navigator, "share", { value: undefined }); Object.defineProperty(navigator, "clipboard", { value: undefined })`);
  const store = new RulingStore(new FileVault(dir));
  const id = await store.reserve();
  await store.save(id, { ...SEALED, reason: "<img src=x onerror=window.hacked=1>", sentence: '"><script>window.hacked=1</script>' });
  await page.goto(`${site}/ruling?id=${id}`);
  await page.click("#share");
  assert.equal(await page.inputValue("#address"), `${site}/ruling?id=${id}`);
  assert.equal(await page.evaluate("window.hacked"), undefined);
  await page.close();
});
