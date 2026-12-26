#!/bin/bash
# blockout.sh <out-dir> [colour|depth]: the jumper's Blender clips cut to prompt.txt's four shots, 175 frames at 24 fps, 352x608,
# for sd-cli's --ref-video. The clips are 16 fps; frames in between are interpolated, since repeats would teach a stutter.
set -euo pipefail
J=${IN:-$HOME/Lab/refs/evidence/jumper-2026-12-26}
K=${2:-colour}
mkdir -p "$1"
mi="minterpolate=fps=24:mi_mode=mci:scd=none"
ffmpeg -v error -y -ss 1.5 -t 2.3 -i "$J/runup-$K.mp4" -ss 1.75 -i "$J/flip-$K.mp4" -i "$J/splash-$K.mp4" -i "$J/react-$K.mp4" -filter_complex "
[0:v]$mi,trim=end_frame=48,setpts=PTS-STARTPTS[a];
[1:v]$mi,tpad=stop=9:stop_mode=clone,trim=end_frame=48,setpts=PTS-STARTPTS[b];
[2:v]setpts=PTS/2.2,$mi,tpad=stop=9:stop_mode=clone,trim=end_frame=41,setpts=PTS-STARTPTS[c];
[3:v]setpts=PTS/1.25,$mi,tpad=stop=9:stop_mode=clone,trim=end_frame=38,setpts=PTS-STARTPTS[d];
[a][b][c][d]concat=n=4,scale=352:608:flags=lanczos" -q:v 2 "$1/%04d.jpg"
[ "$(find "$1" -name '*.jpg' | wc -l)" -eq 175 ] || { echo "not 175 frames" >&2; exit 1; }
