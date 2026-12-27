import { describe, expect, test } from "bun:test";
import { applyEra } from "@cli/apply-era.ts";
import type { Profile } from "@core/config/profile.schema.ts";

/**
 * The era reaching the params, not a prompt at run time.
 *
 * It has to be a PARAMETER. Derived inside a provider it would not reach
 * `paramsHash`, so two runs of the same topic could draw different centuries and the
 * manifest would call them the same artifact. In the params it hashes like anything
 * else: change the era, the old era's images are correctly stale.
 */
const profile = (style: string): Profile => ({
  id: "p", route: {}, language: "en", animate: "hero", captions: "off",
  providers: { "ollama/qwen-beats": { style } },
} as Profile);

const BASE = "cinematic still, muted colour grade, shallow depth of field, natural light";

describe("when there is a period", () => {
  test("it leads the style of every provider that has one", () => {
    const p = profile(BASE);
    const note = applyEra(p, "Roman imperial, first century");
    const style = (p.providers["ollama/qwen-beats"] as { style: string }).style;
    expect(style).toBe(`Roman imperial, first century, ${BASE}`);
    expect(note).toContain("Roman imperial");
  });

  test("a profile whose style was already set by hand is left alone", () => {
    // An explicit style is a decision. Prefixing a derived era onto it would
    // override a person with a guess.
    const p = profile("hand-written look, no grade");
    applyEra(p, "Roman imperial");
    expect((p.providers["ollama/qwen-beats"] as { style: string }).style)
      .toBe("hand-written look, no grade");
  });
});

describe("when there is not", () => {
  test("nothing changes, which is today's behaviour exactly", () => {
    const p = profile(BASE);
    const note = applyEra(p, "");
    expect((p.providers["ollama/qwen-beats"] as { style: string }).style).toBe(BASE);
    expect(note).toBeUndefined();
  });

  test("a provider with no style is untouched rather than given one", () => {
    const p = { id: "p", route: {}, language: "en",
      providers: { "mlx/flux": { steps: 8 } } } as unknown as Profile;
    applyEra(p, "Roman");
    expect(p.providers["mlx/flux"]).toEqual({ steps: 8 });
  });
});

describe("when nothing would be pictured", () => {
  test("only a profile with the shot designer asks for an era: the brain is not loaded for a mock or a demo", async () => {
    const { needsEra } = await import("@cli/brief.ts");
    const { loadProfile } = await import("@core/config/load.ts");
    for (const id of ["footage", "mock", "voiced", "base"]) expect(needsEra(await loadProfile(`profiles/${id}.yaml`))).toBe(false);
    for (const id of ["hybrid-fast", "character"]) expect(needsEra(await loadProfile(`profiles/${id}.yaml`))).toBe(true);
  });
});

describe("the shot designer's period rule", () => {
  test("an era reaches the shot designer even on a profile that sets no style", () => {
    const p = { id: "p", route: {}, language: "en", providers: { "ollama/qwen-beats": { gestures: true } } } as unknown as Profile;
    expect(applyEra(p, "Edo-period Japan")).toContain("Edo-period Japan");
    expect(p.providers["ollama/qwen-beats"]).toEqual({ gestures: true, era: "Edo-period Japan" });
  });

  test("no era: the shot designer gets no era param, so no period rule is sent", () => {
    const p = { id: "p", route: {}, language: "en", providers: { "ollama/qwen-beats": { gestures: true } } } as unknown as Profile;
    applyEra(p, "  ");
    expect(p.providers["ollama/qwen-beats"]).toEqual({ gestures: true });
  });
});
