import { isRuntimeInfo } from "./capabilities";
import { isClientType, isDevice } from "../device-platform";
import type { Profile } from "./types";
import { validFolderName, validPath } from "./folders";
import {
  MAX_FILE_CHUNK_BYTES,
  FOLDER_CONFIG,
  MAX_CONTROL_BYTES,
  MAX_TRANSFER_SIZE,
  MAX_TEXT_BYTES,
  PROFILE_BIO_MAX_LENGTH,
} from "../config";

export {
  CHUNK_SIZE,
  MAX_CONTROL_BYTES,
  MAX_BUFFERED_FILE_BYTES,
  MAX_TEXT_BYTES,
} from "../config";
// 以下为线协议布局，不是部署配置；修改需要同时升级通信双方。
export const HEADER_SIZE = 44;
const MAGIC = 0x534e4431;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // randomUUID needs HTTPS in some browsers; getRandomValues also works on HTTP LAN origins.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type ControlPacket =
  | { type: "receipt-query"; id: string }
  | { type: "receipt"; id: string; status: "unknown" | "receiving" | "complete" }
  | {
      type: "folder-start";
      id: string;
      fileName: string;
      size: number;
      fileCount: number;
      directoryCount: number;
      createdAt: number;
    }
  | { type: "folder-end"; id: string }
  | {
      type: "folder-entry";
      id: string;
      index: number;
      path: string;
      kind: "directory" | "file";
      size: number;
    }
  | {
      type: "folder-entry-ready" | "folder-entry-end" | "folder-entry-saved";
      id: string;
      index: number;
    }
  | { type: "text"; id: string; text: string; createdAt: number }
  | {
      type: "file-start";
      id: string;
      kind: "image" | "file";
      fileName: string;
      mimeType: string;
      size: number;
      createdAt: number;
    }
  | { type: "file-end"; id: string }
  | { type: "file-accept"; id: string; streaming?: boolean }
  | { type: "file-resume"; id: string; request: string }
  | { type: "file-resumed"; id: string; request: string; received: number; sequence: number; folder?: { index: number; offset?: number }; complete?: true }
  | { type: "file-hold"; id: string; active: boolean }
  | { type: "file-progress"; id: string; received: number }
  | { type: "ack"; id: string }
  | { type: "transfer-error"; id: string; message: string; code?: "busy" };

export function parseControlPacket(raw: string): ControlPacket | null {
  if (
    raw.length > MAX_CONTROL_BYTES ||
    encoder.encode(raw).byteLength > MAX_CONTROL_BYTES
  )
    return null;
  let packet: unknown;
  try {
    packet = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!packet || typeof packet !== "object") return null;
  const p = packet as Record<string, unknown>;
  if (typeof p.id !== "string" || !uuidPattern.test(p.id)) return null;
  if (p.type === "receipt-query") return { type: p.type, id: p.id };
  if (p.type === "receipt" && ["unknown", "receiving", "complete"].includes(String(p.status)))
    return { type: p.type, id: p.id, status: p.status as "unknown" | "receiving" | "complete" };
  if (p.type === "folder-end")
    return { type: p.type, id: p.id };
  if (
    typeof p.index === "number" &&
    Number.isSafeInteger(p.index) &&
    p.index >= 0 &&
    p.index < FOLDER_CONFIG.maxEntries
  ) {
    if (
      p.type === "folder-entry-ready" ||
      p.type === "folder-entry-end" ||
      p.type === "folder-entry-saved"
    )
      return { type: p.type, id: p.id, index: p.index };
    if (
      p.type === "folder-entry" &&
      validPath(p.path) &&
      (p.kind === "directory" || p.kind === "file") &&
      typeof p.size === "number" &&
      Number.isSafeInteger(p.size) &&
      p.size >= 0 &&
      p.size <= MAX_TRANSFER_SIZE &&
      (p.kind === "file" || p.size === 0)
    )
      return {
        type: p.type,
        id: p.id,
        index: p.index,
        path: p.path,
        kind: p.kind,
        size: p.size,
      };
  }
  if (p.type === "file-hold" && typeof p.active === "boolean")
    return { type: p.type, id: p.id, active: p.active };
  if ((p.type === "file-resume" || p.type === "file-resumed") &&
      typeof p.request === "string" && uuidPattern.test(p.request)) {
    if (p.type === "file-resume") return { type: p.type, id: p.id, request: p.request };
    if (typeof p.received === "number" && Number.isSafeInteger(p.received) &&
        p.received >= 0 && p.received <= MAX_TRANSFER_SIZE &&
        typeof p.sequence === "number" && Number.isInteger(p.sequence) &&
        p.sequence >= 0 && p.sequence <= 2 ** 32) {
      let folder: { index: number; offset?: number } | undefined;
      if (p.folder !== undefined) {
        const entry = p.folder as Record<string, unknown>;
        if (!entry || typeof entry.index !== "number" || !Number.isSafeInteger(entry.index) ||
          entry.index < 0 || entry.index > FOLDER_CONFIG.maxEntries) return null;
        const offset = entry.offset;
        if (offset !== undefined && (typeof offset !== "number" || !Number.isSafeInteger(offset) ||
          offset < 0 || offset > p.received)) return null;
        folder = { index: entry.index, ...(offset === undefined ? {} : { offset }) };
      }
      return { type: p.type, id: p.id, request: p.request, received: p.received,
        sequence: p.sequence, ...(folder ? { folder } : {}), ...(p.complete === true ? { complete: true } : {}) };
    }
    return null;
  }
  if (p.type === "file-accept")
    return {
      type: p.type,
      id: p.id,
      ...(p.streaming === true ? { streaming: true } : {}),
    };
  if (p.type === "ack" || p.type === "file-end")
    return { type: p.type, id: p.id };
  if (
    p.type === "file-progress" &&
    typeof p.received === "number" &&
    Number.isSafeInteger(p.received) &&
    p.received >= 0 &&
    p.received <= MAX_TRANSFER_SIZE
  )
    return { type: p.type, id: p.id, received: p.received };
  if (
    p.type === "transfer-error" &&
    typeof p.message === "string" &&
    p.message.length <= 250
  )
    return {
      type: p.type, id: p.id, message: p.message,
      // Older receivers only sent the fixed error text.
      ...(p.code === "busy" || (p.code === undefined && p.message === "接收任务过多，请稍后重试")
        ? { code: "busy" as const } : {}),
    };
  if (
    typeof p.createdAt !== "number" ||
    !Number.isSafeInteger(p.createdAt) ||
    p.createdAt < 0
  )
    return null;
  if (
    p.type === "text" &&
    typeof p.text === "string" &&
    p.text.trim() &&
    encoder.encode(p.text).byteLength <= MAX_TEXT_BYTES
  ) {
    return { type: "text", id: p.id, text: p.text, createdAt: p.createdAt };
  }
  if (
    p.type === "folder-start" &&
    validFolderName(p.fileName) &&
    typeof p.size === "number" &&
    Number.isSafeInteger(p.size) &&
    p.size >= 0 &&
    p.size <= MAX_TRANSFER_SIZE &&
    typeof p.fileCount === "number" &&
    Number.isSafeInteger(p.fileCount) &&
    p.fileCount >= 0 &&
    typeof p.directoryCount === "number" &&
    Number.isSafeInteger(p.directoryCount) &&
    p.directoryCount >= 0 &&
    p.fileCount + p.directoryCount <= FOLDER_CONFIG.maxEntries &&
    (p.fileCount > 0 || p.size === 0)
  )
    return {
      type: p.type,
      id: p.id,
      fileName: p.fileName,
      size: p.size,
      fileCount: p.fileCount,
      directoryCount: p.directoryCount,
      createdAt: p.createdAt,
    };
  if (
    p.type === "file-start" &&
    (p.kind === "image" || p.kind === "file") &&
    typeof p.fileName === "string" &&
    p.fileName.length > 0 &&
    p.fileName.length <= 255 &&
    typeof p.mimeType === "string" &&
    p.mimeType.length <= 128 &&
    typeof p.size === "number" &&
    Number.isSafeInteger(p.size) &&
    p.size >= 0 &&
    p.size <= MAX_TRANSFER_SIZE
  ) {
    return {
      type: p.type,
      id: p.id,
      kind: p.kind,
      fileName: p.fileName,
      mimeType: p.mimeType,
      size: p.size,
      createdAt: p.createdAt,
    };
  }
  return null;
}

