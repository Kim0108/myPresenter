#!/bin/bash
# Check the expanded per-user payload without installing, registering a
# LaunchAgent, opening a window, or changing the operator's library.
#   check.sh <package folder>    everything, on the finished and sealed package
#   check.sh --app <folder>      only the tests, with <folder>/myPresenter.app. package.sh starts them on a copy of the
#                                signed app, while Apple looks at the package. They count for a package with the same files.
set -euo pipefail
beside=
if [[ $1 == --app ]]; then beside=1; shift; fi
dir=$(cd "${1:?Package folder}" && pwd)
cd "$(dirname "$0")/../../.."
: "${MAC_BUILD_DIR:?}" "${VERSION:?}" "${CHANNEL:?}" "${GITHUB_SHA:?}"
# What the tests start and read. Velopack signs the outer app again and adds its updater, so those are not in the list.
tested() { (cd "$1/Contents" && find Helpers Frameworks Resources/data -type f -print0 | LC_ALL=C sort -z | xargs -0 shasum -a 256); }
tests() { # the app, a folder for the test profile
  export MYPRESENTER_CORE="$1/Contents/Helpers/mypresenter-core"
  export MYPRESENTER_LIBRARY="$PWD/core/tests/data/church-autolook.json"
  export MYPRESENTER_TEST_PROFILE="$2/test" MYPRESENTER_BIBLES="$1/Contents/Resources/data/bibles"
  export WGPU_BACKEND=metal
  (cd ui && flutter analyze --no-pub)
  tools/booth-tests.sh --concurrency=1
}
if [[ -n $beside ]]; then
  rm -f "$dir/passed"
  tested "$dir/myPresenter.app" > "$dir/files"
  tests "$dir/myPresenter.app" "$dir"
  [[ $(tested "$dir/myPresenter.app") == "$(cat "$dir/files")" ]]
  echo "$GITHUB_SHA" > "$dir/passed"
  exit 0
fi
temp=$(mktemp -d "$MAC_BUILD_DIR/verify.XXXXXXXX")
trap 'find "$temp" -depth -delete' EXIT
manifest="$dir/manifest.txt"
grep -Fx "commit $GITHUB_SHA" "$manifest"
grep -Fx "version $VERSION" "$manifest"
grep -Fx "channel osx-universal-$CHANNEL" "$manifest"
grep -Fx "distribution ${MAC_DISTRIBUTION:-0}" "$manifest"
grep -Fx "$(shasum -a 256 api/proto/mypresenter/api/v1/api.proto)" "$manifest"
(cd "$dir" && grep -E '^[0-9a-f]{64}  \./' manifest.txt | shasum -a 256 -c -)
pkgutil --expand-full "$dir/"*.pkg "$temp/expanded"
app="$temp/expanded/app.pkg/Payload/myPresenter.app"
codesign --verify --strict --deep "$app"
# The songs of segment music need yt-dlp and QuickJS to start under the hardened runtime.
[[ $("$app/Contents/Helpers/yt-dlp" --ignore-config --version) == "$(awk '$1 == "version" {print $2}' tools/package/yt-dlp.txt)" ]]
[[ $("$app/Contents/Helpers/qjs" -e 'print(6*7)') == 42 ]]
package="$dir/org.gkbj.mypresenter-$VERSION-osx-universal-$CHANNEL-full.nupkg"
[[ $(stat -f %z "$package.sig") == 64 ]]
grep -Fx "$(shasum -a 256 "$package.sig" | cut -d' ' -f1)  ./$(basename "$package.sig")" "$manifest"
for file in Helpers/mypresenter-core MacOS/myPresenter MacOS/UpdateMac Resources/sq.version Resources/update.pub; do
  unzip -p "$package" "lib/app/Contents/$file" | cmp - "$app/Contents/$file"
done
diff -r assets/backgrounds/objects "$app/Contents/Resources/data/backgrounds" # every object of the lyric backgrounds
if [[ ${MAC_DISTRIBUTION:-0} == 1 || -f "$app/Contents/Frameworks/libndi.dylib" ]]; then
  for file in Frameworks/libndi.dylib Resources/licenses/NDI.txt Resources/licenses/NDI-third-party.txt; do
    [[ -s "$app/Contents/$file" ]]
    unzip -p "$package" "lib/app/Contents/$file" | cmp - "$app/Contents/$file"
  done
fi
if [[ ${MAC_DISTRIBUTION:-0} != 0 ]]; then
  xcrun stapler validate "$dir/"*.pkg
  spctl --assess --type install "$dir/"*.pkg
  spctl --assess --type execute "$app"
fi
early="$MAC_BUILD_DIR/tested"
for ((i = 0; i < 1200; i++)); do kill -0 "$(cat "$early/pid" 2>/dev/null)" 2>/dev/null || break; sleep 1; done
if [[ $(cat "$early/passed" 2>/dev/null) == "$GITHUB_SHA" && $(tested "$app") == "$(cat "$early/files")" ]]; then
  cat "$early/log"
  echo 'The tests ran on these same files while Apple looked at the package.'
else
  [[ ! -s $early/log ]] || { echo 'The early tests do not count, so they run now. Their last lines:'; { grep -vE 'All tests passed|No issues found' "$early/log" || :; } | tail -20; }
  tests "$app" "$temp"
fi
if [[ ${MAC_DISTRIBUTION:-0} == 1 && $CHANNEL == stable ]]; then
  (cd "$dir" && shasum -a 256 manifest.txt > verified.sha256)
fi
