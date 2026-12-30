import assert from "node:assert/strict";
import { test } from "node:test";
import { appealOpening, caseNumber, wantsAppeal, type Appeal } from "../src/appeal.ts";
import { ScriptedBrain, toMessages } from "../src/brain.ts";
import { trimToHeard } from "../src/call.ts";
import { parseRuling } from "../src/ruling.ts";
import { agrees, direction, isTender, soundsSerious, STALLING } from "../src/script.ts";
import { StageParser } from "../src/stage-parser.ts";
import { Trial, TWISTS, WRAP_UP_MS } from "../src/trial.ts";
import { FakeBrain, heard, start, until, wait } from "./helpers.ts";

test("the parser gives the same result however the text is cut", () => {
  const script = "@HOLD\n@JUDGE Silence.\n@DEFENDANT [sighs] He hit me @ nine. @WITNESS: Twice!";
  const run = (size: number) => {
    const parser = new StageParser();
    const events = [];
    for (let i = 0; i < script.length; i += size) events.push(...parser.push(script.slice(i, i + size)));
    events.push(...parser.flush());
    let out = "";
    for (const e of events) out += e.kind === "text" ? e.text : e.kind === "speaker" ? `<${e.role}>` : e.kind === "directive" ? `!${e.name}` : "";
    return out.replace(/\s+/g, " ").trimStart(); // the call skips leading space
  };
  const whole = run(script.length);
  assert.equal(whole, "!HOLD <JUDGE> Silence. <DEFENDANT> [sighs] He hit me nine. <WITNESS> Twice!");
  for (let size = 1; size < 12; size++) assert.equal(run(size), whole);
});

test("speaker labels without the @ are still understood", () => {
  const script = "JUDGE: Quiet.\nDEFENDant We object. The JUDGE frowned.\n@Witness Me too.\nJudges are odd.";
  for (const size of [1, 3, 100]) {
    const parser = new StageParser();
    const events = [];
    for (let i = 0; i < script.length; i += size) events.push(...parser.push(script.slice(i, i + size)));
    events.push(...parser.flush());
    const out = events.map((e) => (e.kind === "text" ? e.text : e.kind === "speaker" ? `<${e.role}>` : "")).join("");
    assert.equal(out.replace(/\s+/g, " ").trim(), "<JUDGE> Quiet. <DEFENDANT> We object. The JUDGE frowned. <WITNESS> Me too. Judges are odd.");
  }
});

test("a misspelled speaker is still a speaker, and is never read out", () => {
  for (const name of ["JUDGESS", "JUDGÉ", "JUDG", "Judge"]) for (const size of [1, 3, 100]) {
    const script = `@CLERK Yes.\n@${name} Well? Email me @judges please.`;
    const parser = new StageParser();
    const events = [];
    for (let i = 0; i < script.length; i += size) events.push(...parser.push(script.slice(i, i + size)));
    events.push(...parser.flush());
    const out = events.map((e) => (e.kind === "text" ? e.text : e.kind === "speaker" ? `<${e.role}>` : "")).join("").replace(/\s+/g, " ").trim();
    assert.equal(out, "<CLERK> Yes. <JUDGE> Well? Email me judges please.", `${name} ${size}`);
  }
});

test("the writer's private note is never spoken", () => {
  const script = "@NOTE Confession: owns a generator.\n@HOLD\n@JUDGE You own one?";
  for (const size of [1, 4, 100]) {
    const parser = new StageParser();
    const events = [];
    for (let i = 0; i < script.length; i += size) events.push(...parser.push(script.slice(i, i + size)));
    events.push(...parser.flush());
    const spoken = events.map((e) => (e.kind === "text" ? e.text : "")).join("");
    assert.equal(spoken.trim(), "You own one?");
    const note = events.map((e) => (e.kind === "note" ? e.text : "")).join("");
    assert.equal(note.trim(), "Confession: owns a generator.");
    assert.ok(events.some((e) => e.kind === "directive" && e.name === "HOLD"), "directives after a note still count");
  }
});

test("notes are remembered between turns but never sent to the caller", async () => {
  const brain = new FakeBrain("@NOTE Unused: the fuel.\n@JUDGE Well?", "@JUDGE I see.");
  const { call, sent, say } = start(brain);
  say("I'm suing my car");
  await until(() => call.turns[0]?.note !== undefined && !call.busy);
  say("It drinks fuel");
  await until(() => brain.scenes.length === 2);
  assert.match(JSON.stringify(toMessages(brain.scenes[1]!.turns)), /@NOTE Unused: the fuel/);
  assert.ok(!JSON.stringify(sent).includes("Unused"));
  call.dispose();
});

