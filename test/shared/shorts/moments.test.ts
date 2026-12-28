import { describe, expect, test } from "bun:test";
import { planScenes, sceneLines } from "@shared/channel/plan-tables.ts";
import { readPublishText, readTime, sayTime, textProblems, withChapters } from "@shared/channel/publish-text.ts";
import { cutOnGap, findLine, type Heard, planShorts, wordGaps } from "@shared/shorts/moments.ts";
import { lengthOf } from "@shared/shorts/shorts-file.ts";

/** Which moments a Short is made of, and that none of them starts or stops inside a word. */
const say = (fromS: number, line: string, each = 0.4): Heard[] => line.split(" ").map((word, i) => ({ word, startMs: Math.round((fromS + i * each) * 1000), endMs: Math.round((fromS + (i + 1) * each) * 1000) }));
const words = [
  ...say(3, "रुक गहने उतार"), ...say(8, "लौटते समय सारे गहने दे दूँगी"),
  ...say(32, "अरे राजा फिर आ गया"), ...say(40, "हा हा हा हा"), ...say(50, "इतनी जल्दी नहीं राजा"), ...say(66, "अरे धीरे राजा धीरे"), ...say(75, "चुप रह चल"),
  ...say(92, "रुक गहने उतार"), ...say(100, "लौटते समय सारे गहने दे दूँगी"), ...say(118, "ये मेरा वचन है"), ...say(127, "जा मैं यहीं बैठा हूँ"), ...say(140, "अब तक कोई नहीं"),
  ...say(152, "अब बता राजा सबसे बड़ा कौन"), ...say(160, "बोल राजा बोल"), ...say(168, "सबसे बड़ा वो चोर है"), ...say(180, "तू बोल पड़ा राजा"),
  ...say(201, "तुम्हारा जवाब क्या है"), ...say(206, "कमेंट में बताओ"),
];
const chapters = [[0, "रुक!"], [18, "विक्रम और बेताल"], [30, "पेड़ पर बेताल"], [90, "चोर"], [150, "बेताल की पहेली"], [200, "तुम्हारा जवाब?"]].map(([s, name]) => ({ atMs: Number(s) * 1000, name: String(name) }));
const PLAN = `| # | Time | Scene | Who | What happens | Mood / pace |
|---|---|---|---|---|---|
| 0 | 0:00 | **Hook** | thief | A blade. | tense |
| 1 | 0:18 | **Intro** | — | — | grand |
| 2 | 0:30 | **The tree** | Vikram, Betaal | He laughs. Banter. | spooky-fun, quick |
| 3 | 1:30 | **The thief** | thief | The hook in full | tense |
| 4 | 2:30 | **The riddle** | Betaal | Who is greatest? | witty |
| 5 | 3:20 | **Your answer** | Betaal | To the camera | playful |
`;
const RIDDLE = `| # | Kind | Voice | Line |
|---|---|---|---|
| 01 | TALK | Bob happy 2 | अब बता राजा, सबसे बड़ा कौन? |
| 02 | STILL |  |  |
| 03 | TALK | Bob laughing 1 | बोल राजा, बोल! |
| 04 | TALK | Arjun angry 2 | सबसे बड़ा… वो चोर है! |
`;
const film = { durationMs: 215_000, title: "विक्रम और बेताल | आधी रात का वचन", chapters, plan: planScenes(PLAN, (n) => (n === 4 ? sceneLines(RIDDLE) : [])), words };
const inWord = (s: number): boolean => words.some((w) => s * 1000 > w.startMs && s * 1000 < w.endMs);

