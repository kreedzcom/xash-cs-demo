import { afterEach, expect, it, vi } from "vitest";
import { PatchedXash } from "./patchedEngine";

afterEach(() => { vi.unstubAllGlobals(); });

it("keeps browser hooks until the last requesting engine quits or fails", async () => {
  const getUserMedia = vi.fn();
  const devices = { getUserMedia };
  class Audio {}
  vi.stubGlobal("navigator", { mediaDevices: devices });
  vi.stubGlobal("window", { AudioContext: Audio });
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
  const options = {
    canvas: {} as HTMLCanvasElement,
    blockMicrophone: true,
    suspendAudioWhileHidden: true,
  };
  const first = new PatchedXash(options);
  const second = new PatchedXash(options);
  const pending = Promise.allSettled([first.init(), second.init()]);
  first.quit();
  first.quit();
  expect(devices.getUserMedia).not.toBe(getUserMedia);
  expect(window.AudioContext).not.toBe(Audio);
  expect((await pending)[1].status).toBe("rejected");
  expect(devices.getUserMedia).toBe(getUserMedia);
  expect(window.AudioContext).toBe(Audio);
});
