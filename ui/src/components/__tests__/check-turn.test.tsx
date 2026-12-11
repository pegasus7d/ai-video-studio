import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { FilmCheck } from "@/components/film-check";

/**
 * The findings, in the box where the person is.
 *
 * A measurement nobody sees is worth nothing. Four of the six findings on the
 * last real film were things I had not noticed, and the person watching it had
 * no way to see any of them — they were in a terminal.
 *
 * Worst first, with the number and the change on every line, because a finding
 * without a measurement is an opinion.
 */
const finding = (over: Record<string, unknown> = {}) => ({
  rule: "shot_overlong", level: "P1", atMs: 6200, shot: "shot-0001",
  measured: { durationMs: 10600 }, floor: { maxShotMs: 9000 },
  message: "t=6.2s · shot-0001 · on screen 10.6s with one image → shorten the narration",
  ...over,
});

describe("FilmCheck", () => {
  test("shows each finding with what to change", () => {
    render(<FilmCheck findings={[finding()] as never} />);
    expect(screen.getByText(/on screen 10.6s with one image/u)).toBeDefined();
    expect(screen.getByText(/shorten the narration/u)).toBeDefined();
  });

  test("names the rule, so the same fault is recognisable between runs", () => {
    render(<FilmCheck findings={[finding()] as never} />);
    expect(screen.getByText("shot_overlong")).toBeDefined();
  });

  test("ranks the worst first", () => {
    const { container } = render(<FilmCheck findings={[
      finding({ level: "P2", rule: "caption_flash" }),
      finding({ level: "P0", rule: "blank_span" }),
    ] as never} />);
    const text = container.textContent ?? "";
    expect(text.indexOf("blank_span")).toBeLessThan(text.indexOf("caption_flash"));
  });

  test("a clean film says so, and says what the check cannot see", () => {
    // Otherwise "no findings" reads as "this is good", which it is not: the
    // check sees timing and pacing, never a frame.
    render(<FilmCheck findings={[]} />);
    expect(screen.getByText(/nothing the check can see/iu)).toBeDefined();
    expect(screen.getByText(/cannot see/iu)).toBeDefined();
  });

  test("while it is loading it says so rather than looking clean", () => {
    render(<FilmCheck findings={undefined} />);
    expect(screen.getByText(/checking/iu)).toBeDefined();
  });
});

describe("FilmCheck evidence", () => {
  test("a clean film still names the rules that were never run, so clean is not read as checked", () => {
    render(<FilmCheck findings={[]}
      evidence={{ shot_overlong: "passed", blank_span: "passed", text_below_floor: "not_run" }} />);
    expect(screen.getByText(/2 passed/u)).toBeDefined();
    expect(screen.getByText(/not run: text_below_floor/u)).toBeDefined();
  });
});