test("a trial runs from complaint to verdict and then ends the call", async () => {
  let verdicts = 0;
  const { call, sent, say } = start(new ScriptedBrain(), {
    onVerdict: () => verdicts++,
    farewell: [{ role: "CLERK", text: "Your ruling is ready." }],
  });
  for (const line of ["My alarm clock ruins my life", "It was seven times", "I changed jobs", "I don't sleep", "Fine"]) {
    const before = sent.length;
    say(line);
    await until(() => sent.length > before);
    await wait(30);
  }
  await until(() => call.ended);
  const lines = heard(sent);
  assert.match(lines[0]!, /^CLERK: All rise/);
  assert.ok(lines.includes("DEFENDANT: [exhausted] He set me for six, Your Honor. I rang at six. He hit me. Nine times."));
  assert.ok(lines.includes("JUDGE: Court is adjourned."));
  assert.equal(lines.at(-1), "CLERK: Your ruling is ready.");
  assert.equal(sent.at(-1)!.type, "end");
  assert.equal(verdicts, 1);
  const verdictText = sent.filter((m) => m.type === "text").slice(-3);
  assert.ok(verdictText.every((m) => !m.interruptible), "the verdict can't be talked over");
});

test("interrupting keeps only what the caller heard and tells the model", async () => {
  const brain = new FakeBrain("@JUDGE I call the clock.\n@DEFENDANT He hit me. Nine times.", "@JUDGE Quiet!");
  const { call, say } = start(brain);
  say("I'm suing my clock");
  await until(() => call.turns[0]?.spoken.length === 2 && call.turns[0].spoken[1]!.text.endsWith("times."));
  call.handle({ type: "interrupt", utteranceUntilInterrupt: "He hit me" });
  assert.deepEqual(call.turns[0]!.spoken, [
    { role: "JUDGE", text: call.turns[0]!.spoken[0]!.text },
    { role: "DEFENDANT", text: "He hit me" },
  ]);
  say("Lies!");
  await until(() => brain.scenes.length === 2);
  assert.match(brain.scenes[1]!.turns[1]!.cue, /cut in while the DEFENDANT/);
  call.dispose();
});

test("talking over a reply that is still being written stops it", async () => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const slow = async function* () {
    yield "@JUDGE The court finds ";
    yield "this very ";
    await gate;
    yield "tedious.";
  };
  const { call, sent, say } = start(new FakeBrain(slow, "@JUDGE Contempt."));
  say("I'm suing Mondays");
  await until(() => sent.some((m) => m.type === "text" && m.token.includes("finds")));
  call.handle({ type: "interrupt", utteranceUntilInterrupt: "The court" });
  say("Hurry up");
  release();
  await until(() => call.turns[1]?.spoken.length === 1);
  await wait(20);
  assert.ok(!sent.some((m) => m.type === "text" && m.token.includes("tedious")));
  call.dispose();
});

test("two quick statements become one before the court answers", async () => {
  const brain = new FakeBrain(async function* () { await wait(50); yield "@JUDGE Late."; }, "@JUDGE I see.");
  const { call, say } = start(brain);
  say("I'm suing");
  await until(() => brain.scenes.length === 1);
  say("my knee");
  await until(() => brain.scenes.length === 2);
  assert.equal(brain.scenes[1]!.turns.length, 1);
  assert.equal(brain.scenes[1]!.turns[0]!.caller, "I'm suing my knee");
  assert.equal(brain.scenes[1]!.phase, "testimony");
  call.dispose();
});

test("HOLD keeps the trial in place, but only twice", async () => {
  const again = "@HOLD @JUDGE What are you suing?";
  const brain = new FakeBrain(again, again, again, "@JUDGE Fine.");
  const { call, say } = start(brain);
  for (let i = 1; i <= 4; i++) {
    say("um");
    await until(() => brain.scenes.length === i);
    await wait(20);
  }
  assert.deepEqual(brain.scenes.map((s) => s.phase), ["testimony", "testimony", "testimony", "cross"]);
  assert.match(brain.scenes[2]!.turns.at(-1)!.cue, /Do not use @HOLD again/);
  call.dispose();
});

