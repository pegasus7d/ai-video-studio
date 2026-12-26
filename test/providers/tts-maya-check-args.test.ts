import { expect, test } from "bun:test";

/**
 * The inference audit, B1: whisper's defaults condition each window on the last one's text,
 * the documented cause of repetition loops. The sidecar runs here against stand-in modules
 * that record what whisper was asked.
 */
test("Maya's whisper check does not feed one window's text to the next, and skips invented words in silence", () => {
  const py = `
import json, sys, types
seen = {}
def stub(name, **attrs):
    m = types.ModuleType(name)
    for k, v in attrs.items(): setattr(m, k, v)
    sys.modules[name] = m
    return m
class Audio(list):
    def reshape(self, *_): return self
stub("numpy", asarray=lambda a, dtype=None: Audio(a), concatenate=lambda c: Audio(sum(c, [])), float32=None)
stub("mlx"); stub("mlx.core", random=types.SimpleNamespace(seed=lambda s: None)); sys.modules["mlx"].core = sys.modules["mlx.core"]
stub("soundfile", write=lambda *a: None)
stub("mlx_whisper", transcribe=lambda path, **kw: seen.update(kw) or {"segments": []})
sys.path.insert(0, "sidecars")
import mlx_maya
model = types.SimpleNamespace(generate=lambda **kw: [types.SimpleNamespace(audio=[0.0] * 24, sample_rate=24000)])
mlx_maya.handle(model, {"text": "x", "outPath": sys.argv[1] + "/o.wav"})
sys.stderr.write("SEEN" + json.dumps(seen))
`;
  const r = Bun.spawnSync(["python3", "-c", py, process.env["TMPDIR"] ?? "/tmp"]);
  const seen = JSON.parse(r.stderr.toString().split("SEEN")[1] ?? "{}") as Record<string, unknown>;
  expect(seen["condition_on_previous_text"]).toBe(false);
  expect(seen["hallucination_silence_threshold"]).toBe(2);
  expect(seen["word_timestamps"]).toBe(true);
});
