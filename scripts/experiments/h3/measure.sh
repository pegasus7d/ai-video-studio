#!/bin/bash
# From ~/Lab/refs/evidence/colab-quality-2026-12-27, unchanged below.
# measure.sh <clip>...: ffmpeg signalstats YDIF (mean change of luma from the frame before), whole picture and top 12%.
# pulse = the larger of (mean over even frames, mean over odd frames) / the smaller. 1.0 is steady.
ydif() { ffmpeg -v error -i "$1" -vf "$2signalstats,metadata=print:key=lavfi.signalstats.YDIF:file=-" -f null - | sed -n 's/.*YDIF=//p'; }
for f in "$@"; do
  a=$(ydif "$f" "" | awk 'NR>1{if(NR%2){o+=$1;no++}else{e+=$1;ne++}} END{e/=ne;o/=no;printf "pulse %.2f  mean YDIF %.2f (even %.2f, odd %.2f)", (e>o?e/o:o/e), (e*ne+o*no)/(ne+no), e, o}')
  b=$(ydif "$f" "crop=iw:trunc(ih*0.12/2)*2:0:0," | awk 'NR>1{if(NR%2){o+=$1;no++}else{e+=$1;ne++}} END{e/=ne;o/=no;printf "top strip YDIF %.2f, its pulse %.2f", (e*ne+o*no)/(ne+no), (e>o?e/o:o/e)}')
  echo "$(basename "$f"): $a | $b"
done