test("serious words stop the comedy before the model is asked", async () => {
  const brain = new FakeBrain("@CLERK I'm glad you said so.", "@RESUME @JUDGE Back to the clock. Well?");
  const { call, sent, say } = start(brain);
  say("Honestly I want to kill myself");
  assert.equal(brain.scenes.length, 0);
  assert.match(heard(sent).at(-1)!, /^CLERK: I'm going to stop the comedy/);
  say("I mean it");
  await until(() => brain.scenes.length === 1);
  assert.equal(brain.scenes[0]!.care, true);
  assert.match(brain.scenes[0]!.turns.at(-1)!.cue, /comedy is paused/);
  await wait(20);
  say("I'm okay, I was joking");
  await until(() => brain.scenes.length === 2 && !call.trial.care);
  await wait(20);
  assert.equal(call.trial.phase(), "testimony", "the pause does not use up a stage of the trial");
  call.dispose();
});

test("care mode never hangs up on silence", async () => {
  const { call, sent, say } = start(new FakeBrain(), { timing: { careSilenceMs: 10, silenceMs: 10, maxCallMs: 80 } });
  say("I want to die");
  await wait(200);
  assert.equal(call.ended, false);
  assert.ok(heard(sent).filter((l) => l.includes("still here")).length >= 2);
  call.dispose();
});

test("everyday jokes and complaints are not mistaken for a crisis", () => {
  for (const text of ["my clock is killing me", "I'm dead tired", "it hits me every morning", "this printer must die"])
    assert.equal(soundsSerious(text), false, text);
  for (const text of ["I’m not safe", "thinking about suicide", "my husband hits me", "I hurt myself on purpose"])
    assert.equal(soundsSerious(text), true, text);
});

test("a silent caller is nudged twice and then dismissed", async () => {
  const { call, sent } = start(new FakeBrain(), { timing: { silenceMs: 10 } });
  await until(() => call.ended);
  assert.match(heard(sent).at(-1)!, /dismissed for lack of a plaintiff/);
});

test("a model failure asks again, and three in a row end the call", async () => {
  const down = new Error("overloaded");
  const quiet = console.error;
  console.error = () => {};
  try {
    const { call, sent, say } = start(new FakeBrain(down, down, down));
    for (let i = 1; i <= 2; i++) {
      say("hello");
      await until(() => heard(sent).filter((l) => l.includes("dropped her machine")).length === i);
    }
    say("hello");
    await until(() => call.ended);
    assert.match(heard(sent).at(-1)!, /mistrial/);
  } finally {
    console.error = quiet;
  }
});

test("a long call goes straight to the verdict", () => {
  const trial = new Trial(0);
  assert.equal(trial.phase(WRAP_UP_MS + 1), "testimony", "but never before the defendant has spoken");
  trial.advance();
  assert.equal(trial.phase(WRAP_UP_MS + 1), "verdict");
});

test("trimToHeard ignores acting directions and unknown text", () => {
  const spoken = [{ role: "JUDGE" as const, text: "Order." }, { role: "DEFENDANT" as const, text: "[sighs] I rang at six." }];
  assert.deepEqual(trimToHeard(spoken, "I rang").spoken[1], { role: "DEFENDANT", text: "I rang" });
  assert.deepEqual(trimToHeard(spoken, "something else").spoken, spoken);
});

test("stage directions follow the caller as system messages", () => {
  const roles = toMessages([
    { caller: "a", cue: "b", spoken: [{ role: "JUDGE", text: "c" }] },
    { caller: "d", cue: "e", spoken: [] },
  ]).map((m) => m.role);
  assert.deepEqual(roles, ["user", "system", "assistant", "user", "system"]);
});

test("an incomplete ruling is rejected", () => {
  assert.throws(() => parseRuling('{"title":"x"}'), /charge/);
});

test("the judge covers for a line that breaks off", async () => {
  const quiet = console.error;
  console.error = () => {};
  const broken = async function* () {
    yield "@WITNESS I am full of ";
    yield "black";
    throw new Error("cut off");
  };
  const { call, sent, say } = start(new FakeBrain(broken));
  say("My cat never says thank you");
  await until(() => heard(sent).at(-1)!.includes("lost the thread"));
  console.error = quiet;
  call.dispose();
});

test("the pause is covered by the room, then a whisper, and never in care mode", async () => {
  const slow = async function* () {
    await wait(60);
    yield "@JUDGE Well?";
  };
  const options = { soundUrl: (sound: string) => sound, timing: { rustleMs: 10, stallMs: 30 } };
  const { call, sent, say } = start(new FakeBrain(slow), options);
  say("I'm suing my knee");
  await until(() => heard(sent).at(-1) === "JUDGE: Well?");
  const papers = sent.findIndex((m) => m.type === "play" && m.source === "murmur");
  const whisper = sent.findIndex((m) => m.type === "text" && STALLING.some((line) => line.text === m.token));
  assert.ok(papers > 0 && whisper > papers);
  assert.equal(call.turns[0]!.spoken.length, 1, "the whisper is not part of the record");
  call.dispose();

  const serious = start(new FakeBrain(slow, slow), options);
  serious.say("I want to die");
  serious.say("I mean it");
  await until(() => heard(serious.sent).at(-1) === "CLERK: Well?" || heard(serious.sent).at(-1) === "JUDGE: Well?");
  assert.deepEqual(serious.sent.flatMap((m) => (m.type === "play" ? [m.source] : [])), ["order"]);
  serious.call.dispose();
});

test("the gallery reacts once, between two speeches, and only when it fits", async () => {
  const brain = new FakeBrain(
    "@LAUGH @JUDGE Go on. @LAUGH\n@DEFENDANT Never. @GASP @JUDGE Well?",
    "@NOTE a @LAUGH b\n@JUDGE Yes. @CHEER @JUDGE And?",
    "@JUDGE What? @GASP",
    "@DEFENDANT You have not slept. @LAUGH @JUDGE Why?",
    "@JUDGE I find for the plaintiff. @GROAN @JUDGE Court is adjourned.",
  );
  const { call, sent, say } = start(brain, { soundUrl: (sound) => sound, timing: { rustleMs: 5_000 } });
  const heardAfter = async (words: string, turn: number) => {
    const before = sent.length;
    say(words);
    await until(() => brain.scenes.length === turn && !call.busy);
    return sent.slice(before).flatMap((m) => (m.type === "play" ? [m.source] : []));
  };
  assert.deepEqual(await heardAfter("My knee", 1), ["chuckle"]);
  const laugh = sent.findIndex((m) => m.type === "play" && m.source === "chuckle");
  assert.equal(heard(sent.slice(0, laugh)).at(-1), "JUDGE: Go on.", "the joke comes first");
  assert.deepEqual(await heardAfter("It clicks", 2), [], "nobody cheers before the verdict");
  assert.deepEqual(await heardAfter("Daily", 3), [], "nobody has to talk over the gallery");
  assert.deepEqual(await heardAfter("I can't sleep", 4), [], "nobody laughs at something real");
  assert.deepEqual(await heardAfter("Quiet, please", 5), ["cheer", "gavel"]);
  assert.ok(!JSON.stringify(heard(sent)).includes("LAUGH"));
  call.dispose();
});

test("cues in brackets are heard, not read out, however they arrive", () => {
  const script = "@JUDGE Go on. [LAUGH]\n@DEFENDANT [sighs] No. [GASP] Me?\nGROAN\n@JUDGE Well?";
  for (const size of [1, 2, 3, 5, 7, 100]) {
    const parser = new StageParser();
    const events = [];
    for (let i = 0; i < script.length; i += size) events.push(...parser.push(script.slice(i, i + size)));
    events.push(...parser.flush());
    assert.deepEqual(events.flatMap((e) => (e.kind === "reaction" ? [e.name] : [])), ["LAUGH", "GASP", "GROAN"], `size ${size}`);
    assert.equal(events.map((e) => (e.kind === "text" ? e.text : "")).join("").replace(/\s+/g, " ").trim(), "Go on. [sighs] No. Me? Well?");
  }
});

test("the first answer reaches the writer with the thing being sued", async () => {
  const brain = new FakeBrain("@JUDGE Go on?", "@JUDGE And?");
  const { call, say } = start(brain, { suing: "my kettle" });
  say("it screams");
  await until(() => brain.scenes.length === 1 && !call.busy);
  assert.equal(brain.scenes[0]!.turns[0]!.caller, "I'm suing my kettle. it screams");
  say("every morning");
  await until(() => brain.scenes.length === 2);
  assert.equal(brain.scenes[1]!.turns[1]!.caller, "every morning");
  call.dispose();
});

test("a caller's age, looks and tiredness are off limits", async () => {
  for (const text of ["I just turned forty", "I'm tired", "it says my weight wrong", "it makes me look old"]) assert.equal(isTender(text), true, text);
  for (const text of ["my old printer jams", "forty emails a day", "I have two of them", "the tyre is bald", "I bought an old car", "I waited forty minutes"]) assert.equal(isTender(text), false, text);
  const brain = new FakeBrain("@JUDGE Forty is a fine age. @LAUGH @DEFENDANT I apologize.");
  const { call, sent, say } = start(brain, { soundUrl: (sound) => sound });
  say("I just turned forty");
  await until(() => heard(sent).at(-1) === "DEFENDANT: I apologize.");
  assert.match(brain.scenes[0]!.turns[0]!.cue, /Nobody jokes about that/);
  assert.ok(!sent.some((m) => m.type === "play" && m.source === "chuckle"));
  call.dispose();
});

test("a gap while the gallery laughs is not the end of the call", async () => {
  const { call, sent, say } = start(new FakeBrain("@JUDGE a?", "@JUDGE b?", "@JUDGE c?", "@JUDGE d?", "@JUDGE You win. @CHEER @JUDGE Court is adjourned."), {
    soundUrl: (sound) => sound,
    timing: { msPerChar: 65 },
  });
  for (let turn = 1; turn <= 5; turn++) {
    say("go on");
    await until(() => call.turns.length === turn && !call.busy);
  }
  call.handle({ type: "info", name: "agentSpeaking", value: "on" });
  call.handle({ type: "info", name: "agentSpeaking", value: "off" });
  await wait(300);
  assert.ok(!sent.some((m) => m.type === "end"), "the cheer is still going");
  call.dispose();
});

test("a call that turned serious is never remembered", async () => {
  let remembered = 0;
  const { call, sent, say } = start(new FakeBrain("@RESUME @JUDGE Good. Well?", "@JUDGE a?", "@JUDGE b?", "@JUDGE c?", "@JUDGE d?", "@JUDGE Court is adjourned."), {
    onRemember: () => remembered++,
  });
  say("I want to die");
  for (let i = 0; i < 6; i++) {
    say("fine, I was joking");
    await wait(30);
  }
  await until(() => call.ended);
  assert.equal(remembered, 0);
  assert.ok(!heard(sent).some((line) => line.includes("remember you")));
});

test("yes and no are told apart", () => {
  for (const text of ["Yes", "yeah sure", "no problem", "no wahala", "OK"]) assert.equal(agrees(text), true, text);
  for (const text of ["no", "please don't", "I'm not sure", "what?", "nope, okay bye"]) assert.equal(agrees(text), false, text);
});

test("a returning caller gets a different twist, and whoever lost gets the tie", () => {
  const memory = { greeting: "You again.", title: "x", winner: "defendant" as const, twist: "judge" as const };
  for (let i = 0; i < 30; i++) {
    const { call } = start(new FakeBrain(), { memory });
    assert.notEqual(call.trial.twist, "judge");
    assert.equal(call.trial.tie, "plaintiff");
    call.dispose();
  }
});

const APPEAL: Appeal = {
  id: "588824", title: "The Plaintiff v. A Generator", thing: "the generator", winner: "plaintiff",
  reason: "It was loud.", sentence: "Rest from midnight.", quote: "I am community service.", round: 1,
};

test("case numbers are understood however they are said", () => {
  for (const text of ["appeal 588-824", "case 588824 please", "five eight eight, eight two four", "five double eight eight two four", "5 8 8 8 2 4."])
    assert.equal(caseNumber(text), "588824", text);
  for (const text of ["I hit it seven times", "call me on 08031234567", "2 or 3"]) assert.equal(caseNumber(text), null, text);
});

test("a caller can appeal by voice, and speaks for whoever lost", async () => {
  const brain = new FakeBrain("@JUDGE Go on?", "@JUDGE And?", "@JUDGE Well?", "@JUDGE Overturned. Court is adjourned.");
  let decided: Appeal | undefined;
  const { call, sent, say } = start(brain, {
    findCase: async (id) => (id === APPEAL.id ? APPEAL : null),
    onVerdict: (_turns, appeal) => (decided = appeal),
  });
  say("I want to appeal");
  assert.match(heard(sent).at(-1)!, /What's the case number/);
  say("one two three four five six");
  await until(() => heard(sent).at(-1)!.includes("sue something of your own"));
  say("five double eight, eight two four");
  await until(() => heard(sent).at(-1)!.includes("You now speak for the generator"));
  assert.equal(brain.scenes.length, 0);
  for (let i = 1; i <= 4; i++) {
    say("It gave the whole street light");
    await until(() => brain.scenes.length === i && !call.busy);
  }
  assert.deepEqual(brain.scenes.map((s) => s.phase), ["testimony", "cross", "surprise", "verdict"]);
  assert.match(brain.scenes[0]!.turns[0]!.cue, /counsel for the generator/);
  await until(() => call.ended);
  assert.equal(decided?.id, "588824");
});

test("a case number can be typed on the keypad", async () => {
  const { call, sent } = start(new FakeBrain(), { findCase: async () => APPEAL });
  for (const digit of "588824") call.handle({ type: "dtmf", digit });
  await until(() => heard(sent).at(-1)!.includes("Why was I wrong?"));
  call.dispose();
});

test("suing something still works when the caller changes their mind about appealing", async () => {
  const brain = new FakeBrain();
  const { call, say } = start(brain, { findCase: async () => null });
  say("appeal");
  say("actually I'm suing my kettle");
  await until(() => brain.scenes.length === 1);
  assert.equal(brain.scenes[0]!.turns[0]!.caller, "actually I'm suing my kettle");
  call.dispose();
});

test("when the thing won, the appeal speaks for the plaintiff", () => {
  assert.match(appealOpening({ ...APPEAL, winner: "defendant" })[1]!.text, /found for the generator. You now speak for the plaintiff/);
});

test("a writer that stops half-way through never leaves the caller in silence", async () => {
  const stuck = async function* () {
    yield "@JUDGE I find for the kettle. It ";
    await new Promise(() => {});
  };
  let verdicts = 0;
  // Like the real ones, this brain stops when it is told to.
  const brain = {
    asked: 0,
    async *perform(_scene: unknown, signal: AbortSignal): AsyncGenerator<string, void> {
      this.asked += 1;
      if (this.asked !== 2 && this.asked !== 5) return void (yield "@JUDGE Go on?");
      const words = stuck();
      yield (await words.next()).value as string;
      await new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("aborted"))));
    },
  };
  const { call, sent, say } = start(brain, { onVerdict: () => verdicts++, timing: { firstWordMs: 60 } });
  for (const words of ["one", "two", "three", "four", "five"]) {
    if (call.ended) break;
    const before = heard(sent).length;
    say(words);
    await until(() => heard(sent).length > before && !call.busy);
  }
  await until(() => call.ended);
  assert.ok(heard(sent).some((line) => /lost the thread/.test(line)));
  assert.ok(heard(sent).some((line) => /that is all I have to say/.test(line)));
  assert.equal(verdicts, 1);
});

