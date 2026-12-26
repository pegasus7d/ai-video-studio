/**
 * Casting, scored (ADR 0033): 25 frozen shots over five films. A shot passes when it gets the
 * right animal, or none, and, if one is drawn over it, its picture prompt names nobody. The
 * "before" it prints is the same shots' own pictures: how many would draw the animal twice.
 */
import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { castFilm } from "@shared/cast-subjects.ts";
import { someoneIn } from "@shared/image-prompt-check.ts";
import { chat } from "@shared/ollama.ts";
import { SubjectLibrary } from "@shared/subject-library.ts";
import type { EvalScore } from "@scripts/eval-record.ts";

interface Film { id: string; topic: string; animals: boolean; shots: Array<{ line: string; picture: string; asset: string[] }> }

/** The oracle's reply: the first accepted animal over a plain place. */
const oracle = (film: Film) => JSON.stringify({ shots: film.shots.map((s, i) => ({ line: i + 1, asset: s.asset[0], setting: `a wide empty valley at dawn, soft light, view ${i + 1}` })) });

export async function runCast(o: { caller: "model" | "oracle"; model?: string; log: (line: string) => void }): Promise<EvalScore> {
  const films = JSON.parse(readFileSync("evals/cast/cases.json", "utf8")) as Film[];
  const { assets } = SubjectLibrary.parse(parse(readFileSync("models/blender/assets.yaml", "utf8")));
  const failures: Array<EvalScore["failures"][number]> = [];
  let [total, cast, before, asks] = [0, 0, 0, 0];
  for (const film of films) {
    const shots = await castFilm({ topic: film.topic, animals: film.animals, assets, lines: film.shots.map((s) => s.line), pictures: film.shots.map((s) => s.picture) },
      async (call) => { asks++; return o.caller === "oracle" ? oracle(film) : await chat({ model: o.model ?? "qwen2.5:7b-instruct", ...call }); });
    for (const [i, s] of film.shots.entries()) {
      total++;
      const got = shots[i]?.subject?.asset ?? "none";
      const setting = shots[i]?.setting;
      const named = got === "none" ? undefined : someoneIn(setting ?? s.picture);
      if (got !== "none") { cast++; if (someoneIn(s.picture) !== undefined) before++; }
      const right = s.asset.includes(got);
      o.log(`${right && named === undefined ? "ok  " : "FAIL"} ${film.id} ${i + 1} ${got} ${shots[i]?.subject?.action ?? ""} ${shots[i]?.subject?.travel ?? ""} | ${setting ?? "(own picture)"}`);
      if (!right || named !== undefined) failures.push({ case: `${film.id}-${i + 1}`, kind: right ? "collateral" : "wrong-target", detail: right ? `names ${named}` : `${got}, not ${s.asset.join("/")}` });
    }
  }
  o.log(`cast ${cast} of ${total}; their own pictures named somebody in ${before}; ${asks} calls for ${films.length} films`);
  return { passed: total - failures.length, total, failures };
}
