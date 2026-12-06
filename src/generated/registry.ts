/**
 * GENERATED BARREL — do not hand-edit once `bun run gen:registry` exists (ADR 0003).
 *
 * Phase 0 writes it by hand; the generator's first test is reproducing this file
 * byte-for-byte. A runtime glob was rejected: it cannot survive `bun build --compile`
 * and it hides registration in behaviour rather than in a diff.
 *
 * `src/core/registry.ts` is the only module permitted to import this one.
 */
import type { Stage } from "@core/stage.ts";
import type { StageKind } from "@core/stage-kinds.ts";

import scriptStage from "@stages/script/stage.ts";
import beatsStage from "@stages/beats/stage.ts";
import ttsStage from "@stages/tts/stage.ts";
import sttStage from "@stages/stt/stage.ts";
import imageStage from "@stages/image/stage.ts";
import composeStage from "@stages/compose/stage.ts";
import renderStage from "@stages/render/stage.ts";

import scriptFixture from "@providers/script/fixture.ts";
import beatsNaive from "@providers/beats/naive.ts";
import ttsMock from "@providers/tts/mock.ts";
import ttsMlxKokoro from "@providers/tts/mlx-kokoro.ts";
import sttMock from "@providers/stt/mock.ts";
import sttMlxWhisper from "@providers/stt/mlx-whisper.ts";
import imageMock from "@providers/image/mock.ts";
import imageMlxFlux2Klein from "@providers/image/mlx-flux2-klein.ts";
import renderFfmpegKenburns from "@providers/render/ffmpeg-kenburns.ts";
import renderMock from "@providers/render/mock.ts";

export const STAGES: ReadonlyArray<Stage<StageKind>> = [
  scriptStage,
  beatsStage,
  ttsStage,
  sttStage,
  imageStage,
  composeStage,
  renderStage,
];

export const PROVIDERS = [
  scriptFixture,
  beatsNaive,
  ttsMock,
  ttsMlxKokoro,
  sttMock,
  sttMlxWhisper,
  imageMock,
  imageMlxFlux2Klein,
  renderFfmpegKenburns,
  renderMock,
] as const;

/** The heterogeneous union the registry actually holds. Narrowed in core/registry.ts. */
export type AnyProvider = (typeof PROVIDERS)[number];
