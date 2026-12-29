#!/bin/bash
# Prepares the demo booth of one release: the core of that commit, what it needs, and a trial start in the same sandbox.
# https://mypresenter.app/try/ takes it by itself when the Web build of that commit goes live (front.py).
# usage: release.sh CHECKOUT      (its target/release/mypresenter must be built from the committed files)
set -euo pipefail; umask 022
here=$(cd "$(dirname "$0")" && pwd); from=$(cd "$1" && pwd); demo=${DEMO:-/srv/gkbj-group/mypresenter-demo}
commit=$(git -C "$from" rev-parse HEAD); [ -z "$(git -C "$from" status --porcelain --untracked-files=no)" ] || { echo 'commit the changes first'; exit 1; }
. "${FFMPEG_ENV:-/scratch/work/ffmpeg/env.sh}"
(cd "$from" && nice cargo build --locked --release --manifest-path core/Cargo.toml --bin mypresenter)
new=$demo/releases/.$commit; rm -rf "$new"; mkdir -p "$new/lib" "$new/bibles" "$new/data/flutter_assets/assets/fonts"
core=$(cd "$from/core" && cargo metadata --offline --no-deps --format-version 1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["target_directory"])')/release/mypresenter
install -m 755 "$core" "$new/mypresenter"; cp "$from/tools/qa/gateway.py" "$new/"
LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-} ldd "$core" | awk '/lib(av|sw)/ {print $3}' | while read -r f; do cp -L "$f" "$new/lib/$(basename "$f")"; done
cp "${PDFIUM:-/scratch/work/mp-gambar/pdfium/lib}/libpdfium.so" "$new/lib/"
for b in KJV CUVS CUVT; do cp "$from/data/bibles/$b.json" "$new/bibles/"; done   # never a Bible under copyright
cp -r "$from/ui/assets/fonts/curated" "$new/data/flutter_assets/assets/fonts/"; [ ! -d "$from/data/spelling" ] || cp -r "$from/data/spelling" "$new/data/"
rm -rf "${demo:?}/releases/$commit"; mv "$new" "$demo/releases/$commit"
# A booth of this release must open, in the same sandbox as a visitor's, before the release goes on
unit=mypresenter-demo-box@trial run=/run/mypresenter-demo/trial ok=
systemctl start "$unit"; for _ in $(seq 50); do [ ! -p "$run/go" ] || break; sleep 0.1; done
exec 9> "$run/go"; echo "$commit UTC" >&9
for _ in $(seq 200); do ! curl -fs -o /dev/null --unix-socket "$run/web.sock" http://booth/ready || { ok=1; break; }; sleep 0.1; done
exec 9>&-; systemctl stop "$unit"
[ -n "$ok" ] || { journalctl -u "$unit" -n 20 --no-pager; rm -rf "${demo:?}/releases/$commit"; echo 'the demo booth of this release does not open'; exit 1; }
live=$(curl -fsS https://mypresenter.app/try/status | python3 -c 'import json,sys; print(json.load(sys.stdin)["commit"])')
ls -dt "$demo"/releases/*/ | grep -v "/$live/" | tail -n +3 | xargs -r rm -rf
echo "demo booth ready for $commit"