describe("the three moments", () => {
  const plan = planShorts(film), by = (id: string) => plan.find((s) => s.id === id)!;
  test("the hook is the later scene its words are heard again in, not the opening", () => {
    expect(by("hook").parts).toHaveLength(1);
    expect(by("hook").parts[0]!.from).toBeCloseTo(91.6, 1);
    expect(lengthOf(by("hook"))).toBeWithin(30, 40.01);
    expect(by("hook").note).toBeUndefined();
  });
  test("the riddle stops before somebody else answers it, then asks the viewer", () => {
    const [ask, you] = by("riddle").parts;
    expect(ask!.from).toBeCloseTo(151.6, 1);
    expect(ask!.to).toBeWithin(161.2, 168);
    expect(you!.from).toBeGreaterThanOrEqual(200);
    expect(by("riddle").title).toBe("बेताल की पहेली:\nसबसे बड़ा कौन?");
  });
  test("an answer that cannot be heard is said, not guessed", () => {
    const deaf = planShorts({ ...film, plan: planScenes(PLAN, () => []) }).find((s) => s.id === "riddle")!;
    expect(deaf.note).toContain("must stop before it");
    expect(deaf.parts[0]!.to).toBeLessThan(172.1);
  });
  test("the funny one is the scene the plan is merriest about, and ends with the series' name", () => {
    expect(by("funny").parts[0]!.from).toBeWithin(30, 32);
    expect(by("funny").end).toBe("हर हफ़्ते एक नई कहानी\nविक्रम और बेताल");
  });
  test("no edge is inside a word, and each is under a minute", () => {
    for (const s of plan) { expect(lengthOf(s)).toBeLessThan(60); for (const p of s.parts) { expect(inWord(p.from)).toBe(false); expect(inWord(p.to)).toBe(false); } }
  });
});

describe("cutting between words", () => {
  const gaps = wordGaps([...say(1, "एक दो"), ...say(3, "तीन")], 5000);
  test("the gaps, and the ends of the film", () => { expect(gaps).toEqual([{ fromMs: 0, toMs: 1000 }, { fromMs: 1800, toMs: 3000 }, { fromMs: 3400, toMs: 5000 }]); });
  test("a time in a gap stays; one in a word goes to the nearest gap", () => {
    expect(cutOnGap(2500, gaps)).toBe(2500);
    expect(cutOnGap(1700, gaps)).toBe(2200);
    expect(cutOnGap(1100, gaps)).toBe(600);
  });
  test("a line is found as Whisper misspells it, and not where it is not", () => {
    const heard = [...say(1, "राजा रुको"), ...say(3, "पती जिसने जाने दीया")];
    expect(findLine("पति, जिसने जाने दिया?", heard)?.fromMs).toBe(3000);
    expect(findLine("कमेंट में बताओ", heard)).toBeUndefined();
  });
});

describe("the words for YouTube", () => {
  const md = "# YouTube\n\n## Title\nA | B\n\n## Description\nOne.\n\nTwo.\n\n## Chapters (paste at the end)\n00:00 Start\n1:05 Next\n1:02:03 Late\n\n## Tags\na b, c\n\n## Sounds\n- not sent\n";
  test("each heading, and nothing under the others", () => {
    const t = readPublishText(md);
    expect([t.title, t.tags, t.chapters.map((c) => c.atMs)]).toEqual(["A | B", ["a b", "c"], [0, 65_000, 3_723_000]]);
    expect(withChapters(t)).toBe("One.\n\nTwo.\n\n00:00 Start\n01:05 Next\n1:02:03 Late");
  });
  test("times, both ways", () => { expect([readTime("4:32.5"), readTime("90"), readTime("4:xx"), sayTime(272_500)]).toEqual([272_500, 90_000, undefined, "04:32"]); });
  test("what YouTube refuses is said first", () => {
    expect(textProblems({ title: "ब".repeat(101), description: "a > b", tags: ["x".repeat(501)] })).toHaveLength(3);
    expect(textProblems({ title: "ok", description: "", tags: [], chapters: [{ atMs: 0, name: "a" }, { atMs: 5000, name: "b" }, { atMs: 60_000, name: "c" }] })[0]).toContain("chapters will not show");
  });
});
