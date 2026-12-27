#!/bin/bash
# Which clip is on screen when, read from the FILE, and whether the first one's voice is whole.
#   scripts/check-order.sh <film.mp4> <clip that should be first> <the next> ...
set -euo pipefail
[ $# -ge 3 ] || { sed -n 2,3p "$0"; exit 2; }
exec python3 -I - "$@" <<'P'
import array, subprocess, sys
W, H, FPS = 48, 48, 4
film, *clips = sys.argv[1:]
def run(*a): return subprocess.run(["ffmpeg", "-v", "error", *a], capture_output=True, check=True).stdout
def dims(f):
    o = subprocess.run(["ffprobe","-v","error","-select_streams","v:0","-show_entries","stream=width,height","-of","csv=p=0",f],capture_output=True,text=True,check=True).stdout
    return tuple(map(int, o.strip().split("\n")[0].strip(",").split(",")))
def frames(f, shape):
    w, h = shape  # the film cut to where a clip of this shape is drawn: whole, centred
    raw = run("-i", f, "-an", "-vf", f"crop='min(iw,ih*{w}/{h})':'min(ih,iw*{h}/{w})',fps={FPS},scale={W}:{H},format=gray", "-f", "rawvideo", "-")
    n = W * H; return [raw[i:i+n] for i in range(0, len(raw) - n + 1, n)]
diff = lambda a, b: sum(abs(x - y) for x, y in zip(a, b)) / len(a)
bad = False
def say(ok, what):
    global bad; bad |= not ok; print(("ok    " if ok else "FAIL  ") + what)
print("film  ", film)
best = []  # per clip, per film frame: how far its nearest frame is
for c in clips:
    own = frames(c, dims(c)); best.append([min(diff(f, o) for o in own) for f in frames(film, dims(c))])
n = min(map(len, best)); seq = [min(range(len(clips)), key=lambda i: best[i][k]) for k in range(n)]
seen = [s for k, s in enumerate(seq) if k == 0 or s != seq[k-1]]
name = lambda i: clips[i].split("/")[-1]
runs = ", then ".join(f"{name(s)} from {next(k for k in range(n) if seq[k] == s)/FPS:.2f} s" for s in seen)
say(seen == list(range(len(clips))), f"on screen: {runs}")
worst = max(best[s][k] for k, s in enumerate(seq)); other = min(best[i][k] for k, s in enumerate(seq) for i in range(len(clips)) if i != s)
say(worst < other, f"each frame is that clip's own: at most {worst:.1f} levels off it, at least {other:.1f} off the others")
def env(f):
    a = array.array("h"); raw = run("-i", f, "-vn", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"); a.frombytes(raw[:len(raw)//2*2])
    return [sum(map(abs, a[i:i+8])) / 8 for i in range(0, len(a) - 8, 8)]  # 1 ms steps
def corr(x, y):
    mx, my = sum(x)/len(x), sum(y)/len(y); d = (sum((a-mx)**2 for a in x) * sum((b-my)**2 for b in y)) ** .5
    return sum((a-mx)*(b-my) for a, b in zip(x, y)) / d if d else -1
e, f = env(clips[0]), env(film)
# Where the first clip's film part sits in its source, then where its voice begins there.
at = max(range(0, len(e) - 900, 5), key=lambda i: corr(e[i:i+900], f[200:1100])) - 200
loud = max(e) * .05; start = next((i for i in range(len(e)) if min(sum(e[i+k:i+k+20])/20 for k in (0, 40, 80)) > loud and i > at - 400), 0)
say(at <= start, f"its voice is whole: it begins {start/1000:.2f} s into the clip, and the film plays the clip from {at/1000:.2f} s")
print("FAILED" if bad else "PASS"); sys.exit(bad)
P
