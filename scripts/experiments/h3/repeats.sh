#!/bin/bash
# repeats.sh <clip>...: frames that nearly repeat the one before while both neighbours move (YDIF under 0.35 of the
# smaller neighbour), and the spacing between them. A steady clip has close to none.
for f in "$@"; do
  ffmpeg -v error -i "$f" -an -vf "scale=352:-2,signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-" -f null - | sed -n 's/.*YDIF=//p' |
    awk -v f="$(basename "$f")" '{a[NR]=$1} END{for(i=3;i<NR;i++){m=(a[i-1]<a[i+1]?a[i-1]:a[i+1]); if(m>1&&a[i]<.35*m){n++; if(l)g[i-l]++; l=i; s=s" "i-1}} printf "%s: %d of %d frames nearly repeat;",f,n,NR; for(k in g) printf " gap %d x%d",k,g[k]; print " | frames" s}'
done
