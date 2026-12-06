# 0007 Remotion runs as a subprocess, not in-process
Status: superseded-by 0012
Decision: Remotion renders intro/outro/short segments from a separate Node package invoked by subprocess.
Why: `@remotion/renderer` targets Node and bundles Chromium; Bun compatibility was unproven and the dependency is heavy.
Consequence: Superseded — the renderer is now HyperFrames. See ADR 0012.
