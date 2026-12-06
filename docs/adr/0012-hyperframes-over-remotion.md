# 0012 HyperFrames over Remotion
Status: accepted (supersedes 0007)
Decision: Browser-rendered segments (intro, outro, short) use HyperFrames (Apache-2.0, HeyGen) driven by plain HTML compositions in `compositions/`. Remotion is removed.
Why: Remotion's free tier stops at 3-person companies and then prices on total headcount; Apache-2.0 has no cliff. Both drive headless Chrome and encode with FFmpeg, so architecture and RAM cost are identical. Plain HTML/CSS/GSAP is more reliably authored by agents than React against Remotion's timing hooks.
Consequence: One provider file plus compositions; core, pipeline, stages and hybrid untouched. Chromium (~2.5 GB) never coexists with FLUX because the Governor evicts models at stage boundaries. Known escape hatch, NOT built: a Konva or skia-canvas renderer (~200 MB, no browser) behind the same Timeline seam.