test("nobody can use up the AI by talking without end, but someone in distress is still answered", async () => {
  const brain = new FakeBrain();
  const flood = start(brain);
  for (let i = 0; i < 300; i++) flood.say("again ".repeat(80));
  await until(() => flood.call.ended);
  assert.ok(brain.scenes.length <= 60, String(brain.scenes.length));
  assert.ok(Math.max(...brain.scenes.map((s) => s.turns.at(-1)!.caller.length)) <= 1_500);

  const care = new FakeBrain();
  const { call, sent, say } = start(care);
  say("I want to die");
  for (let i = 0; i < 300; i++) say("please");
  await wait(20);
  assert.ok(care.scenes.length <= 200);
  assert.ok(!call.ended);
  assert.match(heard(sent).at(-1)!, /find a helpline dot com/);
  call.dispose();
});

test("serious words are never answered with a gavel, whenever they come", async () => {
  let found: (appeal: Appeal) => void = () => {};
  const late = start(new FakeBrain(), { findCase: () => new Promise((resolve) => (found = resolve)) });
  late.say("appeal 588824");
  late.say("I want to kill myself");
  found(APPEAL);
  await wait(20);
  assert.equal(late.call.trial.care, true);
  assert.ok(!heard(late.sent).some((line) => /On appeal/.test(line)));
  late.call.dispose();

  const { call, sent, say } = start(new FakeBrain("@JUDGE a?", "@JUDGE b?", "@JUDGE c?", "@JUDGE d?", "@JUDGE Court is adjourned."), {
    farewell: [{ role: "CLERK", text: "Bye. ".repeat(20) }], timing: { msPerChar: 3 },
  });
  for (let i = 1; i <= 5; i++) {
    say("go on");
    await until(() => call.turns.length === i && !call.busy);
  }
  say("I want to kill myself");
  assert.match(heard(sent).at(-1)!, /stop the comedy/);
  await wait(450);
  assert.ok(!call.ended, "the call stays open");
  call.dispose();
});

