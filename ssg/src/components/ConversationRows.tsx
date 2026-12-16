import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { ChatEngine } from "../core";
import { isPeerOnline, type ChatSnapshot, type Conversation, type Profile } from "../core/types";
import { deviceLabel } from "../core/profile";
import { getChatDrafts, subscribeChatDrafts } from "../drafts";
import { Avatar, peerName } from "./Avatar";
import { stickerLabel } from "../theme-art";
import { messageTime } from "./messageTime";

type Tab = "recent" | "online";

export function ConversationTabs({ tab, count, onChange }: {
  tab: Tab; count: number; onChange: (tab: Tab) => void;
}) {
  const { t } = useTranslation();
  return <div className="list-tabs">
    <button aria-pressed={tab === "recent"} onClick={() => onChange("recent")}>{t("最近聊天")}</button>
    <button aria-pressed={tab === "online"} onClick={() => onChange("online")}>{t("在线")} <span>{count}</span></button>
  </div>;
}

type Props = {
  engine: ChatEngine; snap: ChatSnapshot; open: (peer: Profile) => void;
  selected?: string | null; phone?: boolean;
};

export function ConversationRows({ peers, ...props }: Props & { peers: Profile[] }) {
  const drafts = useSyncExternalStore(subscribeChatDrafts, getChatDrafts);
  const conversations = new Map(props.snap.conversations.map(c => [c.peer.id, c]));
  return peers.map(peer => <RecentRow key={peer.id} {...props} peer={peer}
    conversation={conversations.get(peer.id)} draft={drafts[peer.id]} />);
}

function RecentRow({ peer, conversation, engine, snap, draft, open, selected, phone }: Props & {
  peer: Profile; conversation?: Conversation; draft?: string;
}) {
  const { t } = useTranslation();
  const online = isPeerOnline(snap, peer.id);
  const presenceId = useId();
  const [preview, setPreview] = useState("");
  const activeMessages = snap.activePeerId === peer.id ? snap.messages : null;
  useEffect(() => {
    if (!conversation) return;
    let current = true;
    void engine.getConversationPreview(peer.id).then(message => {
      if (!current) return;
      const sticker = message && stickerLabel(message);
      const text = sticker ? t("贴纸 · {{name}}", { name: t(sticker) })
        : message?.text || message?.fileName || (message ? t(message.kind === "image" ? "图片" : "文件") : "");
      setPreview(text.slice(0, 160));
    }).catch(() => { if (current) setPreview(""); });
    return () => { current = false; };
  }, [engine, peer.id, conversation?.updatedAt, activeMessages, t]);
  const name = peerName(peer, snap);
  const presence = t(online ? "在线" : "离线", { ns: "components" });
  return <button className={`peer-row${phone ? " phone-peer" : ""}${selected === peer.id ? " selected" : ""}`}
    onClick={() => open(peer)} aria-label={t("与 {{value}} 聊天", { value: name })} aria-describedby={presenceId}
    title={`${name} · ${presence} · ${deviceLabel(peer)}`}>
    <Avatar peer={peer} online={online} />
    <span className="peer-copy">
      <span className="peer-name"><strong>{name}</strong><small id={presenceId}>{presence}</small></span>
      <small>{draft ? <><em>{t("草稿")}</em> {draft}</> : (conversation && preview) || deviceLabel(peer)}</small>
    </span>
    {conversation && <span className="peer-end">
      <time>{messageTime(conversation.updatedAt)}</time>
      {conversation.unread > 0 && <b>{conversation.unread}</b>}
    </span>}
  </button>;
}
