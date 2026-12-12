import { describe, expect, test } from "bun:test";
import { writeSections } from "@shared/write-sections.ts";

const base = {
  title: "t", kind: "short", grounding: "", language: "", sources: "", topic: "sky", revise: false,
  report: () => {}, clean: (s: string) => s.trim(),
  sections: [{ heading: "a", covers: ["x"] }],
};
const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ") + ".";

describe("a section that comes out short", () => {
  test("is expanded once to the asked length", async () => {
    const asked: string[] = [];
    const ask = async (_: string, purpose: string) => { asked.push(purpose); return purpose === "expand" ? words(34) : words(22); };
    const [part] = await writeSections({ ...base, words: 35, ask });
    expect(asked).toEqual(["section", "expand"]);
    expect(part!.split(" ").length).toBe(34);
  });
  test("an expansion that runs away is thrown out", async () => {
    const ask = async (_: string, purpose: string) => purpose === "expand" ? words(200) : words(22);
    const [part] = await writeSections({ ...base, words: 35, ask });
    expect(part!.split(" ").length).toBe(22);
  });
  test("a section already long enough costs no extra call", async () => {
    const asked: string[] = [];
    const ask = async (_: string, purpose: string) => { asked.push(purpose); return words(33); };
    await writeSections({ ...base, words: 35, ask });
    expect(asked).toEqual(["section"]);
  });
});
