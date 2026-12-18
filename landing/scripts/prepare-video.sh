#!/usr/bin/env bash
# Usage: landing/scripts/prepare-video.sh <input.mp4> <name>
# Writes landing/media/<name>.mp4 (H.264), <name>.webm (VP9) and <name>.jpg (poster).
# Example: landing/scripts/prepare-video.sh ~/Downloads/ad1-final.mp4 lp1
set -euo pipefail

[ $# -eq 2 ] || { echo "usage: $0 <input.mp4> <name>" >&2; exit 1; }
in=$1
name=$2
out="$(cd "$(dirname "$0")/.." && pwd)/media"
mkdir -p "$out"

# Fit into 720x1280 (9:16), padding if the source isn't exactly 9:16.
scale='scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1'

ffmpeg -y -loglevel error -i "$in" -vf "$scale" \
  -c:v libx264 -preset veryfast -crf 28 -profile:v main -pix_fmt yuv420p \
  -c:a aac -b:a 96k -ac 2 -movflags +faststart "$out/$name.mp4"

ffmpeg -y -loglevel error -i "$in" -vf "$scale" \
  -c:v libvpx-vp9 -crf 36 -b:v 0 -row-mt 1 -deadline good -cpu-used 4 \
  -c:a libopus -b:a 96k "$out/$name.webm"

# Poster: frame at 1s (or the first frame for clips shorter than that), shrinking until < 40 KB.
for q in 6 9 12 16 20 25 31; do
  ffmpeg -y -loglevel error -ss 1 -i "$in" -vf "$scale" -frames:v 1 -q:v "$q" "$out/$name.jpg" 2>/dev/null \
    || ffmpeg -y -loglevel error -i "$in" -vf "$scale" -frames:v 1 -q:v "$q" "$out/$name.jpg"
  [ "$(wc -c < "$out/$name.jpg")" -lt 40960 ] && break
done

for f in "$out/$name".{mp4,webm,jpg}; do
  printf '%8s KB  %s\n' "$(( $(wc -c < "$f") / 1024 ))" "$f"
done
mp4_kb=$(( $(wc -c < "$out/$name.mp4") / 1024 ))
[ "$mp4_kb" -lt 3072 ] || echo "warning: $name.mp4 is ${mp4_kb} KB (target < 3072). Trim it or raise -crf." >&2