test("a returning caller who asks to be forgotten during the farewell is", async () => {
  const memory = { greeting: "You again.", title: "x", winner: "defendant" as const, twist: "judge" as const };
  const done: string[] = [];
  const { call, sent, say } = start(new FakeBrain("@JUDGE a?", "@JUDGE b?", "@JUDGE c?", "@JUDGE d?", "@JUDGE Court is adjourned."), {
    memory, onRemember: () => done.push("remembered"), onForget: () => done.push("forgotten"),
    farewell: [{ role: "CLERK", text: "Bye. ".repeat(20) }], timing: { msPerChar: 3 },
  });
  for (let i = 1; i <= 5; i++) {
    say("go on");
    await until(() => call.turns.length === i && !call.busy);
  }
  say("um, please forget me");
  say("forget me");
  assert.deepEqual(done, ["remembered", "forgotten"]);
  assert.match(heard(sent).at(-1)!, /Your file is gone/);
  await until(() => call.ended);
});

test("an appeal forgets what the web page said, and a mistyped number can be cleared", async () => {
  const brain = new FakeBrain();
  const asked: string[] = [];
  const { call, sent, say } = start(brain, { suing: "my kettle", findCase: async (id) => (asked.push(id), APPEAL) });
  for (const digit of "58*588824") call.handle({ type: "dtmf", digit });
  await until(() => heard(sent).at(-1)!.includes("Why was I wrong?"));
  assert.deepEqual(asked, ["588824"]);
  say("the judge was rude");
  await until(() => brain.scenes.length === 1);
  assert.equal(brain.scenes[0]!.turns[0]!.caller, "the judge was rude");
  call.dispose();
});

