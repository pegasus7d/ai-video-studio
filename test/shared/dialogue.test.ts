import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dialogueParts, dialogueShots, type DialogueScript, scriptProblem } from "@shared/dialogue.ts";
import { loadSeries, voiceOf } from "@shared/series.ts";

/** Characters who talk to each other (ADR 0044): scenes of shots, one character and at most one line in each. */
const series = loadSeries("juno-and-pim");
const shot = (who: string, line: string, over: object = {}) => ({
  who, line, opens: `${who} stands on the platform`, action: `${who} grins`, ends: `${who} stands still`, camera: "medium close-up", sounds: "quiet room", ...over,
});
const script = (...shots: ReturnType<typeof shot>[]): DialogueScript => ({ scenes: [{ place: "play-park", shots }] });
const talk = script(shot("Juno", "Pim, watch this!"), shot("Pim", "Please be careful."), shot("Juno", "", { opens: "Juno sits" }));

describe("a dialogue script", () => {
  test("is right when every shot has one known character, and a line or none", () => {
    expect(scriptProblem(series, talk, 8)).toBeUndefined();
  });
  test("is asked for again with what is wrong and where", () => {
    expect(scriptProblem(series, script(shot("Ana", "Hi.")), 8)).toContain("scene 1, shot 1: Ana");
    expect(scriptProblem(series, { scenes: [{ ...talk.scenes[0]!, place: "moon" }] }, 8)).toContain("moon");
    expect(scriptProblem(series, script(shot("Juno", "Hi."), shot("Pim", "Hi.", { ends: " " })), 8)).toContain('scene 1, shot 2: "ends" is empty');
    expect(scriptProblem(series, script(shot("Juno", "word ".repeat(21))), 8)).toContain("20 words");
    expect(scriptProblem(series, script(shot("Juno", "Juno: Hi. Pim: Hello.")), 8)).toContain("two speakers");
    expect(scriptProblem(series, script(shot("Juno", "")), 8)).toContain("nobody says anything");
    expect(scriptProblem(series, talk, 2)).toContain("at most 2");
    expect(scriptProblem(series, { scenes: [] }, 8)).toContain("no shots");
  });
});

describe("how a line is said (ADR 0053)", () => {
  const [angry, plain, silent] = dialogueShots(series, script(
    shot("Juno", "Stop that!", { emotion: "angry", intensity: 3, sound: "gasp" }), shot("Pim", "All right.", { emotion: "none", intensity: 2, sound: "none" }), shot("Juno", "", { emotion: "sad", intensity: 2 })));
  test("goes with the line to its voice, and is seen on the face", () => {
    expect(angry!.feeling).toEqual({ emotion: "angry", intensity: 3, sound: "gasp" });
    expect(angry!.prompt).toContain("While speaking, <Subject 1> is angry");
  });
  test("a line with no feeling is the shot it always was, and a shot nobody speaks in has none", () => {
    expect(plain).toEqual(dialogueShots(series, script(shot("Juno", "x"), shot("Pim", "All right.")))[1]!);
    expect(silent!.feeling).toBeUndefined();
  });
});

describe("its shots", () => {
  const [juno, pim, silent] = dialogueShots(series, talk);
  test("each has its speaker's picture and the scene's place, the same one every time", () => {
    const names = [juno, pim, silent].map((s) => s!.refs.map((r) => r.split("/").at(-1)));
    expect(names).toEqual([["juno.jpg", "play-park.jpg"], ["pim.jpg", "play-park.jpg"], ["juno.jpg", "play-park.jpg"]]);
  });
  test("the line is said once, by the one in the picture, in the voice of the recording", () => {
    expect(juno).toMatchObject({ text: "Pim, watch this!", voice: voiceOf(series, "Juno") });
    expect(juno!.prompt).toContain("<Audio 1> is the recorded voice of <Subject 1> (S1), one short English line.");
    expect(juno!.prompt.match(/<d>\[English\] Pim, watch this!<\/d>/gu)).toHaveLength(1);
    expect(juno!.prompt).toContain("No other dialogue.");
    expect(juno!.prompt).not.toContain("No dialogue.");
    expect(pim!.voice).toBe(voiceOf(series, "Pim"));
  });
  test("a shot without a line has a closed mouth and no recording; its text says what is seen", () => {
    expect(silent!.voice).toBeUndefined();
    expect(silent!.prompt).toContain("No dialogue.");
    expect(silent!.prompt).not.toContain("<Audio 1>");
    expect(silent!.text).toBe("The girl grins in an indoor soft-play hall");
  });
  test("two who talk look at each other: one to the right, the other to the left, all scene long", () => {
    expect(juno!.prompt).toContain("past the camera to the right");
    expect(pim!.prompt).toContain("past the camera to the left");
    expect(silent!.prompt).toContain("past the camera to the right");
  });
  test("somebody named who is not in the shot is out of the picture, not a name H3 does not know", () => {
    const [s] = dialogueShots(series, script(shot("Juno", "Pim, look!", { action: "Juno waves at Pim" })));
    expect(s!.refs).toHaveLength(2);
    expect(s!.prompt).toContain("<Subject 1> waves at somebody out of the picture");
    expect(s!.prompt.replace(/<d>.*?<\/d>/u, "")).not.toContain("Pim");
    expect(s!.prompt).toContain("Nobody else is in the picture.");
  });
  test("a character's next shot in the scene opens where their last one ended; a new scene does not", () => {
    expect(silent!.prompt).toContain("It continues the shot before and opens with this: <Subject 1> stands still.");
    const again = dialogueShots(series, { scenes: [...talk.scenes, ...talk.scenes] });
    expect(again[3]!.prompt).toContain("The shot opens with this: <Subject 1> stands on the platform.");
  });
});

