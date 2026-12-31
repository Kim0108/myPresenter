#!/usr/bin/env bash
# Compiles the Rust programs of one commit for Windows on this server, beside the operator app on the VM:
#   rust-windows.sh <commit> <version> <build number> <new folder> <public update key> [update feed]
# vm-build.sh runs it. Only a release has a feed. The new folder gets mypresenter.exe, mypresenter-start.exe and
# mypresenter-seal.exe. The compiler is the one of rust-toolchain.toml. The profile that the core is optimized with
# still comes from Windows: pgo.rs starts the program on the VM through pgo-on-vm.sh.
# It needs what `rust-windows.sh --setup` puts in $WINDOWS_TOOLS once: the headers and libraries of the Visual Studio
# Build Tools and the Windows SDK of the VM, and the official Clang for the C code of some crates. Microsoft's files
# stay on our own machines.
set -euo pipefail
umask 022
here=$(cd "$(dirname "$0")" && pwd)
store=${WINDOWS_TOOLS:-/var/lib/mypresenter-build/windows}
msvc=14.44.35207 sdk=10.0.26100.0 llvm=23.1.5
llvm_sum=f72edb0b36580ece7f52e23858f00c18fad4e87395ea7ad05d7e55c39f8fc78a
libs=$store/msvc-$msvc-sdk-$sdk clang=$store/clang-$llvm

setup() {
  mkdir -p "$store"
  if [[ ! -d $libs ]]; then
    local part=$libs.part; rm -rf "$part"; mkdir -p "$part/crt" "$part/sdk"
    ssh -o BatchMode=yes winvm "tar.exe -cf - --exclude *.pdb -C D:\\VS\\BuildTools\\VC\\Tools\\MSVC\\$msvc include lib/x64" |
      tar -xf - -C "$part/crt" --no-same-permissions
    ssh -o BatchMode=yes winvm "tar.exe -cf - -C \"C:\\Program Files (x86)\\Windows Kits\\10\" Include/$sdk/um Include/$sdk/shared Include/$sdk/ucrt Lib/$sdk/um/x64 Lib/$sdk/ucrt/x64" |
      tar -xf - -C "$part/sdk" --no-same-permissions
    # Windows does not look at the case of a file name, Linux does: each file also gets its lower-case name and
    # the names that the headers write in their own #include lines
    { find "$part" -type f -printf '%f\n' | tr '[:upper:]' '[:lower:]'
      grep -rhoE '^[[:space:]]*#[[:space:]]*include[[:space:]]*[<"][^>"]+' "$part" --include='*.h' | sed -E 's/.*[<"\\/]//'; } | sort -u > "$part/names"
    find "$part" -type f -printf '%h\t%f\n' | awk -F'\t' '
      NR == FNR { wanted[tolower($0)] = wanted[tolower($0)] "\n" $0; next }
      { n = split(wanted[tolower($2)], names, "\n"); for (i = 2; i <= n; i++) if (names[i] != $2) print $2 "\t" $1 "/" names[i] }' "$part/names" - |
      while IFS=$'\t' read -r to link; do [[ -e $link ]] || ln -s "$to" "$link"; done
    rm "$part/names"
    mv "$part" "$libs"
  fi
  if [[ ! -d $clang ]]; then
    local part=$clang.part; rm -rf "$part"; mkdir -p "$part"
    curl -fsSL --retry 5 -o "$part.tar.xz" "https://github.com/llvm/llvm-project/releases/download/llvmorg-$llvm/LLVM-$llvm-Linux-X64.tar.xz"
    echo "$llvm_sum  $part.tar.xz" | sha256sum -c --quiet -
    xz -T8 -dc "$part.tar.xz" | tar -xf - -C "$part" --strip-components=1 --wildcards '*/bin/clang' '*/bin/clang-cl' "*/bin/clang-${llvm%%.*}" \
      '*/bin/lld' '*/bin/lld-link' '*/bin/llvm-ar' '*/bin/llvm-lib' '*/bin/llvm-rc' "*/lib/clang/${llvm%%.*}/include*" '*/lib/libclang.so*'
    rm "$part.tar.xz"; mv "$part" "$clang"
  fi
}
if [[ ${1:-} == --setup ]]; then setup; exit; fi

commit=${1:?usage: rust-windows.sh <commit> <version> <build number> <new folder> <public update key> [update feed]}
version=$2 build=$3 out=$(realpath -m "$4") key=$5 feed=${6:-}
[[ $version =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)(-[0-9A-Za-z.-]+)?$ ]] || { echo "Not a version: $version" >&2; exit 1; }
major=${BASH_REMATCH[1]} minor=${BASH_REMATCH[2]} patch=${BASH_REMATCH[3]}
[[ $build =~ ^[1-9][0-9]*$ && $build -le 65535 && ! -e $out && $key =~ ^[A-Za-z0-9+/]{43}=$ ]] ||
  { echo 'Expected a build number up to 65535, a new folder and the public update key' >&2; exit 1; }
