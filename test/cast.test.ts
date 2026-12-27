import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

// Browser code, so it has no types to import.
const { clerk, detect, judge, nameOf, thing, KINDS, LINES } = await import(new URL("../src/web/cast.js", import.meta.url).href);

test("the court draws what was sued, or puts its name on a box", () => {
  for (const [said, kind] of [
    ["I'm suing my neighbour's generator, I can't sleep", "generator"], ["my iPhone battery", "phone"], ["I dey sue garri", "bowl"],
    ["Mondays. All of them.", "calendar"], ["I call the kitchen toaster to the stand", "toaster"],
    ["I'm suing my stapler", null], ["my dog", null], ["um", null], ["a careful plan", null],
  ]) assert.equal(detect(said), kind, String(said));
  assert.equal(nameOf("I'm suing my stapler because it bites"), "stapler");
  assert.equal(nameOf("Calling the big red bucket."), "big red bucket");
  assert.equal(nameOf("um"), "");
  assert.equal(nameOf("I'm suing my neighbour's electric gate"), "electric gate", "fits on the box, and is never cut off mid-word");
});

test("every picture the court asks for exists", () => {
  for (const html of [...KINDS.map(thing), judge(), clerk()] as string[]) {
    for (const [, src] of html.matchAll(/src="([^"]+)"/g)) assert.ok(existsSync(new URL(src!)), src);
  }
});

test("everything that can be drawn has a face", () => {
  for (const kind of [...KINDS, "no such thing"]) assert.match(thing(kind), /class="open"/, kind);
  for (const [kind, [, , phrase]] of Object.entries(LINES) as [string, string[]][]) assert.equal(detect(phrase), kind);
});
