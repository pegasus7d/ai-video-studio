import { describe, expect, test } from "bun:test";
import { contractProblems } from "@shared/composition/contract.ts";

/**
 * The composition contract, adopted from HyperFrames and checked here.
 *
 * We render the HTML ourselves — their CLI is a different product with a Chrome
 * download and an account — but the contract is the valuable part and it is free.
 * Its rules are what make a frame-by-frame render reproducible: if everything
 * visible is a function of timeline time, seeking to frame 412 twice gives the same
 * pixels. A `Date.now()` or an un-timed element breaks that silently, producing a
 * video that is subtly different every render.
 *
 * Every rule below is a rule we rely on, not the whole of their schema.
 */
const ok = `<!doctype html>
<html><head><script src="vendor/gsap.min.js"></script></head>
<body>
  <div id="root" data-composition-id="main" data-duration="10">
    <section class="clip" data-start="0" data-duration="4"><img src="assets/a.png" /></section>
  </div>
  <script>
    window.__timelines = window.__timelines || {};
    const timeline = gsap.timeline({ paused: true });
    window.__timelines.main = timeline;
  </script>
</body></html>`;

describe("contractProblems", () => {
  test("says nothing about a composition that obeys it", () => {
    expect(contractProblems(ok)).toEqual([]);
  });

  test("catches a script loaded over the network", () => {
    // A CDN makes the render depend on the internet and on whatever that URL
    // serves today. The first version of our builder did exactly this.
    const bad = ok.replace("vendor/gsap.min.js", "https://cdn.jsdelivr.net/npm/gsap/dist/gsap.min.js");
    expect(contractProblems(bad).join()).toMatch(/network|cdn|http/i);
  });

  test("catches a timed element that is not a clip", () => {
    // The caption bug: cues carried data-start and class="cue", and nothing in the
    // contract makes a non-clip appear or disappear — so all 192 would have shown
    // at once, over every shot, for the whole video.
    const bad = ok.replace('class="clip" data-start="0"', 'class="cue" data-start="0"');
    expect(contractProblems(bad).join()).toMatch(/clip/i);
  });

  test("catches a clip with no duration", () => {
    const bad = ok.replace(' data-duration="4"', "");
    expect(contractProblems(bad).join()).toMatch(/duration/i);
  });

  test("catches a timeline that is not paused", () => {
    // An unpaused timeline plays in real time while the renderer seeks it, which
    // is how a render comes out different every time.
    const bad = ok.replace("gsap.timeline({ paused: true })", "gsap.timeline()");
    expect(contractProblems(bad).join()).toMatch(/paused/i);
  });

  test("catches a timeline that is never registered", () => {
    const bad = ok.replace("window.__timelines.main = timeline;", "");
    expect(contractProblems(bad).join()).toMatch(/__timelines/);
  });

  test("catches the clock, the dice and the timer", () => {
    for (const sin of ["Date.now()", "Math.random()", "setTimeout(f, 1)", "setInterval(f, 1)"]) {
      const bad = ok.replace("const timeline", `${sin}; const timeline`);
      expect(contractProblems(bad).length).toBeGreaterThan(0);
    }
  });

  test("catches an infinite repeat, which has no value at a given time", () => {
    const bad = ok.replace("paused: true", "paused: true, repeat: -1");
    expect(contractProblems(bad).join()).toMatch(/repeat/i);
  });

  test("catches an absolute asset path, which will not resolve from a file URL", () => {
    const bad = ok.replace('src="assets/a.png"', 'src="/assets/a.png"');
    expect(contractProblems(bad).join()).toMatch(/absolute|leading/i);
  });

  test("names the rule, not just that something is wrong", () => {
    const bad = ok.replace("paused: true", "");
    expect(contractProblems(bad)[0]?.length).toBeGreaterThan(30);
  });
});
