#!/usr/bin/env bash
# Build the isolated candidate with an activated emsdk 4.0.17, CMake and Ninja.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
jobs=${JOBS:-6}
work=$(mktemp -d "${TMPDIR:-/tmp}/xash-web.XXXXXXXX")
echo "Build directory: $work"
cd "$work"
emcc --version | grep -F '4.0.17' >/dev/null || { echo "Activate emsdk 4.0.17" >&2; exit 1; }

checkout() {
  git init -q "$1"
  git -C "$1" remote add origin "https://github.com/$2.git"
  git -C "$1" fetch --no-tags --depth=1 origin "$3"
  git -C "$1" checkout --detach "$3"
  git -C "$1" submodule update --init --recursive --jobs "$jobs"
}

checkout engine x8BitRain/xash3d-fwgs 592e3e60d0b6ade50b2b71beb1aa93b2eddb00f4
checkout client x8BitRain/cs16-client e21f079882a60a76a9da7158f2016e72abad9010
(
  cd engine
  # Port only the demo handlers and dispatcher from FWGS PR 2330.
  reader=24550c4b4ea080de3d2450bf55e663155c0aa354
  git fetch --no-tags --depth=1 https://github.com/Garey27/xash3d-fwgs.git "$reader"
  git restore --source="$reader" -- engine/client/cl_demo.c engine/client/demofile
  git apply --whitespace=error "$here/web-demo.patch"
  export EMCC_CFLAGS="-s USE_SDL=2"
  emconfigure ./waf configure --emscripten
  emmake ./waf build -j"$jobs"
  emmake ./waf install --destdir ./out
)
(
  cd client
  emcmake cmake -G Ninja -S . -B build -DCMAKE_INSTALL_PREFIX=./out
  cmake --build build --parallel "$jobs" --config Release --target install
)
dest="$here/local/engine"
mkdir -p "$dest/cstrike/cl_dlls"
cp engine/out/{xash,libref_webgl2,filesystem_stdio}.wasm "$dest/"
cp client/out/cstrike/cl_dlls/{menu,client}_emscripten_wasm32.wasm "$dest/cstrike/cl_dlls/"
python3 "$here/glue.py" engine/out/xash.js "$dest/xash.js"
cd "$dest"
sha256sum xash.js *.wasm cstrike/cl_dlls/*.wasm > ../candidate.sha256
echo "Candidate written to $dest"
