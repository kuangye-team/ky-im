import type { Message } from "./core/types";
export const stickers = [
  ["cats", "贴贴"], ["coffee", "喝一杯"], ["letter", "来信啦"], ["bunny", "小兔子"], ["tuxedo", "好奇"],
  ["flower", "送你一朵花"], ["cat", "晚安"], ["planet", "漫游星球"], ["bird", "蜂鸟"], ["sunflower", "好心情"],
] as const;

export const stickerFile = (key: string) => `hummingbird-${key}.webp`;

// Only change presentation. The image still comes from the received attachment
// and follows the same consent, storage and download rules as any other photo.
export function stickerLabel(message: Message) {
  if (message.kind !== "image" || message.mimeType !== "image/webp") return;
  return stickers.find(([key]) => message.fileName === stickerFile(key))?.[1];
}
