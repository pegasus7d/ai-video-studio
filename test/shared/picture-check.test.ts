import { describe, expect, test } from "bun:test";
import { alike, problemsOf, reworded } from "@shared/picture-check.ts";

const ok = { seen: "an eagle chick", asked: "an eagle chick", subject: true, people: false, text: false };

describe("problemsOf: the verdict is code, the model only answers", () => {
  test("a good picture has none", () => {
    expect(problemsOf(ok, { noPeople: true })).toEqual([]);
  });
  test("the wrong subject names what was asked and what was drawn", () => {
    expect(problemsOf({ ...ok, seen: "a white dove", subject: false }, { noPeople: true })).toEqual(["subject"]);
  });
  test("a person is a problem only in a film without people", () => {
    expect(problemsOf({ ...ok, people: true }, { noPeople: true })).toEqual(["people"]);
    expect(problemsOf({ ...ok, people: true }, { noPeople: false })).toEqual([]);
  });
  test("lettering, a changed subject and a repeat of the last shot", () => {
    expect(problemsOf({ ...ok, subject: false, text: true, sameSubject: false, duplicate: true }, { noPeople: true })).toEqual(["subject", "text", "sameSubject", "duplicate"]);
    // Alone it is wrong more often than right (ADR 0036): kept in the record, never a redraw.
    expect(problemsOf({ ...ok, sameSubject: false }, { noPeople: true })).toEqual([]);
  });
});

describe("a plate: the empty place behind a 3D subject (ADR 0033) is meant to have no animal", () => {
  test("a missing subject is no problem; people, lettering and a repeat still are", () => {
    // run_my3xqnbg image-0002: "asked for a high cliff nest, shows a rocky cliff face; not the subject of the earlier shots".
    const cliff = { ...ok, seen: "a rocky cliff face", asked: "a high cliff nest", subject: false, sameSubject: false };
    expect(problemsOf(cliff, { noPeople: true, plate: true })).toEqual([]);
    expect(problemsOf({ ...cliff, people: true, text: true, duplicate: true }, { noPeople: true, plate: true })).toEqual(["people", "text", "duplicate"]);
  });
  test("its last retry asks for the place, never for an animal in it", () => {
    const said = reworded("a cliff. look", { ...ok, problems: ["people"] }, true);
    expect(said).toStartWith("a cliff. look");
    expect(said).not.toMatch(/animal|eagle/iu);
  });
});

describe("reworded: the second retry says it more plainly, and only what is there", () => {
  test("the subject leads the prompt", () => {
    expect(reworded("it spreads its wings. look", { ...ok, problems: ["subject"] })).toStartWith("an eagle chick, clearly visible as the main subject. it spreads its wings");
  });
  test("never a 'no': naming a thing puts it in the picture", () => {
    const all = reworded("a cliff. look", { ...ok, problems: ["subject", "people", "text", "sameSubject", "duplicate"] });
    expect(all).not.toMatch(/\b(no|not|without|people|person|text|letters)\b/iu);
  });
});

describe("alike: near-duplicates are measured, not asked", () => {
  const ramp = Uint8Array.from({ length: 3072 }, (_, i) => i % 251);
  test("the same picture, brighter, is the same picture", () => {
    expect(alike(ramp, ramp.map((v) => Math.min(255, v + 4)))).toBeGreaterThan(0.95);
  });
  test("another picture is not", () => {
    expect(alike(ramp, Uint8Array.from({ length: 3072 }, (_, i) => (i * 7919) % 256))).toBeLessThan(0.5);
  });
  test("two flat pictures do not divide by zero", () => {
    expect(alike(new Uint8Array(3072), new Uint8Array(3072))).toBe(1);
  });
});