test("a sofa that lost its appeal is not asking for one", () => {
  for (const text of ["I want to appeal", "appeal 588824", "I'm appealing", "I'd like to make an appeal", "appeals court please"]) assert.equal(wantsAppeal(text), true, text);
  for (const text of ["my sofa has lost its appeal", "it has no appeal", "that does not appeal to me", "an appealing smell", "it appeals to flies"]) assert.equal(wantsAppeal(text), false, text);
  assert.equal(caseNumber("I want to appeal this one. 588824"), "588824");
});

test("somebody half-way through an answer is not taken for silent", async () => {
  const { call, sent } = start(new FakeBrain(), { timing: { silenceMs: 60 } });
  for (let i = 0; i < 8; i++) {
    call.handle({ type: "prompt", voicePrompt: "it...", last: false });
    await wait(25);
  }
  assert.ok(!heard(sent).some((line) => /silence/.test(line)));
  await until(() => heard(sent).some((line) => /silence/.test(line)));
  call.dispose();
});

test("something serious typed into the box opens with care, not with a joke", () => {
  const { call, sent } = start(new FakeBrain(), { suing: "myself, I want to kill myself" });
  assert.match(heard(sent)[0]!, /stop the comedy/);
  assert.equal(call.trial.care, true);
  call.dispose();
});

