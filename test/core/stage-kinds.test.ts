import { describe, expect, test } from "bun:test";
import type { StageIn, StageKind, StageOut } from "@core/stage-kinds.ts";

// Importing a stage's schema is what registers its kind. These imports ARE the test:
// `src/core/stage-kinds.ts` stays an empty interface and is never edited.
import "@stages/script/schema.ts";
import "@stages/beats/schema.ts";
import "@stages/tts/schema.ts";
import "@stages/stt/schema.ts";
import "@stages/image/schema.ts";
import "@stages/compose/schema.ts";
import "@stages/render/schema.ts";
import "@stages/video/schema.ts";
import "@stages/upscale/schema.ts";
import "@stages/check/schema.ts";
import "@stages/sfx/schema.ts";
import "@stages/workflow/schema.ts";
import "@stages/finish/schema.ts";
import "@stages/judge/schema.ts";
import "@stages/motion/schema.ts";
import "@stages/camera/schema.ts";
import "@stages/matte/schema.ts";
import "@stages/landmarks/schema.ts";
import "@stages/shots/schema.ts";
import "@stages/transcribe/schema.ts";
import "@stages/ingest/schema.ts";
import "@stages/lipsync/schema.ts";
import "@stages/music/schema.ts";

type Expected =
  | "script" | "beats" | "tts" | "stt" | "image"
  | "compose" | "render" | "video" | "upscale" | "music" | "ingest" | "transcribe" | "lipsync"
  | "shots" | "landmarks" | "matte" | "camera" | "motion" | "judge" | "finish" | "workflow" | "sfx" | "check";

/** Compile-time equality. A missing augmentation makes `bun run typecheck` fail. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const KINDS_MATCH: Equals<StageKind, Expected> = true;

// Each kind resolves to its own IO types, which is what makes `route("tts")` typed.
const TTS_IN_IS_TEXT: Equals<StageIn<"tts">, {
  text: string; voice?: string | undefined; style?: string | undefined; intensity?: number | undefined; sound?: "laugh" | "gasp" | "sigh" | undefined; take?: number | undefined; keys?: string[] | undefined;
  emotion?: "laughing" | "angry" | "whispering" | "scared" | "sad" | "happy" | "screaming" | undefined;
}> = true;
const STT_OUT_HAS_WORDS: Equals<
  StageOut<"stt">,
  { words: { word: string; startMs: number; endMs: number }[] }
> = true;

describe("the open stage set", () => {
  test("every stage augments StageKinds from its own file", () => {
    expect(KINDS_MATCH).toBe(true);
  });

  test("each kind resolves to its own in/out types", () => {
    expect(TTS_IN_IS_TEXT && STT_OUT_HAS_WORDS).toBe(true);
  });
});
