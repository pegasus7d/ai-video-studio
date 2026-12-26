import { describe, expect, test } from "bun:test";
import { waitingFor } from "@/lib/waiting";

/** Two pictures took 2 min 16 s to read and the page showed nothing, so it looked like a failure. */
const pictures = [{ name: "juno.jpg", kind: "image", bytes: 1 }, { name: "play-park.jpg", kind: "image", bytes: 1 }] as const;
const NOW = 1_000_000_000;

describe("waitingFor", () => {
  test("a message with pictures and no answer yet says what is going on, and how long", () => {
    const w = waitingFor([{ role: "you", text: "make a 3D reel about Juno", attachments: [...pictures] }], NOW);
    expect(w).toEqual({ on: true, says: "Looking at your 2 pictures — about 35 seconds each, longer when the Mac is busy." });
  });
  test("one without pictures is only being worked on", () => {
    expect(waitingFor([{ role: "you", text: "make it warmer" }], NOW)).toEqual({ on: true, says: "Working on it." });
  });
  test("an answered chat and an empty one wait for nothing", () => {
    expect(waitingFor([], NOW)).toBeUndefined();
    expect(waitingFor([{ role: "you", text: "hi" }, { role: "studio", reply: { kind: "ignored" } }], NOW)).toBeUndefined();
  });
  test("after ten minutes it says that no answer came, and stops asking", () => {
    const w = waitingFor([{ role: "you", text: "make a 3D reel", at: NOW - 11 * 60_000 }], NOW);
    expect(w).toEqual({ on: false, says: "No answer came to this. Send it again." });
  });
});
