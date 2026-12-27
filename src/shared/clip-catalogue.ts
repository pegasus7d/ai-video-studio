import type { TimelineV2 } from "@core/timeline.ts";

/**
 * A footage film for a model to read (plan 07 §4.4, [OM §B4]): one line per clip and
 * overlay, each led by the stable id every clip op names, with what a person would
 * pick it by — where it plays, which part of its source, its sound, and what is said.
 * A model that can see `clip-0001` never has to guess one.
 */
const s = (ms: number): string => `${(ms / 1000).toFixed(1)}s`;

export function clipCatalogue(t: TimelineV2): string {
  const seg = t.segments[0];
  if (seg === undefined) return "(no clips)";
  const clips = seg.shots.map((shot) => {
    const v = shot.elements[0];
    if (v?.kind !== "video") return `${shot.id}  ${s(shot.startMs)}–${s(shot.startMs + shot.durationMs)} (not a clip)`;
    const src = t.sources?.[v.assetId];
    const outMs = v.inMs + Math.round(v.durationMs * v.rate);
    const said = (src?.words ?? []).filter((w) => w.startMs >= v.inMs && w.startMs < outMs).map((w) => w.word);
    return [
      `${shot.id}  ${s(shot.startMs)}–${s(shot.startMs + shot.durationMs)} (${s(shot.durationMs)})`,
      `${src?.name === undefined ? "" : `"${src.name}" `}${v.assetId} source ${s(v.inMs)}–${s(outMs)}${src === undefined ? "" : ` of ${s(src.durationMs)}`}`,
      v.rate === 1 ? "" : `${v.rate}x`,
      v.keepAudio ? "sound" : src?.hasAudio === false ? "no sound" : "muted",
      shot.transitionIn.kind === "cut" ? "" : `${shot.transitionIn.kind} in`,
      said.length === 0 ? "" : `"${said.slice(0, 12).join(" ")}${said.length > 12 ? " …" : ""}"`,
    ].filter((x) => x !== "").join(" · ");
  });
  const overlays = seg.overlays.map((o) => {
    const under = seg.shots.findLast((sh) => o.startMs >= sh.startMs && o.startMs < sh.startMs + sh.durationMs);
    return `${o.id}  ${s(o.startMs)}–${s(o.startMs + o.durationMs)} · ${o.kind}${o.kind === "video" ? ` ${o.assetId}` : ""}` +
      ` over ${under?.id ?? "?"}`;
  });
  return [...clips, ...overlays].join("\n");
}
