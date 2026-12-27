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
for map in diff nor_gl rough; do
  get "gravel_${map}.jpg" "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/gravel_floor_02/gravel_floor_02_${map}_1k.jpg" &
done
get sky.hdr "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/kloofendal_48d_partly_cloudy_puresky_4k.hdr" &
get CormorantGaramond.ttf "https://github.com/google/fonts/raw/main/ofl/cormorantgaramond/CormorantGaramond%5Bwght%5D.ttf" &
wait
# みっちゃんの間のアトリエの備品（形と、木・布・鉄の写真）
mkdir -p studio
for name in brown_planks_09 cherry_veneer metal_plate_02 olive_veneer raw_wooden_floor_01 rough_linen; do
  get "studio/${name}_diff.jpg" "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/${name}/${name}_diff_2k.jpg" &
done
for name in can_rusted cardboard_box_01 ceramic_pot ceramic_vase_02 ceramic_vase_04 cleaner_tin_01 marble_bust_01 oil_tin painted_wooden_stool planter_pot_clay plastic_bottle_gallon spray_paint_bottles_02 wooden_bucket_01; do
  mkdir -p "studio/$name"
  # ファイルの一覧は Poly Haven の API から取る
  curl -fsSL --retry 3 --max-time 60 "https://api.polyhaven.com/files/$name" | jq -r --arg n "$name" \
    '.gltf["1k"].gltf | "\($n).gltf\t\(.url)", (.include | to_entries[] | "\(.key)\t\(.value.url)")' |
    while IFS=$'\t' read -r file url; do
      case "$file" in *..*|/*) echo "おかしなファイル名: $file" >&2; exit 1 ;; esac
      mkdir -p "studio/$name/$(dirname "$file")"
      get "studio/$name/$file" "$url"
    done &
done
wait
[ -s travertine_Color.jpg ] || {
  for map in Color Roughness; do
    unzip -p travertine.zip "Travertine009_2K-JPG_${map}.jpg" > "travertine_${map}.jpg"
  done
}
ls -l
