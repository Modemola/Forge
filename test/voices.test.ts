import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error The browser's files are plain JavaScript.
import { castVoices } from "../src/web/voices.js";

const voices = (...names: string[]) => names.map((name) => ({ name, lang: "en-US" }));
const names = (cast: any) => Object.values(cast).map((part: any) => part.voice?.name);

test("an iPhone's joke and robot voices never get a part, and nobody shares", () => {
  const cast = castVoices(voices("Albert", "Fred", "Eddy (English (US))", "Grandma (English (UK))", "Samantha", "Daniel", "Karen", "Moira", "Rishi", "Tessa"));
  assert.equal(cast.JUDGE.voice.name, "Daniel");
  assert.equal(new Set(names(cast)).size, 4);
  assert.doesNotMatch(names(cast).join(), /Albert|Fred|Eddy|Grandma/);
});

test("a better recording of a voice is chosen over the basic one", () => {
  assert.equal(castVoices(voices("Daniel", "Daniel (Enhanced)")).JUDGE.voice.name, "Daniel (Enhanced)");
});

test("characters who must share a voice are told apart by pitch", () => {
  const cast = castVoices(voices("Only one"));
  assert.equal(new Set(names(cast)).size, 1);
  assert.equal(new Set(Object.values(cast).map((part: any) => part.pitch)).size, 4);
});

test("a device with no voices still gets a cast", () => {
  assert.deepEqual(Object.values(castVoices([])).map((part: any) => part.voice), [null, null, null, null]);
});

test("the better recording of a voice is not a second person", () => {
  const cast = castVoices(voices("Daniel", "Daniel (Enhanced)", "Samantha", "Samantha (Enhanced)", "Karen"));
  const people = names(cast).map((name) => name.replace(" (Enhanced)", ""));
  assert.equal(new Set(people).size, 3, "three people for four parts");
  const [clerk, defendant] = Object.values(castVoices(voices("Samantha", "Samantha (Enhanced)"))).slice(1) as any[];
  assert.ok(Math.abs(clerk.pitch - defendant.pitch) > 0.1);
});
