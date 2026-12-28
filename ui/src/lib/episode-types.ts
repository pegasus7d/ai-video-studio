/** Mirrors `GET /api/episodes/:id` (src/api/episodes.ts). */
export interface EpisodeShotView {
  id: string; kind: "TALK" | "ACT" | "STILL"; picture: string; moves: string;
  voice?: string; emotion?: string; intensity?: number; line?: string; keys: string[]; seconds?: number; take?: number; sounds: string[];
}
export interface EpisodeFinding { level: "wrong" | "look"; atMs: number; shot?: number; what: string }
export interface EpisodeSceneView {
  n: number; name: string; part: string; place: string; mood: string; shots: EpisodeShotView[];
  state: "made" | "failed" | "changed" | "not made"; making: boolean; runId?: string; cost: string;
  problems: Array<{ level: "stop" | "look"; shot?: string; what: string }>;
  film?: { videoPath: string; durationMs: number; lufs: number; findings: EpisodeFinding[]; sheetPath?: string };
}
export interface EpisodeView {
  id: string; title: string; next?: number; scenes: EpisodeSceneView[];
  pictures: Record<string, { hash: string; approved: boolean }>;
  voices: Array<{ id: string; name: string; says: string }>; emotions: string[];
  joining: boolean; joinError?: string;
  joined?: { videoPath: string; durationMs: number; lufs: number; peakDb: number; findings: string[]; parts: Array<{ name: string; atMs: number }> };
}
