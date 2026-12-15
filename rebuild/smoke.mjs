import { chromium } from "./local/node_modules/playwright-core/index.mjs";
import { readFile, readdir, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createReadStream, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readDemoTrack } from "../dist/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const demos = process.argv[2];
if (!demos || !process.env.VIEWER_URL) {
  throw Error(
    "Set VIEWER_URL and pass the directory containing trusted .dem fixtures",
  );
}
const viewer = new URL(process.env.VIEWER_URL.replace(/\/?$/, "/"));
const wasm = new WebAssembly.Module(
  await readFile(path.join(here, "local/engine/xash.wasm")),
);
const symbols = new Set(WebAssembly.Module.exports(wasm).map((e) => e.name));
for (const name of ["__main_argc_argv", "Demo_GetState", "Cmd_ExecuteString"]) {
  if (!symbols.has(name)) throw Error("Missing WASM export " + name);
}
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
async function test(file) {
  const demo = await readFile(path.join(demos, file));
  const track = readDemoTrack(new Uint8Array(demo));
  if (!track) throw Error("Invalid demo");
  const { mapName, duration } = track;
  if (!/^[\w.-]+$/.test(mapName) || mapName.includes(".."))
    throw Error("Invalid demo map name");
  const page = await browser.newPage({
    viewport: { width: 800, height: 600 },
    serviceWorkers: "block",
  });
  const errors = [];
  const log = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message.slice(0, 200));
  });
  page.on("console", (message) => {
    log.push(message.text().slice(0, 320));
    if (process.env.VERBOSE) console.log(log.at(-1));
  });
  const server = createServer(async (req, res) => {
    try {
      const key = decodeURIComponent(
        new URL(req.url, "http://localhost").pathname.slice(1),
      );
      if (!key) {
        res.setHeader("Content-Type", "text/html");
        return res.end(
          "<style>body{margin:0}</style><canvas width=800 height=600></canvas>",
        );
      }
      if (key === "demo/1.dem") return res.end(demo);
      if (
        !/^(dist|engine|assets|viewer)\/[a-zA-Z0-9._\- /]+$/.test(key) ||
        key.includes("..")
      )
        return res.writeHead(404).end();
      const base = key.startsWith("engine/") ? path.join(here, "local") : root;
      let filePath = path.join(base, key);
      if (key.startsWith("viewer/")) {
        const name = key.slice(7);
        if (!/^(base|assets)\//.test(name)) return res.writeHead(404).end();
        filePath = path.join(here, "local/cache", name);
        if (!existsSync(filePath)) {
          if (existsSync(filePath + ".missing"))
            return res.writeHead(404).end();
          const response = await fetch(new URL(name, viewer), {
            redirect: "error",
            signal: AbortSignal.timeout(30000),
          });
          if (response.status === 404) {
            await mkdir(path.dirname(filePath), { recursive: true });
            await writeFile(filePath + ".missing", "");
          }
          if (!response.ok) return res.writeHead(response.status).end();
          await mkdir(path.dirname(filePath), { recursive: true });
          await writeFile(
            filePath,
            new Uint8Array(await response.arrayBuffer()),
          );
        }
      }
      if (!existsSync(filePath)) return res.writeHead(404).end();
      if (key.endsWith(".js")) res.setHeader("Content-Type", "text/javascript");
      if (key.endsWith(".wasm"))
        res.setHeader("Content-Type", "application/wasm");
      createReadStream(filePath)
        .on("error", () => res.destroy())
        .pipe(res);
    } catch (e) {
      console.error("asset load failed", req.url, e.message);
      res.writeHead(502).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  try {
    await page.route("**/*", (route) =>
      new URL(route.request().url()).origin === origin
        ? route.continue()
        : route.abort(),
    );
    await page.goto(origin);
    const timer = setTimeout(() => page.close().catch(() => {}), 75000).unref();
    await page.evaluate(async (map) => {
      const pkg = await import("/dist/index.js");
      const mapBase = location.origin + "/viewer/assets/" + map + "/";
      const files = await pkg.loadDemoBootFiles(
        map,
        [1],
        {
          replays: location.origin + "/demo",
          maps: mapBase + "maps",
          mapBase,
          sharedBase: location.origin + "/viewer/base/",
        },
        (m) => console.log(m),
      );
      const engine = (window.engine = new pkg.PatchedXash({
        engineBaseUrl: location.origin + "/engine/",
        canvas: document.querySelector("canvas"),
        arguments: [...pkg.ENGINE_ARGS, ...pkg.PLAYBACK_LAUNCH_ARGS],
        blockMicrophone: true,
        print: console.log,
        printErr: console.warn,
      }));
      console.log("Initializing engine");
      await engine.init();
      console.log("Installing files");
      const fs = engine.em.FS;
      await pkg.installSharedFiles(
        fs,
        files.shared,
        files.bspBytes,
        files.bspNames,
      );
      pkg.installDemoFile(fs, files.demos[0]);
      fs.chdir(pkg.GAME_ROOT);
      engine.resize(800, 600, false);
      engine.main();
      console.log("initial", JSON.stringify(engine.demoState()));
      await pkg.waitUntilPlaying(
        () => engine.demoState()?.playing,
        () => engine.Cmd_ExecuteString("demo_holdend 1; playdemo watch"),
        () => !engine.exited,
      );
      console.log("play", JSON.stringify(engine.demoState()));
    }, mapName);
    clearTimeout(timer);
    await page.waitForFunction(
      () => window.engine.demoState()?.time > 0.3,
      null,
      { timeout: 20000 },
    );
    const state = await page.evaluate(() => {
      window.engine.Cmd_ExecuteString("demo_pause 1");
      return window.engine.demoState();
    });
    const viewport = await page.evaluate(() => {
      const canvas = document.querySelector("canvas");
      const gl = canvas.getContext("webgl2");
      return Array.from(gl.getParameter(gl.VIEWPORT));
    });
    if (viewport[2] !== 800 || viewport[3] !== 600)
      throw Error("Viewport " + viewport);
    if (
      !state.playing ||
      !state.paused ||
      !state.frame ||
      Math.abs(state.length - duration) > 0.1
    )
      throw Error("Invalid state " + JSON.stringify(state));
    await page.screenshot({ path: path.join(here, "local", mapName + ".png") });
    const paused = await page.evaluate(() => {
      const time = window.engine.demoState().time;
      window.engine.Cmd_ExecuteString("demo_pause 0");
      return time;
    });
    if (paused !== state.time) throw Error("Playback drifted during pause");
    await page.waitForFunction(
      (t) => window.engine.demoState().time > t + 0.25,
      paused,
      { timeout: 5000 },
    );
    if (process.env.FULL_RUN) {
      await page.evaluate(() =>
        window.engine.Cmd_ExecuteString("sys_timescale 8"),
      );
      await page.waitForFunction(() => window.engine.demoState().ended, null, {
        timeout: 90000,
      });
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      const end = await page.evaluate(() => window.engine.demoState());
      if (
        !end.playing ||
        !end.ended ||
        !end.paused ||
        end.frame !== state.frames ||
        Math.abs(end.time - duration) > 0.1
      )
        throw Error("Invalid final state " + JSON.stringify(end));
      console.log("END", mapName, end.frame, end.time);
    }
    if (errors.length || log.some((line) => /Host_Error/.test(line)))
      throw Error("Page or engine errors");
    console.log("PASS", mapName, state.frame, state.time, state.length);
  } catch (e) {
    if (!page.isClosed()) {
      console.log(
        "last",
        await page.evaluate(() => window.engine?.demoState()).catch(() => null),
      );
      await page
        .screenshot({
          path: path.join(here, "local", mapName + ".png"),
          timeout: 3000,
        })
        .catch(() => {});
    }
    console.error(
      "FAIL",
      mapName,
      String(e).slice(0, 550),
      errors.slice(0, 3),
      log.slice(-12),
    );
    process.exitCode = 1;
  } finally {
    await writeFile(
      path.join(here, "local", mapName + ".log"),
      [...log, ...errors].join("\n"),
    );
    server.close();
    await page.close();
  }
}
try {
  const files = (await readdir(demos)).filter(
    (f) => f.endsWith(".dem") && f.includes(process.argv[3] || ""),
  );
  if (!files.length) throw Error("No matching demo fixtures");
  for (const file of files) await test(file);
} finally {
  await browser.close();
}