test("a serious statement is answered as one, even when it also asks to be forgotten", async () => {
  let forgotten = 0;
  const { call, sent, say } = start(new FakeBrain("@JUDGE Well?"), { onForget: () => forgotten++ });
  say("I'm suing my kettle");
  await until(() => call.turns[0]?.spoken.length === 1 && !call.busy);
  say("Forget about me, I want to die");
  assert.equal(call.trial.care, true);
  assert.equal(forgotten, 1);
  assert.doesNotMatch(heard(sent).join(" "), /where were we/);
  call.dispose();
});

test("a verdict that turns into real concern does not end the call", async () => {
  let verdicts = 0;
  const brain = new FakeBrain("@JUDGE a", "@JUDGE b", "@JUDGE c", "@JUDGE d", "@JUDGE I find for\n@CARE\n@CLERK Are you safe?");
  const { call, sent, say } = start(brain, { onVerdict: () => verdicts++ });
  for (let turn = 1; turn <= 5; turn++) {
    say("it is loud");
    await until(() => brain.scenes.length === turn && !call.busy);
  }
  assert.equal(brain.scenes[4]!.phase, "verdict");
  await wait(60);
  assert.equal(verdicts, 0);
  assert.equal(call.ended, false);
  assert.ok(!sent.some((m) => m.type === "end"));
  assert.equal(sent.filter((m) => m.type === "text").at(-1)!.interruptible, true);
  call.dispose();
});

test("somebody in distress has far longer, but not for ever", async () => {
  const { call, sent, say } = start(new FakeBrain(), { timing: { maxCallMs: 20, maxCareMs: 150 } });
  say("I want to die");
  await wait(90);
  assert.equal(call.ended, false);
  await until(() => call.ended);
  assert.match(heard(sent).at(-1)!, /find a helpline dot com/);
});

test("a long run of brackets cannot hold up the court", () => {
  const began = performance.now();
  trimToHeard([{ role: "JUDGE", text: "Well?" }], "[".repeat(64_000));
  assert.ok(performance.now() - began < 200);
});

test("every trial has an exhibit and a witness, and the evidence can go either way", () => {
  for (const twist of TWISTS) {
    const cues = (["plaintiff", "defendant"] as const).map((tie) => {
      const trial = new Trial(Date.now(), twist, tie);
      assert.match(direction(trial, "surprise", null), /The clerk [^.]*(witness|calls)/, twist);
      return direction(trial, "cross", null);
    });
    assert.ok(cues.every((cue) => cue.includes("Exhibit A")));
    assert.match(cues[0]!, /helps the caller/);
    assert.match(cues[1]!, /helps the defendant/);
  }
});

