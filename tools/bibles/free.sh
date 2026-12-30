#!/bin/bash
# A folder with the Bibles of data/bibles and free ones from eBible.org, as files that the core reads:
#   TSI  Alkitab Terjemahan Sederhana Indonesia, 48 books, CC BY-SA, Albata and Pioneer Bible Translators
#   AGS  Alkitab Gratis untuk Semua, New Testament, CC BY-SA, Jonathan Gallagher
#   BSB  Berean Standard Bible, 66 books, public domain
# The checks run with them, and the verse service of myPlan has TSI and BSB. The installers hold only data/bibles.
#   tools/bibles/free.sh <folder> [TSI] [AGS] [BSB]      (all three without a name)
set -euo pipefail
mkdir -p "${1:?folder}"; out=$(readlink -f "$1"); shift
[[ $# -gt 0 ]] || set -- TSI AGS BSB
cd "$(dirname "$0")/../.."
cache=${XDG_CACHE_HOME:-$HOME/.cache}/mypresenter-bibles; mkdir -p "$cache"
cp data/bibles/{KJV,CUVS,CUVT}.json "$out/"
for name; do
  case $name in
    TSI) id=ind language=id ;; AGS) id=indags language=id ;; BSB) id=engbsb language=en ;;
    *) echo "not a Bible of this script: $name" >&2; exit 2 ;;
  esac
  [[ -s $cache/$id.zip ]] || { curl -fsSL --retry 3 --connect-timeout 20 "https://ebible.org/Scriptures/${id}_usfm.zip" -o "$cache/$id.part" && mv "$cache/$id.part" "$cache/$id.zip"; }
  cargo run -q --locked --manifest-path engine/Cargo.toml --bin bible_import -- "$cache/$id.zip" "$name" "$language" "$out/$name.json"
done
