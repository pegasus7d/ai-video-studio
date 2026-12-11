import { describe, expect, test, afterEach } from "bun:test";
import { eraFor, readEra } from "@shared/era.ts";

/**
 * Working out what period a film is set in, from its topic.
 *
 * The gap this closes was measured: "How a Roman aqueduct carried water" produced
 * men in hard hats, because the era lived in the topic and never reached the image.
 * Setting it by hand fixed that film and left the next one to whoever remembers.
 *
 * Most films have no period, and saying so is the important half — a documentary
 * about the deep sea given "Victorian" would be worse than one given nothing.
 */
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

const says = (content: unknown): void => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ message: { content: JSON.stringify(content) } }))
  ) as unknown as typeof fetch;
};

describe("reading the answer", () => {
  test("a period comes through as written", () => {
    expect(readEra({ era: "Roman imperial, first century" }))
      .toBe("Roman imperial, first century");
  });

  test("a film with no period is empty, not a guess", () => {
    expect(readEra({ era: "" })).toBe("");
    expect(readEra({ era: "none" })).toBe("");
    expect(readEra({ era: "present day" })).toBe("");
    expect(readEra({ era: "contemporary" })).toBe("");
  });

  test("an answer longer than a phrase is refused — this is a label, not prose", () => {
    const essay = "The film is set during the Roman imperial period, which began when ";
    expect(readEra({ era: essay.repeat(2) })).toBe("");
  });

  test("rubbish is empty rather than thrown", () => {
    expect(readEra(null)).toBe("");
    expect(readEra({})).toBe("");
    expect(readEra({ era: 7 })).toBe("");
  });
});

describe("asking", () => {
  test("a historical topic gets its period", async () => {
    says({ era: "Roman imperial, first century" });
    expect(await eraFor("How a Roman aqueduct carried water", "m"))
      .toBe("Roman imperial, first century");
  });

  test("a timeless topic gets nothing, which is the right answer", async () => {
    says({ era: "" });
    expect(await eraFor("How a lighthouse works", "m")).toBe("");
  });

  test("a daemon that is down yields no era rather than failing the run", async () => {
    // A film with no period is today's behaviour. A run that dies because a nicety
    // was unavailable would be a worse trade than the thing it was buying.
    globalThis.fetch = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    expect(await eraFor("anything", "m")).toBe("");
  });

  test("an empty topic is not asked about at all", async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response(JSON.stringify({ message: { content: "{}" } }));
    }) as unknown as typeof fetch;
    expect(await eraFor("   ", "m")).toBe("");
    expect(called).toBe(false);
  });
});
