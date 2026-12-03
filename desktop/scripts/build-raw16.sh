#!/usr/bin/env bash
# Builds ai/libraw16.wasm (LibRaw + raw16/raw16.cpp, 16-bit develop) with Emscripten as a standalone WASI
# reactor module. Run in CI (needs em++ on the PATH). LibRaw: LGPL 2.1 / CDDL 1.0 (same as the web build).
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="${RUNNER_TEMP:-/tmp}/libraw-src"
rm -rf "$WORK"; mkdir -p "$WORK"
got=""
for tag in 0.22.0 0.21.4 0.21.3 0.21.2; do
  if curl -fsSL "https://github.com/LibRaw/LibRaw/archive/refs/tags/${tag}.tar.gz" -o "$WORK/libraw.tgz"; then got="$tag"; break; fi
done
[ -n "$got" ] || { echo "LibRaw source could not be downloaded"; exit 1; }
tar -xzf "$WORK/libraw.tgz" -C "$WORK"
SRC="$(find "$WORK" -maxdepth 1 -type d -name 'LibRaw-*' | head -1)"
echo "LibRaw $got in $SRC"
# The library's own source list (Makefile.am), so nothing is guessed.
FILES=$(grep -oE 'src/[A-Za-z0-9_/]+\.cpp' "$SRC/Makefile.am" | sort -u | grep -v -E '_ph\.cpp$' | sed "s#^#$SRC/#")
[ -n "$FILES" ] || FILES=$(find "$SRC/src" -name '*.cpp' ! -name '*_ph.cpp')
echo "$(echo "$FILES" | wc -l) LibRaw source files"
mkdir -p ai
em++ -O3 -std=c++17 -fwasm-exceptions -w \
  -DLIBRAW_NOTHREADS -DNO_JPEG -DNO_LCMS -DNO_JASPER -DLIBRAW_NODLL \
  -I"$SRC" -I"$SRC/libraw" \
  $FILES raw16/raw16.cpp \
  -sSTANDALONE_WASM=1 --no-entry -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=4GB -sINITIAL_MEMORY=33554432 -sSTACK_SIZE=1048576 \
  -sEXPORTED_FUNCTIONS=_fd_malloc,_fd_free,_fd_strerror,_fd_info,_fd_develop16,_fd_release \
  -o ai/libraw16.wasm
cp "$SRC/LICENSE.LGPL" ai/LibRaw-LICENSE.LGPL 2>/dev/null || true
cp "$SRC/LICENSE.CDDL" ai/LibRaw-LICENSE.CDDL 2>/dev/null || true
echo "{\"libraw\":\"$got\",\"size\":$(wc -c < ai/libraw16.wasm)}" > ai/libraw16.json
ls -l ai/libraw16.wasm
node scripts/raw16-test.js
