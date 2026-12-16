import { CONNECTION_CONFIG } from "../../../config";
import { isTurnServer } from "../../../ice-servers";

// Each signaling route carries one offer and one answer. Only candidates already
// in localDescription can reach the peer, even if ICE gathering continues.
export function waitForIceCandidates(pc: RTCPeerConnection, servers: RTCIceServer[], signal: AbortSignal) {
  const wantsRelay = servers.some(server => [server.urls].flat().some(isTurnServer));
  return new Promise<"complete" | "ready" | "partial">((resolve, reject) => {
    signal.throwIfAborted();
    let allowHost = false;
    const grace = setTimeout(() => {
      allowHost = true;
      check();
    }, CONNECTION_CONFIG.iceHostGraceMs);
    const deadline = setTimeout(() => check(true), CONNECTION_CONFIG.iceGatherTimeoutMs);
    function cleanup() {
      clearTimeout(grace);
      clearTimeout(deadline);
      signal.removeEventListener("abort", abort);
      pc.removeEventListener("icecandidate", changed);
      pc.removeEventListener("icegatheringstatechange", changed);
    }
    function abort() {
      cleanup();
      reject(signal.reason);
    }
    function changed() { check(); }
    function check(expired = false) {
      const sdp = pc.localDescription?.sdp ?? "";
      const complete = pc.iceGatheringState === "complete";
      const candidate = /^a=candidate:/m.test(sdp);
      const relay = /^a=candidate:.* typ relay\b/m.test(sdp);
      const ready = relay || (!wantsRelay && (allowHost || /^a=candidate:.* typ srflx\b/m.test(sdp)));
      if (!complete && !expired && !(candidate && ready)) return;
      cleanup();
      if (!candidate) reject(new Error("暂时找不到可用的连接地址"));
      else resolve(complete ? "complete" : expired ? "partial" : "ready");
    }
    signal.addEventListener("abort", abort, { once: true });
    pc.addEventListener("icecandidate", changed);
    pc.addEventListener("icegatheringstatechange", changed);
    check();
  });
}
