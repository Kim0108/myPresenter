#!/usr/bin/env bash
# Builds the Web app of one commit on this server for a stable release, beside the Windows build on the VM:
#   web.sh <commit> <version> <build number> <web.zip>
# vm-build.sh --stage runs it. The Flutter on the PATH must be the pinned one (flutter-sdk.json). The tests of the
# Web app run in the `ui` part of tools/check.sh, on the same commit. The engine for the browser (tools/scene) builds
# beside it, in a target folder of its own: cargo goes by the time of a file, so in a shared one it could take the
# engine of another commit for this one.
set -euo pipefail
commit=${1:?usage: web.sh <commit> <version> <build number> <web.zip>} version=$2 build=$3 out=$(realpath -m "$4")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $build =~ ^[1-9][0-9]*$ && ! -e $out ]] || { echo 'Expected a stable version, a build number and a new file' >&2; exit 1; }
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
commit=$(git -C "$repo" rev-parse --verify "$commit^{commit}")
src=$(mktemp -d)
trap 'kill $(jobs -p) 2>/dev/null || true; rm -rf "$src"' EXIT
git -C "$repo" archive "$commit" | tar -xf - -C "$src"
cd "$src"
pin=$(jq -er .revision tools/package/flutter-sdk.json)
[ "$(flutter --version --machine | jq -er .frameworkRevision)" = "$pin" ] || { echo "Flutter on the PATH is not the pinned $pin" >&2; exit 1; }
CARGO_TARGET_DIR=$src/target cargo run --release --locked --manifest-path tools/scene/Cargo.toml -- "$src/scene" > "$src/scene.log" 2>&1 & scene=$!
cd ui
flutter pub get --enforce-lockfile
flutter build web --release --no-pub --wasm --no-web-resources-cdn --base-href / --build-name "$version" --build-number "$build"
cd ..
wait $scene || { tail -20 "$src/scene.log" >&2; exit 1; }
mv scene ui/build/web/scene
number() { sed -nE "s/^pub const PROTOCOL_$1: u32 = ([0-9]+);.*/\1/p" api/src/lib.rs; }
# windows.ps1, the Mac build and publish.sh compare these with their own source
jq -cn --arg version "$version" --arg commit "$commit" --argjson major "$(number MAJOR)" --argjson minor "$(number MINOR)" \
  --arg contract "$(sha256sum api/proto/mypresenter/api/v1/api.proto | cut -d' ' -f1)" \
  '{version: $version, commit: $commit, protocol: {major: $major, minor: $minor}, contract_sha256: $contract}' > ui/build/web/build-info.json
(cd ui/build/web && zip -qrX "$out.part" .)
mv "$out.part" "$out"
echo "Web app $version of $commit: $(stat -c %s "$out") bytes in $SECONDS s"
