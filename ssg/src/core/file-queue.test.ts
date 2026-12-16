import { describe, expect, it, vi } from "vitest";
import { TRANSFER_CONFIG } from "../config";
import { Channel, controls, peer, PeerConnection, transportFixture } from "./test-transport";
import { newId } from "./protocol";

const { setup } = transportFixture();
const limit = TRANSFER_CONFIG.maxIncomingFiles;
const files = (count: number) => Array.from({ length: count }, (_, i) => new File([String(i)], i + ".txt"));
const offers = (channel: Channel) => controls(channel).filter(p => p.type === "file-start" || p.type === "folder-start");
const reply = (channel: Channel, type: string, id: unknown, message?: string) =>
  channel.receive(JSON.stringify({ type, id, message }));

describe("outgoing file queue", () => {
  it("shares slots across batches and folders, holding them until the save receipt", async () => {
    const { engine, channel, storage } = await setup();
    Object.assign(storage, { createFolderDestination: vi.fn() });
    const batch = files(limit + 1);
    const read = vi.spyOn(batch[limit], "slice");
    const first = engine.sendFiles(batch).catch(() => false);
    const later = engine.sendFiles([new File(["+"], "extra.txt")]).catch(() => false);
    const folder = engine.sendFolder(async () => ({ name: "folder", entries: [] }), () => {},
      new AbortController().signal).catch(() => false);
    const messages = () => engine.getSnapshot().messages;
    await vi.waitFor(() => expect(messages().filter(m => m.status === "queued")).toHaveLength(3));
    expect(offers(channel).map(p => p.fileName)).toEqual(batch.slice(0, limit).map(f => f.name));
    const [one, two, three] = offers(channel);
    reply(channel, "file-accept", one.id);
    await vi.waitFor(() => expect(messages()[0].status).toBe("sent"));
    expect(offers(channel)).toHaveLength(limit);
    reply(channel, "ack", one.id);
    await vi.waitFor(() => expect(offers(channel).at(-1)?.fileName).toBe(batch[limit].name));
    expect(read).not.toHaveBeenCalled();
    reply(channel, "transfer-error", two.id, "对方已拒绝接收此文件");
    await vi.waitFor(() => expect(offers(channel).at(-1)?.fileName).toBe("extra.txt"));
    await engine.cancelTransfer(String(three.id));
    await vi.waitFor(() => expect(offers(channel).at(-1)?.type).toBe("folder-start"));
    expect(offers(channel)).toHaveLength(limit + 3);
    await engine.clearHistory();
    await Promise.all([first, later, folder]);
    expect(engine.hasPendingTransfers()).toBe(false);
  });

  it("cancels and deletes waiting files without contacting the receiver or admitting another file", async () => {
    const { engine, storage, channel } = await setup();
    const sending = engine.sendFiles(files(limit + 3)).catch(() => false);
    await vi.waitFor(() => expect(engine.getSnapshot().messages).toHaveLength(limit + 3));
    const [cancel, remove, next] = engine.getSnapshot().messages.filter(m => m.status === "queued");
    await engine.cancelTransfer(cancel.id);
    expect(engine.getSnapshot().messages.find(m => m.id === cancel.id)?.status).toBe("cancelled");
    await engine.deleteMessage(remove.id);
    expect(controls(channel).some(p => p.id === cancel.id || p.id === remove.id)).toBe(false);
    expect(offers(channel)).toHaveLength(limit);
    await engine.cancelTransfer(String(offers(channel)[0].id));
    await vi.waitFor(() => expect(offers(channel).at(-1)?.id).toBe(next.id));
    await engine.deleteConversation(peer.id);
    await sending;
    expect(await storage.getMessages(peer.id)).toEqual([]);
    expect(engine.hasPendingTransfers()).toBe(false);
  });

  it("keeps text and other peers independent and drops the queue when clearing history", async () => {
    const { engine, channel, socket, storage } = await setup();
    const other = { ...peer, id: newId(), name: "另一台设备" };
    const sending = engine.sendFiles(files(limit + 4)).catch(() => false);
    await engine.sendText("hello");
    const text = controls(channel).find(p => p.type === "text")!;
    reply(channel, "ack", text.id);
    socket.receive({ type: "peer_joined", peer: other });
    await engine.selectPeer(other);
    const second = PeerConnection.instances.at(-1)!.channel;
    second.open();
    const another = engine.sendFiles(files(1)).catch(() => false);
    await vi.waitFor(() => expect(offers(second)).toHaveLength(1));
    expect(offers(channel)).toHaveLength(limit);
    await engine.clearHistory();
    await Promise.all([sending, another]);
    expect(offers(channel)).toHaveLength(limit);
    expect(controls(channel).filter(p => p.type === "transfer-error")).toHaveLength(limit);
    expect(engine.hasPendingTransfers()).toBe(false);
    expect(await storage.getMessages(peer.id)).toEqual([]);
  });

  it("retries a busy receiver with the original ID, including the older reply format", async () => {
    const { engine, channel } = await setup();
    const sending = engine.sendFiles(files(1));
    await vi.waitFor(() => expect(offers(channel)).toHaveLength(1));
    const { id } = offers(channel)[0];
    reply(channel, "transfer-error", id, "接收任务过多，请稍后重试");
    await vi.waitFor(() => expect(engine.getSnapshot().messages[0].status).toBe("queued"));
    expect(engine.hasPendingTransfers()).toBe(true);
    await vi.waitFor(() => expect(offers(channel)).toHaveLength(2), { timeout: 2500 });
    expect(offers(channel)[1]).toEqual(offers(channel)[0]);
    reply(channel, "file-accept", id);
    expect(await sending).toBe(true);
    reply(channel, "ack", id);
    await vi.waitFor(() => expect(engine.hasPendingTransfers()).toBe(false));
    expect(engine.getSnapshot().messages.map(m => m.status)).toEqual(["delivered"]);
  });

  it("interrupts a busy retry on cancellation and clears all remaining tasks on stop", async () => {
    const { engine, channel, storage } = await setup();
    const sending = engine.sendFiles(files(limit + 2)).catch(() => false);
    await vi.waitFor(() => expect(engine.getSnapshot().messages).toHaveLength(limit + 2));
    const id = engine.getSnapshot().messages[0].id;
    channel.receive(JSON.stringify({ type: "transfer-error", id, code: "busy", message: "busy" }));
    await vi.waitFor(() => expect(engine.getSnapshot().messages[0].status).toBe("queued"));
    await engine.cancelTransfer(id);
    await vi.waitFor(() => expect(offers(channel)).toHaveLength(limit + 1));
    expect(offers(channel).filter(p => p.id === id)).toHaveLength(1);
    engine.stop();
    await sending;
    await vi.waitFor(async () => expect((await storage.getMessages(peer.id)).filter(m => m.status === "failed")).toHaveLength(limit + 1));
    expect(engine.hasPendingTransfers()).toBe(false);
    expect(offers(channel)).toHaveLength(limit + 1);
  });
});