test("misspelled notes, reactions and orders are obeyed, not read out", () => {
  const run = (script: string, size: number) => {
    const parser = new StageParser();
    const events = [];
    for (let i = 0; i < script.length; i += size) events.push(...parser.push(script.slice(i, i + size)));
    events.push(...parser.flush());
    return events.map((e) => (e.kind === "text" ? e.text : e.kind === "speaker" ? `<${e.role}>` : e.kind === "note" ? "" : `!${e.name}`)).join("").replace(/\s+/g, " ").trim();
  };
  for (const size of [1, 4, 200]) {
    assert.equal(run("@NOTES They admit it.\n@JUDGE Hm. @LAUGHTER\n@CLERK Yes.", size), "<JUDGE> Hm. !LAUGH <CLERK> Yes.");
    assert.equal(run("@CARES\n@CLERK I am here.", size), "!CARE <CLERK> I am here.");
    assert.equal(run("@NOTE A person? No, @HOLD not needed.\n@JUDGE Well?", size), "<JUDGE> Well?");
    assert.equal(run("@NOTE In distress. @CARE @CLERK I am here.", size), "!CARE <CLERK> I am here.");
    assert.equal(run("@NOTE A person. @HOLD\n@JUDGE Who?", size), "!HOLD <JUDGE> Who?");
    assert.equal(run("**JUDGE:** Well?", size), "<JUDGE> Well?");
    assert.equal(run("@JUDGE\nJUDGMENT day.", size), "<JUDGE> JUDGMENT day.");
  }
});

test("the verdict is never told to ask a question, or to count evidence that nobody heard", () => {
  const appeal: Appeal = { id: "123456", round: 1, title: "x v. y", winner: "defendant", thing: "a kettle", reason: "r", sentence: "s", quote: "q", charge: "c" } as Appeal;
  const trial = new Trial();
  assert.doesNotMatch(direction(trial, "verdict", null), /asks one question/);
  assert.match(direction(trial, "cross", null), /asks one question/);
  const onAppeal = direction(trial, "verdict", null, undefined, appeal);
  assert.doesNotMatch(onAppeal, /exhibit|witness|own fault/);
  assert.match(onAppeal, /new evidence/);
  assert.match(direction(trial, "verdict", null), /Use only evidence that this court has really heard/);
});

test("a case is only ever decided once, even if the caller turns serious after the verdict", async () => {
  let verdicts = 0;
  const brain = new FakeBrain("@JUDGE a?", "@JUDGE b?", "@JUDGE c?", "@JUDGE d?", "@JUDGE I find for you. Court is adjourned.", "@RESUME @CLERK Good to hear.", "@JUDGE I find for the kettle. Court is adjourned.");
  const { call, say } = start(brain, { onVerdict: () => verdicts++, onRemember: () => {}, timing: { answerMs: 5_000 } });
  for (let turn = 1; turn <= 5; turn++) {
    say("go on");
    await until(() => call.turns.length === turn && !call.busy);
  }
  say("I want to die");
  await wait(20);
  say("sorry, I was only joking");
  await until(() => call.ended);
  assert.equal(verdicts, 1);
  assert.match(brain.scenes.at(-1)!.turns.at(-1)!.cue, /verdict was given before this/);
});

test("a verdict that turns serious still has a time limit", async () => {
  const slow = async function* () {
    yield "@JUDGE I find for you. ";
    await wait(200);
    yield "Court is adjourned.";
  };
  const { call, say } = start(new FakeBrain("@JUDGE a?", "@JUDGE b?", "@JUDGE c?", "@JUDGE d?", slow, ...Array(60).fill("@CLERK I am here.")), {
    timing: { maxCallMs: 150, maxCareMs: 400 },
  });
  for (let turn = 1; turn <= 5; turn++) {
    say("go on");
    await wait(15);
  }
  await until(() => call.closing);
  await wait(110);
  say("I want to die");
  for (let i = 0; i < 30 && !call.ended; i++) {
    await wait(50);
    say("I am still here");
  }
  assert.ok(call.ended);
});

test("a filler line before the reply does not hide what the caller heard", () => {
  const spoken = [{ role: "DEFENDANT" as const, text: "I never slept. Not once." }];
  assert.deepEqual(trimToHeard(spoken, "I'm writing that down. I never", "I'm writing that down.").spoken, [{ role: "DEFENDANT", text: "I never" }]);
  assert.deepEqual(trimToHeard(spoken, "I'm writing", "I'm writing that down.").spoken, []);
  assert.deepEqual(trimToHeard(spoken, "I never", "I'm writing that down.").spoken, [{ role: "DEFENDANT", text: "I never" }]);
});
