import assert from "node:assert/strict";
import { test } from "node:test";

// Browser code, so it has no types to import.
const { detect, nameOf, thing, KINDS, LINES } = await import(new URL("../src/web/cast.js", import.meta.url).href);

test("the court draws what was sued, or puts its name on a box", () => {
  for (const [said, kind] of [
    ["I'm suing my neighbour's generator, I can't sleep", "generator"], ["my iPhone battery", "phone"], ["I dey sue garri", "bowl"],
    ["Mondays. All of them.", "calendar"], ["I call the kitchen toaster to the stand", "toaster"],
    ["I'm suing my stapler", null], ["my dog", null], ["um", null], ["a careful plan", null],
  ]) assert.equal(detect(said), kind, String(said));
  assert.equal(nameOf("I'm suing my stapler because it bites"), "stapler");
  assert.equal(nameOf("Calling the big red bucket."), "big red bucket");
  assert.equal(nameOf("um"), "");
});

test("everything that can be drawn has a face", () => {
  for (const kind of [...KINDS, "no such thing"]) assert.match(thing(kind), /class="open"/, kind);
  for (const [kind, [, , phrase]] of Object.entries(LINES) as [string, string[]][]) assert.equal(detect(phrase), kind);
});
