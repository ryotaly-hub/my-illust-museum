#!/usr/bin/env bash
# 質感の素材と書体を museum/blender/textures/ に取得する（出どころは SOURCES.md）
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p textures && cd textures

get() { [ -s "$1" ] || curl -fsSL --retry 3 --max-time 120 -o "$1" "$2"; }

get travertine.zip "https://ambientcg.com/get?file=Travertine009_2K-JPG.zip" &
for map in diff nor_gl rough; do
  get "oak_${map}.jpg" "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/oak_veneer_01/oak_veneer_01_${map}_2k.jpg" &
done
get CormorantGaramond.ttf "https://github.com/google/fonts/raw/main/ofl/cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf" &
wait
[ -s travertine_Color.jpg ] || {
  for map in Color Roughness; do
    unzip -p travertine.zip "Travertine009_2K-JPG_${map}.jpg" > "travertine_${map}.jpg"
  done
}
ls -l