export function encodeChunk(
  id: string,
  sequence: number,
  data: ArrayBuffer | Uint8Array<ArrayBuffer>,
): ArrayBuffer {
  if (
    !uuidPattern.test(id) ||
    !Number.isInteger(sequence) ||
    sequence < 0 ||
    sequence >= 2 ** 32 ||
    data.byteLength > MAX_FILE_CHUNK_BYTES ||
    !data.byteLength
  )
    throw new Error("无效的数据块");
  const buffer = new ArrayBuffer(HEADER_SIZE + data.byteLength);
  const view = new DataView(buffer);
  view.setUint32(0, MAGIC);
  encoder.encodeInto(id, new Uint8Array(buffer, 4, 36));
  view.setUint32(40, sequence);
  new Uint8Array(buffer, HEADER_SIZE).set(data instanceof Uint8Array ? data : new Uint8Array(data));
  return buffer;
}

/** The receiver owns this complete frame. Keep the payload view until the file writer consumes it. */
export function decodeChunk(
  buffer: ArrayBuffer,
): { id: string; sequence: number; data: Uint8Array<ArrayBuffer> } | null {
  if (
    buffer.byteLength <= HEADER_SIZE ||
    buffer.byteLength > HEADER_SIZE + MAX_FILE_CHUNK_BYTES
  )
    return null;
  const view = new DataView(buffer);
  if (view.getUint32(0) !== MAGIC) return null;
  const id = decoder.decode(new Uint8Array(buffer, 4, 36));
  if (!uuidPattern.test(id)) return null;
  return {
    id,
    sequence: view.getUint32(40),
    data: new Uint8Array(buffer, HEADER_SIZE),
  };
}

export function isProfile(value: unknown): value is Profile {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  return (
    isRuntimeInfo(p) &&
    typeof p.id === "string" &&
    (uuidPattern.test(p.id) || /^12D3KooW[1-9A-HJ-NP-Za-km-z]{44}$/.test(p.id)) &&
    (p.revision === undefined || Number.isSafeInteger(p.revision) && (p.revision as number) > 0) &&
    (p.extend === undefined || (p.extend !== null && typeof p.extend === "object" && !Array.isArray(p.extend))) &&
    (p.numericId === undefined || isNumericId(p.numericId)) &&
    typeof p.name === "string" &&
    p.name.trim().length > 0 &&
    Array.from(p.name).length <= 48 &&
    typeof p.bio === "string" &&
    p.bio.length <= PROFILE_BIO_MAX_LENGTH &&
    typeof p.color === "string" &&
    /^#[0-9a-f]{6}$/i.test(p.color) &&
    typeof p.avatar === "string" &&
    p.avatar.length > 0 &&
    p.avatar.length <= 16 &&
    (p.device === undefined || isDevice(p.device)) &&
    isClientType(p.clientType)
  );
}

export function isNumericId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{5}$/.test(value);
}
