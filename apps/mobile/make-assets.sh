#!/usr/bin/env bash
# Regenerates the app icons and launch screens from the brand SVGs (docs/brand/svg).
# Needs rsvg-convert and ImageMagick (Linux, or Git Bash with both installed).
# Run from apps/mobile after changing the mark; the PNGs it writes are committed.
set -euo pipefail
cd "$(dirname "$0")"
SVG=../../docs/brand/svg
NAVY='#16213A'
RES=android/app/src/main/res
TMP=$(mktemp -d)

# iOS: one 1024 square, no transparency (iOS rounds the corners itself).
rsvg-convert -w 1024 -h 1024 "$SVG/app-icon-fullbleed.svg" | convert - -background "$NAVY" -alpha remove -alpha off \
  ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png

# Android adaptive icon: navy background colour + the mark inside the 66% safe zone.
rsvg-convert -w 1024 -h 1024 "$SVG/mark-dark.svg" > "$TMP/mark.png"
declare -A FG=([mdpi]=108 [hdpi]=162 [xhdpi]=216 [xxhdpi]=324 [xxxhdpi]=432)
declare -A LEGACY=([mdpi]=48 [hdpi]=72 [xhdpi]=96 [xxhdpi]=144 [xxxhdpi]=192)
for d in "${!FG[@]}"; do
  s=${FG[$d]}; m=$(( s * 58 / 100 ))
  convert -size "${s}x${s}" xc:none \( "$TMP/mark.png" -resize "${m}x${m}" \) -gravity center -composite \
    "$RES/mipmap-$d/ic_launcher_foreground.png"
  l=${LEGACY[$d]}
  rsvg-convert -w "$l" -h "$l" "$SVG/app-icon.svg" > "$RES/mipmap-$d/ic_launcher.png"
  rsvg-convert -w "$l" -h "$l" "$SVG/app-icon-fullbleed.svg" | convert - \
    \( -size "${l}x${l}" xc:none -fill white -draw "circle $((l/2)),$((l/2)) $((l/2)),0" \) \
    -compose DstIn -composite "$RES/mipmap-$d/ic_launcher_round.png"
done
cat > "$RES/values/ic_launcher_background.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">$NAVY</color>
</resources>
EOF

# Launch screens: navy with the mark in the middle, at each file's existing size.
splash() { # file
  local size; size=$(identify -format '%wx%h' "$1"); local w=${size%x*} h=${size#*x}
  local m=$(( (w < h ? w : h) * 28 / 100 ))
  convert -size "$size" xc:"$NAVY" \( "$TMP/mark.png" -resize "${m}x${m}" \) -gravity center -composite \
    -alpha off "$1"
}
for f in "$RES"/drawable*/splash.png ios/App/App/Assets.xcassets/Splash.imageset/*.png; do splash "$f"; done

rm -rf "$TMP"
echo "Icons and launch screens written."