describe("a Hindi film", () => {
  test("two who talk have two voices, each its own from the bible", () => {
    const [juno, pim] = dialogueShots(series, script(shot("Juno", "चिंता मत करो।"), shot("Pim", "यह बहुत ऊँचा है।")), "hi");
    expect(juno!.voice).toBe(voiceOf(series, "Juno", "hi"));
    expect(pim!.voice).toBe(voiceOf(series, "Pim", "hi"));
    expect(juno!.voice).not.toBe(pim!.voice);
    expect([juno!.voice, pim!.voice]).not.toContain("Ritvik");
  });
});

describe("a character's voice", () => {
  test("Juno and Pim each have their own", () => {
    expect(voiceOf(series, "Juno")).toMatch(/^[ab][fm]_[a-z]+$/u);
    expect(voiceOf(series, "Pim")).not.toBe(voiceOf(series, "Juno"));
  });
  const bible = (change: (yaml: string) => string) => {
    const dir = mkdtempSync(join(tmpdir(), "voices-"));
    mkdirSync(join(dir, "s"));
    for (const f of ["juno.jpg", "pim.jpg", "play-park.jpg"]) writeFileSync(join(dir, "s", f), "x");
    writeFileSync(join(dir, "s/series.yaml"), change(readFileSync("series/juno-and-pim/series.yaml", "utf8")));
    return loadSeries("s", dir);
  };
  test("a bible without voices still loads; the one who has to speak is named", () => {
    const mute = bible((y) => y.replaceAll(/^ {4}voice:.*\n/gmu, ""));
    expect(() => voiceOf(mute, "Pim")).toThrow("Pim has no voice");
  });
  const junoSpeaks = (voice: string) => bible((y) => y.replace(/voice: .*/u, `voice: ${voice}`));
  test("a voice neither Kokoro nor Maya has is refused when the bible is read", () => {
    expect(() => junoSpeaks("Morgan")).toThrow("Morgan");
    expect(() => junoSpeaks("{ en: af_bella, hi: vasant }")).toThrow("vasant"); // Maya's names are written as its card has them
    expect(() => junoSpeaks("{ en: af_bella, hi: Kayal }")).toThrow("Kayal"); // Maya's one voice with no Hindi in its training
  });
  test("a voice under a language it does not speak is refused", () => {
    expect(() => junoSpeaks("{ en: Vasant }")).toThrow("Vasant");
    expect(() => junoSpeaks("{ hi: af_bella }")).toThrow("af_bella");
  });
  test("one voice is for the language it speaks; Maya's and Kokoro's Hindi ones both do", () => {
    expect(voiceOf(junoSpeaks("Vasant"), "Juno", "hi")).toBe("Vasant");
    expect(voiceOf(junoSpeaks("hf_beta"), "Juno", "hi")).toBe("hf_beta");
    expect(() => voiceOf(junoSpeaks("Vasant"), "Juno", "en")).toThrow("Juno has no voice");
  });
  test("a character with a voice for each language speaks the film's", () => {
    const s = junoSpeaks("{ en: af_bella, hi: Ahana }");
    expect([voiceOf(s, "Juno", "en"), voiceOf(s, "Juno", "hi")]).toEqual(["af_bella", "Ahana"]);
  });
  test("in Hindi a character without a Hindi voice is Ritvik", () => {
    expect(voiceOf(junoSpeaks("af_bella"), "Juno", "hi")).toBe("Ritvik");
  });
});

describe("a long film's parts", () => {
  const story = "They arrive.\n\nThey climb.\n \nThey jump.";
  test("a short film is one part, however its story is laid out", () => {
    expect(dialogueParts(story, 8)).toEqual([{ story, shots: 8 }]);
  });
  test("a long one is a part for each paragraph, the shots shared out", () => {
    expect(dialogueParts(story, 50)).toEqual([{ story: "They arrive.", shots: 16 }, { story: "They climb.", shots: 16 }, { story: "They jump.", shots: 16 }]);
  });
  test("a story with too few paragraphs for its shots says how many it needs", () => {
    expect(() => dialogueParts(story, 200)).toThrow("at least 10 paragraphs");
  });
});
