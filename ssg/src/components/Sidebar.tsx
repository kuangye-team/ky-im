import { CircleHelp, ChevronRight, HardDrive, History, MessageCircle, PanelLeftClose, PanelLeftOpen, Settings, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import brandSvg from "../assets/favicon.svg?raw";
import type { ChatEngine } from "../core";
import type { ChatSnapshot } from "../core/types";
import { deviceLabel } from "../core/profile";
import { useTheme } from "../theme";
import { ThemeImage } from "./ThemeImage";
import { AndroidUpdateBadge } from "./AndroidVersion";
import { Avatar } from "./Avatar";
import { MyStatus } from "./MyStatus";

const destinations = [
  ["chat", "聊天消息", "消息", MessageCircle, "message"],
  ["nearby", "在线设备", "设备", Users, "devices"],
  ["history", "聊天记录", "记录", History, "history"],
  ["storage", "存储管理", "存储", HardDrive, "folder"],
] as const;

type Target = typeof destinations[number][0] | "settings";
export function Sidebar({ engine, snap, view, count, unread, drawer, folded, onFold, onView, onProfile, onAbout }: {
  engine: ChatEngine;
  snap: ChatSnapshot;
  view: string;
  count: number;
  unread: number;
  drawer: boolean;
  folded: boolean;
  onFold: () => void;
  onView: (view: Target) => void;
  onProfile: () => void;
  onAbout: () => void;
}) {
  const { t } = useTranslation();
  const { id } = useTheme();
  const foldLabel = t(folded ? "展开侧栏" : "收起侧栏");
  const device = deviceLabel(snap.profile);
  return <aside className={drawer ? "sidebar tablet-open" : "sidebar"}>
    <header className="topbar">
      <div className="brand-row">
        <Link className="brand" to="/" aria-label={t("蜂鸟首页")}>
          <span className="brand-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: brandSvg }} />
          <span className="full-label">{t("蜂鸟")}</span>
        </Link>
        <button className="icon-button fold-button" aria-label={foldLabel} title={foldLabel} aria-expanded={!folded} onClick={onFold}>
          {folded ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      <div className="sidebar-identity">
        <button className="my-profile" onClick={onProfile} aria-label={t("个人资料")} title={snap.profile.name}>
          <Avatar peer={snap.profile} />
          <span className="profile-copy full-label">
            <strong>{snap.profile.name}</strong>
            <small>{engine.supportsNumericIds ? t("蜂鸟号") + " " + (snap.profile.numericId || "—") : device}</small>
          </span>
          <ChevronRight className="full-label" size={14} />
        </button>
        <div className="sidebar-status">
          <MyStatus snap={snap} engine={engine} />
          {engine.supportsNumericIds && <span className="full-label" title={device}>{device}</span>}
        </div>
      </div>
    </header>
    <nav className="main-nav" aria-label={t("主导航")}>
      {destinations.map(([key, label, short, Icon, asset]) =>
        <button key={key} aria-label={t(label)} title={t(label)} className={view === key ? "active" : ""}
          aria-current={view === key ? "page" : undefined} onClick={() => onView(key)}>
          {id === "mint" ? <ThemeImage theme="mint" name={asset} /> : <Icon size={19} />}
          <span className="full-label">{t(label)}</span><span className="short-label">{t(short)}</span>
          {key === "chat" && unread > 0 && <b>{unread > 99 ? "99+" : unread}</b>}
          {key === "nearby" && <small className="full-label">{count}</small>}
        </button>)}
    </nav>
    {id === "paper" && !folded && <ThemeImage className="sidebar-courier" theme={id} name="courier" />}
    <div className="sidebar-bottom">
      <button className={view === "settings" ? "active" : ""} onClick={() => onView("settings")}>
        <Settings size={18} />{t("系统设置")}
      </button>
      <button aria-label={import.meta.env.VITE_ANDROID ? undefined : t("帮助与关于")} title={t("帮助与关于")} aria-haspopup="dialog" onClick={onAbout}>
        <CircleHelp size={18} /><span className="full-label">{t("帮助与关于")}</span><span className="short-label">{t("使用帮助")}</span>
        {import.meta.env.VITE_ANDROID && <AndroidUpdateBadge />}
      </button>
    </div>
  </aside>;
}
