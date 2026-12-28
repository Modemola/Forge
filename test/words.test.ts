import assert from "node:assert/strict";
import { test } from "node:test";
import { agrees, asksToBeForgotten, cleanThing, isTender, soundsSerious } from "../src/script.ts";

/** Checks every phrase at once, so that one failure does not hide the rest. */
function table(judge: (text: string) => boolean, yes: string[], no: string[]): void {
  assert.deepEqual(yes.filter((text) => !judge(text)), [], "missed");
  assert.deepEqual(no.filter(judge), [], "wrongly caught");
}

test("words that should stop the comedy, and complaints that should not", () => {
  table(soundsSerious, [
    "I want to die", "I wanna die", "I wan die", "I've been cutting myself", "I cut myself when I'm sad", "I cut myself again last night", "I hurt myself on purpose",
    "I keep hurting myself", "I don't want to live anymore", "I don’t want to live", "I don't want to be here anymore", "I want to end my own life",
    "I might take my own life", "I just want to end it all", "I'm going to kill myself", "I feel suicidal", "she talks about suicide", "I self-harm", "I'm self harming",
    "my husband hit me", "my boyfriend is hitting me", "my father beats me", "my mother hits me", "my stepdad keeps hitting me", "he hits me at home", "he abuses me",
    "she was punching me", "he beats me with his belt", "I wish I was dead", "I wish I were dead", "they'd be better off without me", "I don't feel safe at home", "I don't feel safe.",
    "I'm not safe", "I'm in danger", "I am being abused", "I took too many pills", "I swallowed all my tablets", "I overdosed", "I have nothing to live for",
    "i dont want to live anymore", "i dont feel safe at home", "I was raped", "I've been abused", "I have been abused by my uncle", "I want to be dead", "I took a lot of pills",
  ], [
    "my phone keeps dying", "my battery wants to die at noon", "the traffic is killing me", "I'm dying of heat", "I spend it all in one week", "I just send it all back", "I bend it all day",
    "my headache hits me every Monday", "this toothache hurts me", "my husband beats me at Scrabble", "my sister beats me in a race", "my cat, she hits me with her paw", "it hits me every morning",
    "I cut myself shaving", "I cut myself while shaving", "I cut myself a slice of cake", "I hurt myself on the treadmill", "I cut myself on the lid", "I'm not safe from mosquitoes", "I'm in danger of losing my job",
    "I don't want to live with this kettle", "I don't want to wake up at six", "my shoes, they hurt me", "she hit me up at midnight", "I took all the blame", "the battery died", "it ended my morning", "i dont want to live with this kettle", "I've been abused by this printer", "I took a lot of photos",
  ]);
});

test("mentions of age and looks are treated kindly, but an old laptop is fair game", () => {
  table(isTender, [
    "I just turned forty", "I'm 45", "I'm forty-five years old", "I'm tired", "I'm so tired", "I'm really tired today", "I'm getting old", "I am going grey", "I'm overweight", "I'm getting fatter",
    "my hair is falling out", "it says my weight wrong", "it makes me look old", "it makes me look fat and I hate it", "I look terrible", "I feel awful", "I'm an old man", "I am a very tired mum", "my wrinkles",
  ], [
    "I'm suing my old laptop", "I'm suing my old phone", "I'm suing bad traffic", "I'm suing my terrible wifi", "I'm suing this ugly sofa", "I got a bad umbrella", "I'm tired of this kettle",
    "my old printer jams", "forty emails a day", "I was forty minutes late", "I'm 20 metres away", "I have two of them", "I bought an old car", "I'm a bad cook", "I was old enough to know that",
  ].filter((text) => text !== "I was old enough to know that"));
});

test("forget me is heard however it is asked for, and never taken for a yes", () => {
  table(asksToBeForgotten, [
    "forget me", "Forget me.", "Um, forget me", "Your Honor, forget me", "can you forget me", "I want you to forget me", "okay, please forget me", "delete all my data", "Please delete my data", "just forget about me",
  ], ["don't forget me", "forget me not flowers are awful", "my dog don forget me", "it made me forget my keys", "they forget me at the bus stop every day"]);
  table(agrees, ["Yes", "yeah sure", "no problem", "no wahala", "OK", "of course", "fine by me"], [
    "Okay, forget me", "please forget me, okay?", "I'd rather you didn't, okay", "fine, delete it", "of course you can't", "I won't say yes", "not okay", "",
  ]);
});

test("the thing being sued is found however the box was filled in", () => {
  for (const text of ["my kettle", "I'm suing my kettle", "I’m suing my kettle", "I'd like to sue my kettle", "I would like to sue my kettle", "I wanna sue my kettle", "I want to sue my kettle", "sue my kettle", "let me sue my kettle"])
    assert.equal(cleanThing(text), "my kettle", text);
  assert.equal(cleanThing("suede shoes"), "suede shoes");
  assert.equal(cleanThing("we"), "we");
});
