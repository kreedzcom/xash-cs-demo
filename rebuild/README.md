# Experimental GoldSrc web viewer

This is an isolated source build for replay testing. It leaves `engine/` and the npm package unchanged. The October build's original source is still missing. Do not copy this candidate over the bundled viewer.

## Build

Use Linux or WSL with Git, Python 3, CMake, Ninja, a host C/C++ toolchain and Emscripten 4.0.17. The SDK checkout used for testing was [emsdk at 5ae2b46](https://github.com/emscripten-core/emsdk/commit/5ae2b4675db7bf3f066f9b2c74f6e45837e2c0dd).

From the repository root, with the SDK installed and activated, run

```bash
source /path/to/emsdk/emsdk_env.sh
bash rebuild/build.sh
(cd rebuild/local/engine && sha256sum -c ../candidate.sha256)
```

The script creates a fresh checkout under `TMPDIR` and prints its path. Keep that directory for source inspection. The six viewer outputs and their per-build checksums live under `rebuild/local/`. Two builds with the same patched source produced different bytes for four WASM files. The manifest checks the files from one run only.

[build.sh](build.sh) pins the [web engine](https://github.com/x8BitRain/xash3d-fwgs/commit/592e3e60d0b6ade50b2b71beb1aa93b2eddb00f4), the [CS client and menu](https://github.com/x8BitRain/cs16-client/commit/e21f079882a60a76a9da7158f2016e72abad9010) and the [demo reader from FWGS PR 2330](https://github.com/FWGS/xash3d-fwgs/pull/2330). Submodule revisions come from the parent checkouts. It takes the demo dispatcher and format handlers from the reader revision, then applies [web-demo.patch](web-demo.patch) to the combined tree. The patch incorporates the integration changes from that PR and adapts them to the web port. [glue.py](glue.py) checks the expected SDK code before adapting SDL's canvas lookup and render size. [factory.js](factory.js) defers the main loop until the package mounts the files.

## Test real recordings

Use trusted local GoldSrc protocol 5 fixtures, a local Chrome installation and a viewer asset endpoint you have permission to use. The following commands run from the package root with Node 20 or later.

```bash
npm ci
npm run prepack
npm run build
npm install --prefix rebuild/local --ignore-scripts --no-save playwright-core@1.56.1
export VIEWER_URL=https://your-site.example/api/viewer/
FULL_RUN=1 node rebuild/smoke.mjs /path/to/fixtures
```

An optional second argument filters filenames. Omit `FULL_RUN` for a short test. Set `VERBOSE=1` for engine logs. The test starts a temporary loopback server and feeds the local recording to the existing package loader. It fetches the map and shared files from the configured viewer endpoint. The service receives asset paths including the map name. The recording stays local.

The test checks WASM exports, the WebGL viewport, duration, frame progression, pause and resume. Full runs request 8× speed after resume and check the held end state against the directory frame count and parsed duration. Check screenshots for visual quality. Logs, images, local dependencies and cached assets including cached 404s stay under the ignored `local/` directory. Clear `local/cache/` before switching endpoints or retrying newly available assets.

## Remaining work

- Implement seeking, ghost tracks and overlay drawing. The current frontend depends on those features.
- Check visual and audio fidelity against the bundled engine. Some servers reference missing sounds, models or sprites. Offline playback tolerates missing non-world models. World geometry is still required.
- Test long sessions, multiple engines, browser resizing, malformed inputs and other demo layouts. The current state interface assumes one gameplay section after sign-on.
- Investigate build variability and review source packaging, notices and checksums before proposing any binary replacement.
