import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONNECTION_CONFIG } from "../../../config";
import { waitForIceCandidates } from "./rtc-ice";

const { iceHostGraceMs, iceGatherTimeoutMs, addressDialTimeoutMs, readyTimeoutMs } = CONNECTION_CONFIG;
const turn = [{ urls: ["stun:example.test", "turns:example.test"] }];

function gathering(servers: RTCIceServer[] = []) {
  const pc = Object.assign(new EventTarget(), {
    localDescription: { sdp: "v=0\r\n" },
    iceGatheringState: "gathering",
  });
  const controller = new AbortController();
  const result = waitForIceCandidates(pc as RTCPeerConnection, servers, controller.signal);
  const add = (type: RTCIceCandidateType) => {
    pc.localDescription.sdp += `a=candidate:1 1 udp 1 192.0.2.1 10000 typ ${type}\r\n`;
    pc.dispatchEvent(new Event("icecandidate"));
  };
  return { pc, controller, result, add };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it("leaves time to exchange both descriptions and authenticate before trying other addresses", () => {
  expect(addressDialTimeoutMs).toBeGreaterThan(2 * iceGatherTimeoutMs);
  expect(readyTimeoutMs).toBeGreaterThan(addressDialTimeoutMs);
});

it("can signal host addresses when STUN never finishes", async () => {
  const { add, result } = gathering([{urls: "stun:example.test"}]);
  const sent = vi.fn();
  void result.then(sent);
  add("host");
  await vi.advanceTimersByTimeAsync(iceHostGraceMs - 1);
  expect(sent).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(sent).toHaveBeenCalledWith("ready");
  expect(vi.getTimerCount()).toBe(0);
});

it("uses a mapped address without waiting for remaining STUN servers", async () => {
  const { add, result } = gathering();
  add("host");
  add("srflx");
  await expect(result).resolves.toBe("ready");
  expect(vi.getTimerCount()).toBe(0);
});

it("gives a configured TURN server a chance to allocate a relay", async () => {
  const { add, result } = gathering(turn);
  const sent = vi.fn();
  void result.then(sent);
  add("host");
  add("srflx");
  await vi.advanceTimersByTimeAsync(iceGatherTimeoutMs - 1);
  expect(sent).not.toHaveBeenCalled();
  add("relay");
  await expect(result).resolves.toBe("ready");
  expect(vi.getTimerCount()).toBe(0);
});

it("uses available candidates at the deadline even when a TURN server stalls", async () => {
  const { add, result } = gathering(turn);
  add("host");
  await vi.advanceTimersByTimeAsync(iceGatherTimeoutMs);
  await expect(result).resolves.toBe("partial");
});

it("does not send an empty description at the host grace deadline", async () => {
  const { result } = gathering();
  const failed = expect(result).rejects.toThrow("连接地址");
  await vi.advanceTimersByTimeAsync(iceHostGraceMs);
  expect(vi.getTimerCount()).toBe(1);
  await vi.advanceTimersByTimeAsync(iceGatherTimeoutMs - iceHostGraceMs);
  await failed;
});

it("returns as soon as gathering completes and cancels both timers", async () => {
  const { pc, result, add } = gathering();
  add("host");
  pc.iceGatheringState = "complete";
  pc.dispatchEvent(new Event("icegatheringstatechange"));
  await expect(result).resolves.toBe("complete");
  expect(vi.getTimerCount()).toBe(0);
});

it("ignores late candidates from an aborted attempt", async () => {
  const { pc, controller, result, add } = gathering();
  const remove = vi.spyOn(pc, "removeEventListener");
  controller.abort();
  add("srflx");
  await expect(result).rejects.toBe(controller.signal.reason);
  expect(vi.getTimerCount()).toBe(0);
  expect(remove).toHaveBeenCalledTimes(2);
});
