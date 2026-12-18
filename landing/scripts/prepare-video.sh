#!/usr/bin/env bash
# Usage: [CRF=28] [ABR=96k] [POSTER_AT=1] landing/scripts/prepare-video.sh <input.mp4> <name> [height]
#   name:      versioned, e.g. lp1-v1. A new video is a new name (lp1-v2): files are cached for a
#              year as immutable, so reusing a name would serve the old video.
#   height:    1280 (720x1280, default) or e.g. 960 (540x960) for long videos.
#   CRF / ABR: quality; CRF=30 ABR=64k is one step smaller.
#   POSTER_AT: second to take the poster frame from.
# Writes landing/media/<name>.mp4 (H.264), <name>.webm (VP9, dropped if bigger) and <name>.jpg
# (poster). Video goes to the landing-media Storage bucket (mp4/webm are gitignored); the
# poster stays in the repo when < 40 KB. Prints the upload commands and the URLs to paste.
# Example: CRF=30 ABR=64k POSTER_AT=4 landing/scripts/prepare-video.sh ~/Downloads/ad1.mp4 lp1-v1 960
set -euo pipefail

[ $# -ge 2 ] || { echo "usage: $0 <input.mp4> <name> [height]" >&2; exit 1; }
in=$1
name=$2
h=${3:-1280}
w=$(( h * 9 / 16 ))
crf=${CRF:-28}
abr=${ABR:-96k}
out="$(cd "$(dirname "$0")/.." && pwd)/media"
bucket_url='https://imekpzzvylngpoagcdow.supabase.co/storage/v1/object/public/landing-media'
mkdir -p "$out"

# Fit into 9:16, padding if the source isn't exactly 9:16.
scale="scale=$w:$h:force_original_aspect_ratio=decrease,pad=$w:$h:(ow-iw)/2:(oh-ih)/2,setsar=1"

ffmpeg -y -loglevel error -i "$in" -vf "$scale" \
  -c:v libx264 -preset veryfast -crf "$crf" -profile:v main -pix_fmt yuv420p \
  -c:a aac -b:a "$abr" -ac 2 -movflags +faststart "$out/$name.mp4"

ffmpeg -y -loglevel error -i "$in" -vf "$scale" \
  -c:v libvpx-vp9 -crf $(( crf + 8 )) -b:v 0 -row-mt 1 -deadline good -cpu-used 4 \
  -c:a libopus -b:a "$abr" "$out/$name.webm"

# Poster: frame at POSTER_AT (first frame for shorter clips), shrinking until < 40 KB.
for q in 6 9 12 16 20 25 31; do
  ffmpeg -y -loglevel error -ss "${POSTER_AT:-1}" -i "$in" -vf "$scale" -frames:v 1 -q:v "$q" "$out/$name.jpg" 2>/dev/null \
    || ffmpeg -y -loglevel error -i "$in" -vf "$scale" -frames:v 1 -q:v "$q" "$out/$name.jpg"
  [ "$(wc -c < "$out/$name.jpg")" -lt 40960 ] && break
done

# Browsers take the first <source> they can play (webm), so a bigger webm is pure cost.
if [ "$(wc -c < "$out/$name.webm")" -ge "$(wc -c < "$out/$name.mp4")" ]; then
  rm "$out/$name.webm"
  echo "note: VP9 came out bigger than H.264 for this video; dropped $name.webm. Use only the mp4 <source>." >&2
fi

for f in "$out/$name".{mp4,webm,jpg}; do
  [ -f "$f" ] || continue
  printf '%8s KB  %s\n' "$(( $(wc -c < "$f") / 1024 ))" "$f"
done
mp4_kb=$(( $(wc -c < "$out/$name.mp4") / 1024 ))
[ "$mp4_kb" -lt 3072 ] || echo "warning: $name.mp4 is ${mp4_kb} KB (target < 3072). Trim it, pass a smaller height or a higher CRF (e.g. CRF=30 ABR=64k)." >&2

upload() { # <file> <content-type>
  echo "  supabase storage cp --experimental --linked --cache-control 'max-age=31536000, immutable' \\"
  echo "    --content-type $2 landing/media/$1 ss:///landing-media/$1"
}
echo
echo "Upload (from the repo root, after the landing-media bucket migration is pushed):"
upload "$name.mp4" video/mp4
if [ -f "$out/$name.webm" ]; then upload "$name.webm" video/webm; fi
poster="/media/$name.jpg   (commit landing/media/$name.jpg)"
if [ "$(wc -c < "$out/$name.jpg")" -ge 40960 ]; then
  upload "$name.jpg" image/jpeg
  poster="$bucket_url/$name.jpg"
fi
echo
echo "Paste into the page (poster= and the <link rel=preload> share the poster URL):"
echo "  poster: $poster"
if [ -f "$out/$name.webm" ]; then echo "  webm:   $bucket_url/$name.webm"; fi
echo "  mp4:    $bucket_url/$name.mp4"
