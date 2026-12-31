#!/usr/bin/env bash
# pgo.rs starts the program that records the playback through this script when it was compiled here for Windows:
#   pgo-on-vm.sh <program> <arguments, the library file last>
# It runs on the Windows VM in a folder of its own, in the current folder's settings, and its records come back to raw/.
set -euo pipefail
exe=$1; shift
library=${*: -1}
vm=D:/mypresenter/runs/${PGO_BUILD:?}/pgo
ssh=(ssh -o BatchMode=yes winvm)
args=; for a in "${@:1:$#-1}"; do args+=" \"$a\""; done
"${ssh[@]}" "mkdir ${vm//\//\\}\\raw ${vm//\//\\}\\data\\flutter_assets" < /dev/null
tar -chf - --transform 's|.*/||' -C / "${exe#/}" "${library#/}" "${PWD#/}/settings.json" \
  $(cd / && ls "${FFMPEG_DIR#/}"/bin/*.dll) | "${ssh[@]}" "tar -xf - -C $vm"
# myPresenter's own fonts, where the installed program has them: the scene draws the same text as at a church
tar -cf - -C "${library%/core/*}/ui" assets/fonts/curated | "${ssh[@]}" "tar -xf - -C $vm/data/flutter_assets"
"${ssh[@]}" "cd /d ${vm//\//\\} && set LLVM_PROFILE_FILE=raw\\%m.profraw&& ${exe##*/}$args ${library##*/}" < /dev/null
"${ssh[@]}" "tar -cf - -C $vm raw" < /dev/null | tar -xf - -C . --no-same-permissions
"${ssh[@]}" "rmdir /s /q ${vm//\//\\}" < /dev/null