[[ -d $libs && -d $clang ]] || { echo "The Windows libraries or Clang are missing: run $0 --setup" >&2; exit 1; }
repo=$(git -C "$here" rev-parse --show-toplevel)
commit=$(git -C "$repo" rev-parse --verify "$commit^{commit}")
exec 8> "$store/lock"
flock -n 8 || { echo 'Another Windows Rust build is going on' >&2; exit 1; }

# One folder for every build, so that the libraries from crates.io are compiled once. The files of the commit get the
# time of now (-m): cargo goes by the time of a file, and compiles all of our own code again.
src=$store/src
rm -rf "$src"; mkdir "$src"
trap 'rm -rf "$src"' EXIT
git -C "$repo" archive "$commit" | tar -xmf - -C "$src"
cd "$src"
ffmpeg=$("$here/ffmpeg-windows.sh")
tar -xf "$ffmpeg" -C "$src"

target=x86_64-pc-windows-msvc
export PATH=$clang/bin:$PATH CARGO_BUILD_TARGET=$target CARGO_TARGET_DIR=$store/target
export FFMPEG_DIR; FFMPEG_DIR=$src/$(sed -E 's/^\S+\s+(.*)\.tar$/\1/' tools/package/ffmpeg-windows.sha256)
include=("$libs/crt/include" "$libs/sdk/Include/$sdk/ucrt" "$libs/sdk/Include/$sdk/um" "$libs/sdk/Include/$sdk/shared")
export CC_x86_64_pc_windows_msvc=clang-cl CXX_x86_64_pc_windows_msvc=clang-cl AR_x86_64_pc_windows_msvc=llvm-lib
export CFLAGS_x86_64_pc_windows_msvc="--target=$target ${include[*]/#//imsvc}" CXXFLAGS_x86_64_pc_windows_msvc="--target=$target ${include[*]/#//imsvc}"
export LIBCLANG_PATH=$clang/lib BINDGEN_EXTRA_CLANG_ARGS_x86_64_pc_windows_msvc="--target=$target ${include[*]/#/-isystem}"
export AWS_LC_SYS_PREBUILT_NASM=1 # its assembler code for Windows comes ready with the crate
export CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER=lld-link
export CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_RUSTFLAGS="-Lnative=$libs/crt/lib/x64 -Lnative=$libs/sdk/Lib/$sdk/um/x64 -Lnative=$libs/sdk/Lib/$sdk/ucrt/x64 --remap-path-prefix=$src=. --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo"
# What the programs keep in them. Set before the first program: the core is compiled once for all three.
export MYPRESENTER_WINDOWS_UPDATE_PUB=$key
if [[ -n $feed ]]; then export MYPRESENTER_UPDATE_FEED=$feed; else unset MYPRESENTER_UPDATE_FEED; fi
step() { echo "step $(date -u +%H:%M:%S) $*"; }

# The icon and the version that Windows shows for each program
resource() { # program, its kind in Runner.rc
  {
    printf '#define %s\n#define FLUTTER_VERSION "%s"\n' "$2" "$version"
    printf '#define FLUTTER_VERSION_%s %d\n' MAJOR "$major" MINOR "$minor" PATCH "$patch" BUILD "$build"
    echo '#include "Runner.rc"'
  } > "$src/$1.rc"
  (cd ui/windows/runner && llvm-rc /C 65001 /I . /I "${include[2]}" /I "${include[3]}" /FO "$src/$1.res" "$src/$1.rc")
}
sed -i 's|resources\\\\app_icon|resources/app_icon|' ui/windows/runner/Runner.rc # llvm-rc looks for the file as Linux does
resource mypresenter-start MP_SUPERVISOR
resource mypresenter MP_CORE

step 'the signer and the libraries'
cargo build --locked --release --manifest-path core/Cargo.toml --bin mypresenter-seal
step 'the supervisor'
cargo rustc --locked --release --manifest-path core/Cargo.toml --bin mypresenter-start -- -C "link-arg=$src/mypresenter-start.res"
step 'the core, with its profile from Windows'
env -u CARGO_BUILD_TARGET rustc --edition 2024 tools/package/pgo.rs -o "$src/pgo"
PGO_RUNNER=$here/pgo-on-vm.sh PGO_BUILD=$build "$src/pgo" -C "link-arg=$src/mypresenter.res"
# An installed copy without the key or the feed would never update again.
for text in "$key" ${feed:+"$feed"}; do
  grep -qaF -- "$text" "$CARGO_TARGET_DIR/$target/release/mypresenter.exe" || { echo "mypresenter.exe does not hold $text" >&2; exit 1; }
done
mkdir -p "$out"
cp "$CARGO_TARGET_DIR/$target/release/"{mypresenter,mypresenter-start,mypresenter-seal}.exe "$out/"
step "the programs of $commit are ready after $SECONDS s"
