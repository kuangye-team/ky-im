import { ArrowRight, ChevronRight, Hash, UserRoundPlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ChatSnapshot, Profile } from "../core/types";
import { deviceLabel } from "../core/profile";
import { useTheme } from "../theme";
import { ThemeCourier, ThemeImage, TideScene } from "./ThemeImage";
import { Avatar, peerName } from "./Avatar";
import { OwnNumber } from "./OwnNumber";

type WelcomeProps = {
  snap: ChatSnapshot;
  peers: Profile[];
  onInvite: () => void;
  onNearby: () => void;
  onNumber?: () => void;
  onOpen: (peer: Profile) => void;
  onNotice: (message: string) => void;
  compact?: boolean;
};

export function Welcome({ snap, peers, onInvite, onNearby, onNumber, onOpen, onNotice, compact }: WelcomeProps) {
  const { t } = useTranslation();
  const { id } = useTheme();
  const mint = id === "mint";
  return <section className={compact ? "welcome welcome-compact" : "welcome"}>
    {id === "tide" && <TideScene />}
    {id === "sky" && !compact && <div className="coastal-scene" aria-hidden="true">
      <ThemeImage className="cloud west" theme="sky" name="west" />
      <ThemeImage className="cloud east" theme="sky" name="east" />
      <ThemeImage className="coast" theme="sky" name="coast" />
    </div>}
    <div className="welcome-main">
      <ThemeCourier theme={id} />
      <h2>{t(compact ? "还没有发现设备" : mint ? "想和谁聊聊？" : "分享给身边的人")}</h2>
      <p>{t(compact ? "在另一台设备上打开蜂鸟。" : "连上同一个 Wi-Fi，就能和朋友聊天、传文件。")}</p>
      <div className="welcome-buttons">
        <button className="primary-button" aria-label={t("邀请朋友加入")} onClick={onInvite}>
          <UserRoundPlus size={18} />{t("邀请朋友")}
        </button>
        {mint && onNumber && !compact
          ? <button className="lookup" onClick={onNumber}><Hash size={17} />{t("输入蜂鸟号")}</button>
          : <button className="text-button" onClick={onNearby}>{t(compact ? "使用帮助" : "查看在线设备")}<ArrowRight size={17} /></button>}
      </div>
      {mint && !compact && (peers.length ? <section className="welcome-devices">
        <header>
          <ThemeImage theme="mint" name="spark" />
          <h3>{t("在线设备")}</h3>
          <button onClick={onNearby}>{t("查看全部")}<ChevronRight size={15} /></button>
        </header>
        <div className="welcome-peers">
          {peers.slice(0, 3).map(peer => <button key={peer.id} onClick={() => onOpen(peer)}>
            <Avatar peer={peer} online />
            <span><strong>{peerName(peer, snap)}</strong><small>{deviceLabel(peer)}</small></span>
          </button>)}
        </div>
      </section> : onNumber && snap.profile.numericId && <div className="welcome-number">
        <ThemeImage theme="mint" name="letter" />
        <OwnNumber compact numericId={snap.profile.numericId} onNotice={onNotice} />
        <button onClick={onNearby}>{t("查看在线设备")}<ChevronRight size={15} /></button>
      </div>)}
    </div>
  </section>;
}
