import { expect, test } from "@playwright/test";

test("a stalled ICE gathering state does not block LAN chat or trigger duplicate probes on resume", async ({ browser, baseURL }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const [a, b] = await Promise.all(contexts.map(c => c.newPage()));
    for (const [index, page] of [a, b].entries()) {
      await page.addInitScript(() => {
        // Keep real LAN candidates and data channels, but simulate a server that never finishes gathering.
        window.RTCPeerConnection = class extends RTCPeerConnection {
          get iceGatheringState(): RTCIceGatheringState { return "gathering"; }
        };
      });
      await page.goto(`${baseURL}/tests/browser/p2p.html`);
      await page.evaluate(i => (window as any).start("Resume " + i, "web", "rtc"), index);
    }
    for (const page of [a, b])
      await expect.poll(() => page.evaluate(() => (window as any).engine.getSnapshot().peers.length)).toBe(1);
    await a.evaluate(async () => {
      const e = (window as any).engine;
      await e.selectPeer(e.getSnapshot().peers[0]);
    });
    await expect.poll(() => a.evaluate(() => {
      const snap = (window as any).engine.getSnapshot();
      return snap.peerStates[snap.activePeerId];
    }), { timeout: 6000 }).toBe("connected");
    const probes = await a.evaluate(async () => {
      const e = (window as any).engine;
      const channel = e.network.transport.channels.get(e.getSnapshot().activePeerId);
      const probe = channel.probe.bind(channel);
      let count = 0;
      channel.probe = (...args: unknown[]) => { count++; return probe(...args); };
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("online"));
      await new Promise(resolve => setTimeout(resolve, 500));
      await e.sendText("after resume");
      return count;
    });
    expect(probes).toBe(1);
    await expect.poll(() => a.evaluate(() => (window as any).engine.getSnapshot().messages[0]?.status)).toBe("delivered");
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

for (const kinds of [["web", "web"], ["desktop", "web"], ["web", "desktop"], ["desktop", "desktop"]]) {
  test(`${kinds.join(" → ")}: standard probes return RTT without application messages`, async ({ browser, baseURL }) => {
    const contexts = await Promise.all(kinds.map(() => browser.newContext()));
    const pages = await Promise.all(contexts.map(context => context.newPage()));
    try {
      for (const [index, page] of pages.entries()) {
        await page.goto(`${baseURL}/tests/browser/p2p.html`);
        await page.evaluate(({ kind, index }) => (window as any).start(`Probe ${index}`, kind, "rtc"), { kind: kinds[index], index });
      }
      for (const page of pages) {
        await expect.poll(() => page.evaluate(() => (window as any).engine.getSnapshot().peers.length)).toBe(1);
        await page.evaluate(() => {
          const engine = (window as any).engine;
          return engine.selectPeer(engine.getSnapshot().peers[0]);
        });
      }
      await pages[0].evaluate(() => (window as any).engine.transfers.sendText("ready"));
      await expect.poll(() => pages[0].evaluate(() => (window as any).engine.getSnapshot().messages[0]?.status)).toBe("delivered");
      for (const page of pages) await page.evaluate(() => {
        const e = (window as any).engine;
        const channel = e.network.transport.channels.get(e.getSnapshot().activePeerId);
        const answered = channel.onpinganswered;
        (window as any).answeredCount = 0;
        channel.onpinganswered = (at: number) => {
          (window as any).answeredCount++;
          answered(at);
        };
      });
      const results = await Promise.all(pages.map(page => page.evaluate(async () => {
        const engine = (window as any).engine;
        const channel = engine.network.transport.channels.get(engine.getSnapshot().activePeerId);
        const frames: unknown[] = [];
        const send = channel.send.bind(channel);
        channel.send = (data: unknown) => { frames.push(data); send(data); };
        const health = await channel.probe(AbortSignal.timeout(channel.probeTimeoutMs ?? 8000));
        return { ...health, frames };
      })));
      for (const result of results) {
        expect(Number.isFinite(result.roundTripMs)).toBe(true);
        expect(result.roundTripMs).toBeGreaterThanOrEqual(0);
        expect(result.ageMs).toBeGreaterThanOrEqual(0);
        expect(result.ageMs).toBeLessThan(8000);
        expect(result.frames).toEqual([]);
      }
      for (const page of pages)
        await expect.poll(() => page.evaluate(() => (window as any).answeredCount)).toBeGreaterThan(0);
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
  });
}
