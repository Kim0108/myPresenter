#!/usr/bin/env bash
# Builds, releases and tests the Windows installer of one commit on the Windows VM on the Proxmox host, without GitHub.
#   vm-build.sh <version> [commit]                  a test build: throwaway key, nothing released
#   vm-build.sh --stage <version> [commit]          a stable release staged for tools/package/staged.py seal
#   vm-build.sh --install <stage> <public version>  staged.py install: the sealed stable's installer test, updating
#                                                   from the public version; the ticket arrives on standard input
# myPresenter has stable releases only (owner, 18 Dec 2026). The commit defaults to HEAD of this checkout;
# a stage may run beside the checks of a commit that is not on main yet; staged.py seals only what is on main.
# The Rust programs are compiled here (rust-windows.sh), and for a stage the Web app too (web.sh), with the pinned
# Flutter on the PATH. Needs the ssh host "winvm" (user
# mpbuild, key only; the VM's firewall lets only this server in). The VM runs tools/package/vm-package.ps1.
# Each run has a number from 1000 up, apart from the GitHub run numbers of the PC builds. Its log and result.json
# stay in /var/lib/mypresenter-build/runs/<n>/ (root only): the evidence staged.py and publish.sh check.
# The installer and packages come back to /scratch/mypresenter-builds/<n>/.
set -euo pipefail
umask 077
mode=test
case ${1:-} in --stage | --install) mode=${1#--}; shift ;; esac
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
ssh=(ssh -o BatchMode=yes winvm)
if [ "$mode" = install ]; then
  stage=${1:?usage: vm-build.sh --install <stage> <public version> < ticket.json}
  from=${2:?usage: vm-build.sh --install <stage> <public version> < ticket.json}
  ticket=$(head -n 1)
  version=$(printf '%s' "$ticket" | jq -er .version)
  commit=$(git -C "$repo" rev-parse --verify HEAD^{commit})
  [[ $stage =~ ^[1-9][0-9]*-1$ && $from =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Expected a VM stage and a stable version' >&2; exit 1; }
else
  version=${1:?usage: vm-build.sh [--stage] <version> [commit]}
  commit=$(git -C "$repo" rev-parse --verify "${2:-HEAD}^{commit}")
fi
channel=stable
if [ "$mode" != test ]; then
  git -C "$repo" fetch -q origin main
  if [ "$mode" = install ]; then
    git -C "$repo" merge-base --is-ancestor "$commit" origin/main || { echo "$commit is not on origin/main" >&2; exit 1; }
  else
    git -C "$repo" merge-base --is-ancestor origin/main "$commit" || { echo "$commit does not follow origin/main: merge main first" >&2; exit 1; }
  fi
fi
if [ "$mode" = stage ]; then
  # every release carries yt-dlp's newest release (owner, 18 Dec 2026)
  git -C "$repo" show "$commit:tools/package/yt-dlp.txt" > "${TMPDIR:-/tmp}/yt-dlp-pin.$$"
  pinned=$(awk '$1 == "version" {print $2}' "${TMPDIR:-/tmp}/yt-dlp-pin.$$"); rm -f "${TMPDIR:-/tmp}/yt-dlp-pin.$$"
  latest=$(awk '$1 == "version" {print $2}' "$here/yt-dlp.txt")
  "$here/yt-dlp.sh" check
  [ "$pinned" = "$latest" ] || { echo "$commit carries yt-dlp $pinned; commit the newer tools/package/yt-dlp.txt first" >&2; exit 1; }
fi

state=/var/lib/mypresenter-build
mkdir -p "$state/runs"
exec 9>"$state/lock"
flock -n 9 || { echo 'Another Windows VM run is going on.' >&2; exit 1; }
# Builds from the VM start at 1000, apart from the GitHub run numbers of the PC builds.
build=$(($(cat "$state/build-number" 2>/dev/null || echo 999) + 1))
echo "$build" > "$state/build-number"
record=$state/runs/$build
out=/scratch/mypresenter-builds/$build
mkdir -m 700 "$record"
mkdir -p "$out"
work="D:\\mypresenter\\runs\\$build"
vm="D:/mypresenter/runs/$build"
result() { # status and the facts the release steps check, in one file written last
  local extra='{}'
  [ -z "${2:-}" ] || extra=$2
  jq -n --arg status "$1" --arg mode "$mode" --arg version "$version" --arg channel "$channel" --arg commit "$commit" \
    --argjson extra "$extra" '{status: $status, mode: $mode, version: $version, channel: $channel, commit: $commit} + $extra' \
    > "$record/result.json.tmp"
  mv "$record/result.json.tmp" "$record/result.json"
}
parts=()
trap 'status=$?; for p in "${parts[@]}"; do kill "$p" 2>/dev/null || :; done; rm -f "$record/programs.tar"; [ -e "$record/result.json" ] || result failure; exit $status' EXIT
exec > >(tee -a "$record/log" "$out/build.log") 2>&1
echo "run $build: $mode $version ($channel) from $commit"
package() { # vm-package.ps1 with these arguments; standard input goes along
  "${ssh[@]}" "cd /d $work\\src && powershell -NoProfile -ExecutionPolicy Bypass -File tools\\package\\vm-package.ps1 -RunNumber $build -Work $work -Version $version $*"
}

"${ssh[@]}" "mkdir $work\\src"
# CRLF text files, as a Git for Windows checkout (core.autocrlf) gives the PC, and the commit beside them
git -C "$repo" -c core.autocrlf=true archive --format=tar "$commit" | "${ssh[@]}" "tar -xf - -C $vm/src"
printf '%s\n' "$commit" | "${ssh[@]}" "powershell -NoProfile -Command \"[IO.File]::WriteAllText('$work\\src\\COMMIT', [Console]::In.ReadLine())\""

# This server builds the Web app and the Rust programs beside the operator app on the VM, which waits for <file>.sha256.
send() { # the file in $record, its log, and the function that makes it
  local sum=failed
  "$3" > "$record/$2" 2>&1 < /dev/null && tar -cf - -C "$record" "$1" | "${ssh[@]}" "tar -xf - -C $vm" &&
    sum=$(sha256sum "$record/$1" | cut -d' ' -f1)
  tail -n 3 "$record/$2"
  "${ssh[@]}" "(echo $sum)>$work\\$1.tmp&& move $work\\$1.tmp $work\\$1.sha256" < /dev/null > /dev/null
  [ "$sum" != failed ]
}
web() { TMPDIR=$out "$here/web.sh" "$commit" "$version" "$build" "$record/web.zip"; }
programs() {
  local key feed=
  if [ "$mode" = stage ]; then
    key=$(git -C "$repo" show "$commit:tools/package/update-key-fingerprints.json" | jq -er .public.windows)
    feed=https://mypresenter.app/download/
  else
    # One key for the two versions of a test build. Never publish or reuse it.
    head -c 32 /dev/urandom > "$record/test-update.key"
    key=$({ printf '\x30\x2e\x02\x01\x00\x30\x05\x06\x03\x2b\x65\x70\x04\x22\x04\x20'; cat "$record/test-update.key"; } |
      openssl pkey -inform DER -pubout -outform DER | tail -c 32 | base64)
  fi
  "$here/rust-windows.sh" "$commit" "$version" "$build" "$record/programs" "$key" "$feed" || return 1
  [ "$mode" = stage ] || mv "$record/test-update.key" "$record/programs/"
  tar -cf "$record/programs.tar" -C "$record/programs" . && rm -r "$record/programs"
}
[ "$mode" != stage ] || { send web.zip web.log web & parts+=($!); }
[ "$mode" = install ] || { send programs.tar rust.log programs & parts+=($!); }
if [ "$mode" != install ]; then
  # The installer's FFmpeg is built on this server once (ffmpeg-windows.sh); windows.ps1 checks its pinned SHA-256.
  ffmpeg=$("$here/ffmpeg-windows.sh")
  read -r sum name < "$here/ffmpeg-windows.sha256"
  "${ssh[@]}" "powershell -NoProfile -Command \"exit [int]((Get-FileHash D:/mypresenter/deps/$name -ErrorAction SilentlyContinue).Hash -ne '$sum')\"" ||
    tar -cf - -C "${ffmpeg%/*}" --transform "s|.*|$name|" "${ffmpeg##*/}" | "${ssh[@]}" "tar -xf - -C D:/mypresenter/deps"
fi

case $mode in
test)
  package -Mode test < /dev/null
  for p in "${parts[@]}"; do wait "$p"; done; parts=()
  ;;
stage)
  package -Mode stage < /dev/null
  for p in "${parts[@]}"; do wait "$p"; done; parts=()
  "${ssh[@]}" "tar -cf - -C $vm windows.tar" | tar -xf - -C "$record" --no-same-permissions
  digest=$(sha256sum "$record/windows.tar" | cut -d' ' -f1)
  tr -d '\r' < "$record/log" | grep -qix "Windows archive SHA256 $digest" || { echo 'windows.tar changed on the way here' >&2; exit 1; }
  result success "{\"stage\": \"$build-1\", \"archive_sha256\": \"$digest\"}"
  echo "staged $version as $build-1: python3 -IB tools/package/staged.py seal $build <mac folder> <seal binary> <new folder>"
  ;;
install)
  # The public version to update from, where install-stable.ps1 looks for it, under its staged names
  public=/srv/gkbj-group/mypresenter/site/public/download
  "${ssh[@]}" "if not exist D:\\mypresenter\\releases\\booth\\$stage\\windows\\release-check.json exit 1" ||
    { echo "stage $stage is not on the VM: stage it with vm-build.sh --stage" >&2; exit 1; }
  "${ssh[@]}" "if exist D:\\mypresenter\\releases\\booth\\public-$from rmdir /s /q D:\\mypresenter\\releases\\booth\\public-$from"
  "${ssh[@]}" "mkdir D:\\mypresenter\\releases\\booth\\public-$from"
  tar -cf - -C "$public" --transform "s|^myPresenter-$from-Windows-x64.exe\$|windows/myPresenter_app.exe|;s|^myPresenter.App-|windows/&|" \
    "myPresenter-$from-Windows-x64.exe" "myPresenter.App-$from-stable-full.nupkg" |
    "${ssh[@]}" "tar -xf - -C D:/mypresenter/releases/booth/public-$from"
  printf '%s\n' "$ticket" | package -Mode install -InstallOver "$from"
  release=$(printf '%s' "$ticket" | jq -er .release)
  tr -d '\r' < "$record/log" | grep -qx "Verified stable stage $stage release $release at $commit" || { echo 'No verification line' >&2; exit 1; }
  result success "{\"stage\": \"$stage\", \"release\": \"$release\", \"from\": \"$from\"}"
  echo "installer verified: tools/package/publish.sh --staged <sealed folder> $build"
  ;;
esac
[ "$mode" != test ] || {
  "${ssh[@]}" "tar -cf - -C $vm/temp/artifact ." | tar -xf - -C "$out" --no-same-permissions
  result success
}
# Keep the last three runs and five stable stages on the VM's drive D.
"${ssh[@]}" "powershell -NoProfile -Command \"Get-ChildItem D:\\mypresenter\\runs -Directory | Sort-Object { [int]\$_.Name } | Select-Object -SkipLast 3 | Remove-Item -Recurse -Force; Get-ChildItem D:\\mypresenter\\releases\\booth -Directory -ErrorAction SilentlyContinue | Where-Object Name -match '^\\d+-1$' | Sort-Object { [int](\$_.Name -replace '-1$') } | Select-Object -SkipLast 5 | Remove-Item -Recurse -Force\""
ls -l "$out"
