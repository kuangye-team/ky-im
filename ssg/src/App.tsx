import { PhoneDevices, PhoneMe, PhoneMessages, PhoneTabs } from "./components/PhoneHome";
import { useMobileLayout, usePhoneOverlayBack } from "./mobile-layout";
import { deviceLabel } from "./core/profile";
import { ClientAccess } from "./components/ClientAccess";
import { handleExternalLinkClick } from "./external-links";
import { DesktopVersion } from "./components/DesktopVersion";
import { AndroidVersion } from "./components/AndroidVersion";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { i18n } from "./i18n";
import { LanguageSelector } from "./components/LanguageSelector";
import { ThemeSelector } from "./components/ThemeSelector";
import { useCompatibilityHelp } from "./components/CompatibilityHelp";
import { translateError } from "./localizeError";
import "./i18n.css";
import { useLayoutEffect, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  Menu,
  ArrowRight,
  ArrowUpRight,
  PanelLeftOpen,
  ExternalLink,
  HardDrive,
  Info,
  LoaderCircle,
  MessageCircle,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  Wifi,
  X,
} from "lucide-react";
import type { ChatEngine } from "./core";
import { isPeerOnline } from "./core/types";
import type { Profile, Message } from "./core/types";
import { AttachmentActionsContext, type AttachmentToOpen, type FilePreview } from "./components/attachmentActions";
import { AttachmentPreview } from "./components/AttachmentPreview";
import { TextAttachmentPreview } from "./components/TextAttachmentPreview";
import { Modal } from "./components/Modal";
import { RefreshGuard } from "./components/RefreshGuard";
import { ContactActions } from "./components/ContactActions";
import { ContactCopyButton } from "./components/ContactCopyButton";
import { siteInfo } from "./site-info";
import { HistoryPage } from "./components/HistoryPage";
import { SystemSettings } from "./components/SystemSettings";
import { StoragePage } from "./components/StoragePage";
import { ForwardMessageModal } from "./components/ForwardMessageModal";
import { download as saveBlob } from "./components/fileDownloads";
import { LegalLinks, LicensesPage, PrivacyPage } from "./components/Legal";
import { UpdateBanner } from "./components/UpdateBanner";
import { DesktopUpdateDialog } from "./components/DesktopUpdateDialog";
import { isDesktop } from "./core/network/settings";
import { Avatar, DeviceIcon, peerName } from "./components/Avatar";
import { Sidebar } from "./components/Sidebar";
import { ConversationRows, ConversationTabs } from "./components/ConversationRows";
import { ContactDetails, SharedFiles } from "./components/ContactDetails";
import { Welcome } from "./components/Welcome";
import { ChatPanel } from "./components/ChatPanel";
import { InviteModal } from "./components/InviteModal";
import { ProfileForm, ProfileModal } from "./components/ProfileModal";
import { RuntimeLogsPage } from "./components/RuntimeLogs";

type View =
  | "chat"
  | "me"
  | "profile"
  | "contact"
  | "files"
  | "logs"
  | "nearby"
  | "history"
  | "storage"
  | "settings"
  | "licenses"
  | "privacy";
const pageNames: Record<View, string> = {
  chat: "聊天消息",
  me: "我的",
  profile: "个人资料",
  contact: "联系人资料",
  files: "聊天文件",
  logs: "运行日志",
  nearby: "在线设备",
  history: "聊天记录",
  storage: "存储管理",
  settings: "系统设置",
  licenses: "开源许可",
  privacy: "隐私协议",
};
const phonePageNames = { ...pageNames, chat: "消息", nearby: "设备", storage: "存储空间", settings: "连接设置" };
function currentView(pathname: string): View {
  const path = pathname.replace(/^\/|\/$/g, "");
  return Object.hasOwn(pageNames, path) ? path as View : "chat";
}

export function App({ engine }: { engine: ChatEngine }) {
  const { t } = useTranslation();
  const snap = useSyncExternalStore(
    (callback) => engine.subscribe(callback),
    () => engine.getSnapshot(),
  );
  const location = useLocation();
  const navigate = useNavigate();
  const layout = useMobileLayout();
  const phone = layout === "phone";
  usePhoneOverlayBack(phone, location.key);
  const view = currentView(location.pathname);
  const chatId = ["chat", "contact", "files", "logs"].includes(view) ? new URLSearchParams(location.search).get("chat") : null;
  const [drawer, setDrawer] = useState(false);
  const scrollPositions = useRef(new Map<string, number>());
  const [inviteMode, setInviteMode] = useState<"share" | "number" | "both">("both");
  const pageTitle = t((phone ? phonePageNames : pageNames)[view]);
  const desktopProfile = !phone && view === "me";
  const setView = (next: View) => {
    const resume = next === "chat" && view !== "chat" && layout === "desktop" && activePeer;
    const path = resume ? "/?chat=" + encodeURIComponent(resume.id) : next === "chat" ? "/" : `/${next}`;
    setDrawer(false);
    if (location.pathname !== path || location.search) void navigate(path, { replace: !!window.history.state?.phoneOverlay });
  };
  const [filter, setFilter] = useState("");
  const [listTab, setListTab] = useState<"recent" | "online">("recent");
  const [modal, setModal] = useState<
    "profile" | "invite" | "help" | "clear" | "delete" | "contact" | null
  >(null);
  const [details, setDetails] = useState(false);
  const [folded, setFolded] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (phone || view !== "chat") return;
    function focusSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k" &&
          !document.querySelector('[role="dialog"]') && searchInput.current?.offsetWidth) {
        event.preventDefault();
        searchInput.current.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [phone, view]);
  const mobileChat = !!chatId;
  const back = (fallback: string) => {
    if (location.state?.parent) void navigate(-1);
    else void navigate(fallback, { replace: true });
  };
  const peerSubpage = view === "contact" || view === "files" || (view === "logs" && !!chatId);
  const tabPage = view === "me" || view === "chat" || view === "nearby";
  const showBackbar = !tabPage && (phone || peerSubpage || view === "logs" || view === "profile");
  const subpageParent = peerSubpage ? (chatId ? "/?chat=" + encodeURIComponent(chatId) : "/") : "/me";
  const openPeerPage = (page: "contact" | "files" | "logs", peer: Profile) => {
    void navigate(`/${page}?chat=${encodeURIComponent(peer.id)}`, {
      state: { parent: location.pathname + location.search },
      replace: !!window.history.state?.phoneOverlay,
    });
  };
  const [toast, setToast] = useState<{ message: string; source: "notice" | "error" } | null>(null);
  const busyTransferring = engine.hasPendingTransfers();
  useEffect(() => {
    if (!import.meta.env.VITE_ANDROID || view !== "nearby" || !engine.needsNearbyPermission || busyTransferring) return;
    let active = true;
    async function enableNearby() {
      const { nearbyPermission } = await import("./android-nearby");
      if (!active) return;
      const allowed = await nearbyPermission("automatic");
      if (allowed && active && engine.needsNearbyPermission && !engine.hasPendingTransfers()) {
        await engine.configureNetwork(engine.networkSettings);
      }
    }
    void enableNearby().catch(error => {
      if (active) setToast({ message: error instanceof Error ? error.message : "操作未完成，请重试", source: "error" });
    });
    return () => { active = false; };
  }, [view, engine, engine.needsNearbyPermission, busyTransferring]);
  const compatibilityHelp = useCompatibilityHelp();
  const [deleteTarget, setDeleteTarget] = useState<Message | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [forwardTarget, setForwardTarget] = useState<Message | null>(null);
  const [preview, setPreview] = useState<FilePreview | null>(null);
  const [fileToOpen, requestOpen] = useState<AttachmentToOpen | null>(null);
  const attachmentActions = useMemo(() => ({ preview, setPreview, requestOpen }), [preview]);
  const workspaceRef = useRef<HTMLElement>(null);
  const legalPage = view === "licenses" || view === "privacy";
  const focusPageTitle = () => workspaceRef.current?.querySelector<HTMLElement>("h1")?.focus();
  useEffect(() => {
    setModal(null);
    setDrawer(false);
  }, [location.key]);
  useLayoutEffect(() => {
    workspaceRef.current?.scrollTo(0, phone ? scrollPositions.current.get(location.key) || 0 : 0);
    if (legalPage) focusPageTitle();
  }, [legalPage, location.key, phone]);
  const activePeer =
    snap.peers.find((p) => p.id === snap.activePeerId) ||
    snap.conversations.find((c) => c.peer.id === snap.activePeerId)?.peer;
  const routedPeer = chatId ? snap.peers.find(p => p.id === chatId) ?? snap.conversations.find(c => c.peer.id === chatId)?.peer : undefined;
  const restoredChat = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!chatId || view === "logs") { restoredChat.current = null; return; }
    if (!routedPeer || restoredChat.current === chatId) return;
    restoredChat.current = chatId;
    if (engine.getSnapshot().activePeerId !== chatId) void engine.selectPeer(routedPeer).catch(() => {});
  }, [engine, chatId, routedPeer, view]);
  const readingChat = view === "chat" && !!chatId && chatId === activePeer?.id;
  const shownPeer = readingChat && !(phone && modal === "contact") ? activePeer?.id : null;
  useLayoutEffect(() => {
    const update = () => engine.setVisibleConversation(document.hidden ? null : shownPeer ?? null);
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [engine, shownPeer]);
  const notify = (message: string) => setToast({ message, source: "notice" });
  useEffect(() => {
    if (snap.error) setToast({ message: snap.error, source: "error" });
    else setToast(current => current?.source === "error" ? null : current);
  }, [snap.error]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  const run = (promise: Promise<unknown>) => {
    void promise.catch((error) =>
      notify(error instanceof Error ? error.message : "操作未完成，请重试"),
    );
  };
  const deleteMessage = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await engine.deleteMessage(deleteTarget.id);
      setDeleteTarget(null);
      notify(
        engine.storage.getStorageInfo
          ? "消息已从此设备删除"
          : "消息已从此浏览器删除",
      );
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : "删除失败，请重试",
      );
    } finally {
      setDeleting(false);
    }
  };
  useEffect(() => {
    setDeleteTarget(null);
    setDeleteError("");
    setForwardTarget(null);
  }, [snap.activePeerId]);
  const requestDelete = (message: Message) => {
    setDeleteError("");
    setDeleteTarget(message);
  };
  const selectPeer = (peer: Profile) => {
    if (chatId === peer.id) return;
    run(engine.selectPeer(peer));
    void navigate("/?chat=" + encodeURIComponent(peer.id), { state: { parent: location.pathname } });
  };
  const openConnection = (number = false) => {
    setInviteMode(number ? "number" : phone ? "share" : "both");
    setModal("invite");
  };
  const onlinePeers = snap.peers.filter((peer) => isPeerOnline(snap, peer.id));
  const chatPeers = new Map(snap.conversations.map(({ peer }) => [peer.id, peer]));
  for (const peer of snap.peers) chatPeers.set(peer.id, peer);
  const peers = listTab === "online" ? onlinePeers : [...chatPeers.values()];
  const visiblePeers = peers.filter((p) =>
    `${peerName(p, snap)} ${p.name} ${p.bio} ${deviceLabel(p)} ${p.numericId || ""}`
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  useLayoutEffect(() => {
    if (view === "nearby") engine.setPeerList(phone ? onlinePeers : snap.peers);
    else engine.setPeerList(view === "chat" && !(phone && chatId) ? visiblePeers : []);
  }, [engine, view, phone, chatId, visiblePeers, onlinePeers, snap.peers]);
  const connected = snap.status === "connected";
  const unread = snap.conversations.reduce((sum, c) => sum + c.unread, 0);
  useEffect(() => {
    document.title = `${pageTitle} · ${t("蜂鸟")}`;
  }, [t, pageTitle]);
  const showChat = readingChat || (desktopProfile && !!activePeer);
  const tabs = <ConversationTabs tab={listTab} count={onlinePeers.length} onChange={setListTab} />;
  return (
    <AttachmentActionsContext.Provider value={attachmentActions}>
    <div className={phone ? "phone-shell" : "app-shell"}
      onClickCapture={(event) => handleExternalLinkClick(event, () => notify("链接暂时无法打开，请稍后重试。"))}
      onAuxClickCapture={(event) => handleExternalLinkClick(event, () => notify("链接暂时无法打开，请稍后重试。"))}>
      <UpdateBanner engine={engine} compact={layout !== "desktop" && !isDesktop()} />
      <RefreshGuard engine={engine} />
      {isDesktop() && <DesktopUpdateDialog />}
      <div className={phone ? "phone-layout" : "app-layout"} data-folded={folded}>
        {!phone && <>
          <Sidebar engine={engine} snap={snap} view={view} count={onlinePeers.length} unread={unread}
            drawer={drawer} folded={folded} onFold={() => setFolded(!folded)} onView={setView}
            onProfile={() => setModal("profile")} onAbout={() => setModal("help")} />
          {(!showChat || layout === "compact-desktop") &&
            <header className={view === "chat" || desktopProfile ? "top-actions over-welcome" : "top-actions"}>
              <button className="tablet-menu icon-button" aria-label={t("主导航")} aria-expanded={drawer} onClick={() => setDrawer(!drawer)}><Menu /></button>
              <ThemeSelector />
              <LanguageSelector />
              <span className="tool-separator" />
              <ClientAccess onNotice={notify} />
            </header>}
        </>}
        {!phone && drawer && <button className="tablet-scrim" aria-label={t("关闭")} onClick={() => setDrawer(false)} />}
        <main
          ref={workspaceRef}
          onScroll={e => { if (phone) scrollPositions.current.set(location.key, e.currentTarget.scrollTop); }}
          className={phone ? "phone-workspace" : `workspace ${view !== "chat" && !desktopProfile ? "workspace-full" : ""} ${mobileChat ? "mobile-chat" : ""}`}
        >
          {showBackbar && <header className="phone-backbar">
            <button aria-label={t(peerSubpage ? "返回聊天" : "返回我的")} onClick={() => back(subpageParent)}><ArrowLeft aria-hidden="true" /></button>
            <h1 tabIndex={-1}>{pageTitle}</h1>
          </header>}
          {view === "profile" ? <section className="full-page profile-page">
            <ProfileForm profile={snap.profile} snap={snap} engine={engine} onNotice={notify} onClose={() => back("/me")} />
          </section>
          : peerSubpage && !routedPeer ? <div className="phone-empty"><h2>{t("未找到这段聊天")}</h2></div>
          : view === "logs" ? <RuntimeLogsPage key={chatId || "all"} peer={routedPeer} />
          : view === "files" && routedPeer ? <section className="full-page chat-files-page">
            <SharedFiles allFiles heading={peerName(routedPeer, snap)} messages={snap.activePeerId === routedPeer.id ? snap.messages : []}
              engine={engine} onDelete={requestDelete} onForward={setForwardTarget} onNotice={notify} />
          </section>
          : view === "contact" && routedPeer ? <section className="full-page contact-page">
            <ContactDetails allFiles showFields={false} peer={routedPeer}
              snap={snap} engine={engine}
              onDelete={requestDelete} onForward={setForwardTarget} onNotice={notify} />
          </section>
          : phone && view === "me" ? <PhoneMe engine={engine} snap={snap} about={() => setModal("help")} notice={notify} />
          : phone && view === "chat" && !chatId ? <PhoneMessages tabs={tabs} peers={visiblePeers} hasPeers={chatPeers.size > 0 || listTab === "online"} engine={engine} snap={snap} open={selectPeer} filter={filter} setFilter={setFilter} onInvite={() => openConnection()} onNotice={notify} />
          : phone && view === "nearby" ? <PhoneDevices engine={engine} snap={snap} open={selectPeer} invite={openConnection} onNotice={notify} />
          : view === "chat" || desktopProfile ? (
            <>
              {!phone && <section className="conversation-list">
                <div className="list-heading">
                  {folded && <button className="icon-button expand-button" title={t("展开侧栏")} aria-label={t("展开侧栏")} onClick={() => setFolded(false)}>
                    <PanelLeftOpen size={18} />
                  </button>}
                  <h1>{t("消息")}</h1>
                  <button
                    className="icon-button new-chat"
                    aria-label={t("邀请朋友")}
                    aria-haspopup="dialog"
                    onClick={() => openConnection()}
                  >
                    <Plus size={19} />
                  </button>
                </div>
                <div className="search-field">
                  <Search size={16} />
                  <input
                    ref={searchInput}
                    placeholder={t("搜索联系人")}
                    aria-label={t("搜索联系人")}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                  {!filter && <kbd>{/Mac/.test(navigator.platform) ? "⌘ K" : "Ctrl K"}</kbd>}
                  {filter && (
                    <button
                      className="icon-button"
                      aria-label={t("清除搜索")}
                      onClick={() => setFilter("")}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                {tabs}
                <div className="peer-list">
                  <ConversationRows peers={visiblePeers} engine={engine} snap={snap} open={selectPeer} selected={chatId} />
                  {visiblePeers.length === 0 && (
                    <div className="list-empty">
                      <span>
                        <Users size={25} />
                      </span>
                      <strong>
                        {filter ? t("没有找到联系人") : t("等待一位新朋友")}
                      </strong>
                      <p>
                        {filter
                          ? t("试试备注、名字或设备名称")
                          : t(
                              "连接同一个 Wi-Fi，打开蜂鸟\n在线的朋友会出现在这里",
                            )}
                      </p>
                      {!filter && layout === "compact-desktop" && (
                        <button onClick={() => openConnection()}>
                          {t("邀请朋友加入")}
                          <ArrowRight size={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="list-footer">
                  <span className="list-footer-note">
                    <ShieldCheck size={14} aria-hidden="true" />
                    {t("聊天记录仅保存在本机")}
                  </span>
                </div>
              </section>}
              {activePeer && showChat ? (
                <ChatPanel
                  engine={engine}
                  snap={snap}
                  peer={activePeer}
                  phone={phone}
                  onBack={() => back("/")}
                  onDetails={() => {
                    if (phone) openPeerPage("contact", activePeer);
                    else if (window.innerWidth <= 1250) setModal("contact");
                    else setDetails((visible) => !visible);
                  }}
                  onPeerLogs={() => openPeerPage("logs", activePeer)}
                  onFiles={() => openPeerPage("files", activePeer)}
                  onExport={() => run(exportConversation(engine, activePeer))}
                  onDeleteHistory={() => setModal("delete")}
                  onNotice={notify}
                  onDelete={requestDelete}
                  onForward={setForwardTarget}
                />
              ) : phone ? (
                <div className="phone-empty"><h2>{t("未找到这段聊天")}</h2><button onClick={() => back("/")}>{t("返回列表")}</button></div>
              ) : (
                <Welcome
                  snap={snap} peers={onlinePeers} onOpen={selectPeer} onNotice={notify}
                  onNumber={engine.supportsNumericIds ? () => openConnection(true) : undefined}
                  onInvite={() => openConnection()}
                  onNearby={() => setView("nearby")}
                />
              )}
              {!phone && showChat && activePeer && details && (
                <aside className="detail-panel" aria-label={t("联系人资料")}>
                  <div className="detail-top">
                    <span>{t("联系人资料")}</span>
                    <ContactActions
                      onFiles={() => openPeerPage("files", activePeer)}
                      onExport={() =>
                        run(exportConversation(engine, activePeer))
                      }
                      onDelete={() => setModal("delete")}
                    />
                  </div>
                  <ContactDetails
                    peer={activePeer}
                    snap={snap}
                    engine={engine}
                    onDelete={requestDelete}
                    onForward={setForwardTarget}
                    onNotice={notify}
                  />
                </aside>
              )}
            </>
          ) : view === "nearby" ? (
            <section className="full-page">
              <div className="page-heading">
                <div>
                  <h1>
                    {t("在线的朋友")}
                    <span className="count-badge">{onlinePeers.length}</span>
                  </h1>
                  <button
                    className="primary-button"
                    onClick={() => openConnection()}
                  >
                    <Plus size={16} />
                    {t("邀请朋友")}
                  </button>
                </div>
                <p>
                  {t(
                    engine.supportsNumericIds
                      ? "同一网络自动发现；找不到朋友时，可以通过蜂鸟号连接。"
                      : "连接同一个网络并打开蜂鸟客户端，设备会自动出现。",
                  )}
                </p>
              </div>
              <div className="nearby-status">
                <span className={`status-dot ${connected ? "" : "offline"}`} />
                {connected
                  ? t("正在寻找打开蜂鸟的朋友")
                  : snap.status === "connecting"
                    ? t("正在连接，请稍候…")
                    : t("你当前离线，上线后可发现朋友")}
                <Radio size={18} />
              </div>
              {snap.peers.length ? (
                <div className="device-grid">
                  {snap.peers.map((peer) => (
                    <button
                      key={peer.id}
                      className="device-card"
                      onClick={() => selectPeer(peer)}
                    >
                      <span
                        className={`device-card-online ${!isPeerOnline(snap, peer.id) ? "connection-failed" : ""}`}
                      >
                        {t(isPeerOnline(snap, peer.id) ? snap.peerStates[peer.id] === "connected" ? "在线" : "已发现" : "离线")}
                      </span>
                      <Avatar peer={peer} size="avatar-xl" />
                      <h2 title={peer.name}>{peerName(peer, snap)}</h2>
                      <p>{peer.bio || t("很高兴见到你")}</p>
                      <span>
                        <DeviceIcon peer={peer} />
                        {deviceLabel(peer)}
                      </span>
                      <div>
                        {t("开始聊天")}
                        <ArrowRight size={16} />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <Welcome
                  snap={snap} peers={[]} onOpen={selectPeer} onNotice={notify}
                  onInvite={() => openConnection()}
                  onNearby={() => setModal("help")}
                  compact
                />
              )}
            </section>
          ) : view === "history" ? (
            <HistoryPage phone={phone}
              engine={engine}
              snap={snap}
              onClear={() => setModal("clear")}
              onNotice={notify}
            />
          ) : view === "storage" ? (
            <StoragePage phone={phone} engine={engine} snap={snap} onNotice={notify} />
          ) : view === "settings" ? (
            <SystemSettings phone={phone} engine={engine} onNotice={notify} />
          ) : view === "licenses" ? (
            <LicensesPage phone={phone} onNotice={notify} />
          ) : (
            <PrivacyPage phone={phone} onNotice={notify} />
          )}
        </main>
        {phone && !chatId && tabPage && <PhoneTabs path={location.pathname} unread={unread} />}
      </div>
      {toast && (
        <div className="toast" role="status">
          <Info size={18} />
          <span>{translateError(toast.message)}</span>
          {toast.message === snap.error && compatibilityHelp.button(snap.compatibilityReasons)}
          {snap.status === "disconnected" &&
            snap.availability !== "offline" &&
            toast.source === "error" && (
              <button onClick={() => engine.reconnect()}>
                <RefreshCw size={14} aria-hidden="true" />
                {t("重新连接")}
              </button>
            )}
          <button
            className="icon-button"
            aria-label={t("关闭提示")}
            onClick={() => {
              setToast(null);
              engine.dismissError();
            }}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {compatibilityHelp.dialog}
      <ProfileModal
        open={modal === "profile" || desktopProfile}
        onClose={() => {
          setModal(null);
          if (desktopProfile) void navigate("/", { replace: true });
        }}
        profile={snap.profile}
        snap={snap}
        engine={engine}
        onNotice={notify}
      />
      <InviteModal
        open={modal === "invite"}
        onClose={() => setModal(null)}
        profile={snap.profile}
        connected={connected}
        mode={inviteMode}
        engine={engine}
        onNotice={notify}
        onConnected={() => {
          setModal(null);
          setFilter("");
          setListTab("online");
          setView("nearby");

          notify("已找到分组，正在连接在线设备");
        }}
      />
      <Modal
        open={modal === "contact"}
        onClose={() => setModal(null)}
        className="contact-modal"
        title={t("联系人资料")}
        description={t("查看对方资料，管理你们的聊天记录。")}
        headerActions={
          activePeer && (
            <ContactActions
              onFiles={() => openPeerPage("files", activePeer)}
              onExport={() => run(exportConversation(engine, activePeer))}
              onDelete={() => setModal("delete")}
            />
          )
        }
      >
        {activePeer && (
          <ContactDetails allFiles={phone}
            peer={activePeer}
            snap={snap}
            engine={engine}
            onDelete={requestDelete}
            onForward={setForwardTarget}
            onNotice={notify}
          />
        )}
      </Modal>
      <Modal
        open={modal === "help"}
        onClose={() => setModal(null)}
        onCloseAutoFocus={legalPage && !phone ? focusPageTitle : undefined}
        title={t("关于蜂鸟")}
        description={t("轻快连接，自在分享。")}
        className="about-modal"
      >
        {import.meta.env.VITE_ANDROID ? <AndroidVersion /> : <DesktopVersion engine={engine} />}
        <div className="about-layout">
          <div className="help-content">
            <div>
              <Wifi />
              <h3>{t("连接同一个网络")}</h3>
              <p>
                {t(
                  engine.supportsNumericIds
                    ? "让两台设备连接同一个 Wi-Fi，或同一个有线网络，再打开本网站即可。"
                    : "连接同一个网络并打开蜂鸟客户端，设备会自动出现。",
                )}
              </p>
            </div>
            <div>
              <MessageCircle />
              <h3>{t("找到彼此，开始聊天")}</h3>
              <p>
                {t(
                  engine.supportsNumericIds
                    ? "找不到朋友时，可通过“邀请朋友”输入蜂鸟号。聊天和传文件时，双方需保持在线。文件默认需确认接收，可在联系人资料中开启自动接收。"
                    : "聊天和传文件时，请保持双方客户端在线。文件默认需确认接收。",
                )}
              </p>
            </div>
            <div>
              <ShieldCheck />
              <h3>
                {t(engine.supportsNumericIds ? "优先直接传输" : "局域网直连")}
              </h3>
              <p>
                {t(
                  engine.supportsNumericIds
                    ? "消息和文件优先在设备之间直传。双方开启同一服务器的中转后，直连失败时才会由服务器转送，服务器不保存聊天内容。"
                    : "消息和文件直接在设备之间传输，无需中心服务器。请在可信的局域网中使用。",
                )}
              </p>
            </div>
            <div>
              <HardDrive />
              <h3>{t("记录，留在自己手里")}</h3>
              <p>
                {t(
                  engine.storage.getStorageInfo
                    ? "聊天记录和附件保存在此设备的数据目录，不会自动同步。重要文件记得备份。"
                    : "聊天记录和普通附件保存在当前浏览器，不会自动同步。清理浏览器可能丢失记录，重要文件记得下载保存。",
                )}
              </p>
            </div>
          </div>
          <section
            className="about-contact"
            aria-labelledby="about-contact-title"
          >
            <h3 id="about-contact-title">{t("联系我们")}</h3>
            <p>
              {t(
                "如果有任何想法、建议、合作或纠纷，欢迎通过以下方式与我们取得联系。",
              )}
            </p>
            <dl className="about-contact-list">
              <div>
                <dt>{t("主页")}</dt>
                <dd className="about-contact-value">
                  <a
                    href={siteInfo.website}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>
                      {siteInfo.website
                        .replace(/^https?:\/\//, "")
                        .replace(/\/$/, "")}
                    </span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                  <ContactCopyButton
                    value={siteInfo.website}
                    kind="website"
                    onNotice={notify}
                  />
                </dd>
              </div>
              <div>
                <dt>{t("源码")}</dt>
                <dd className="about-contact-value">
                  <a
                    href={siteInfo.repository}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>
                      {siteInfo.repository
                        .replace(/^https?:\/\//, "")
                        .replace(/\/$/, "")}
                    </span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                  <ContactCopyButton
                    value={siteInfo.repository}
                    kind="repository"
                    onNotice={notify}
                  />
                </dd>
              </div>
              <div>
                <dt>{t("邮箱")}</dt>
                <dd className="about-contact-value">
                  <a href={`mailto:${siteInfo.email}`}>
                    <span>{siteInfo.email}</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                  <ContactCopyButton
                    value={siteInfo.email}
                    kind="email"
                    onNotice={notify}
                  />
                </dd>
              </div>
            </dl>
          </section>
        </div>
        {!phone && <LegalLinks current={view} />}
        <button
          className="primary-button full-button"
          onClick={() => setModal(null)}
        >
          <ArrowRight size={16} aria-hidden="true" />
          {t("开始使用")}
        </button>
      </Modal>
      <Modal
        open={modal === "clear" || modal === "delete"}
        onClose={() => setModal(null)}
        title={
          modal === "clear" ? t("清空本地聊天记录？") : t("删除这段聊天记录？")
        }
        description={t(
          engine.storage.getStorageInfo
            ? "这会删除此设备中的消息、附件和对应联系人的备注，无法恢复。对方的记录不受影响。"
            : "这会删除此浏览器中的消息、附件和对应联系人的备注，无法恢复。对方的记录不受影响。",
        )}
      >
        <div className="modal-actions">
          <button className="secondary-button" onClick={() => setModal(null)}>
            <X size={15} aria-hidden="true" />
            {t("取消")}
          </button>
          <button
            className="danger-button"
            onClick={() => {
              const target = view === "contact" ? routedPeer : activePeer;
              const operation =
                modal === "clear"
                  ? engine.clearHistory()
                  : target
                    ? engine.deleteConversation(target.id)
                    : Promise.resolve();
              run(
                operation.then(() => {
                  setModal(null);
                  if (modal === "delete" && chatId) void navigate("/", { replace: true });
                  notify("聊天记录已删除");
                }),
              );
            }}
          >
            <Trash2 size={15} aria-hidden="true" />
            {t("确认删除")}
          </button>
        </div>
      </Modal>
      {preview?.kind === "image" && <AttachmentPreview key={preview.id} file={preview} storage={engine.storage} close={() => setPreview(null)} />}
      {preview?.kind === "text" && <TextAttachmentPreview key={preview.id} file={preview} storage={engine.storage} close={() => setPreview(null)} />}
      {fileToOpen && <Modal open className="message-dialog" title={t("打开这个文件？")}
        description={t("将使用此设备上的默认应用打开。")} onClose={() => requestOpen(null)}>
        <p className="attachment-open-name" dir="auto">{fileToOpen.fileName || t("附件")}</p>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={() => requestOpen(null)}>
            <X size={15} aria-hidden="true" />
            {t("取消")}
          </button>
          <button type="button" className="primary-button" onClick={() => {
            requestOpen(null);
            void engine.storage.openAttachment?.(fileToOpen.id, false).catch(error =>
              notify(error instanceof Error ? error.message : String(error)));
          }}>
            <ExternalLink size={15} aria-hidden="true" />
            {t("打开")}
          </button>
        </div>
      </Modal>}
      {forwardTarget && (
        <ForwardMessageModal
          message={forwardTarget}
          engine={engine}
          snap={snap}
          onClose={() => setForwardTarget(null)}
          onNotice={notify}
        />
      )}
      <Modal
        open={deleteTarget !== null}
        onClose={() => !deleting && setDeleteTarget(null)}
        title={t("删除这条消息？")}
        description={t(
          engine.storage.getStorageInfo
            ? "这会删除此设备中的这条消息和对应附件，无法恢复。对方的记录不受影响。"
            : "这会删除此浏览器中的这条消息和对应附件，无法恢复。对方的记录不受影响。",
        )}
      >
        <div className="message-delete-preview">
          {deleteTarget?.kind === "text"
            ? deleteTarget.text
            : deleteTarget?.fileName || t("附件")}
        </div>
        {deleteError && (
          <p className="message-delete-error" role="alert">
            {translateError(deleteError)}
          </p>
        )}
        <div className="modal-actions">
          <button
            className="secondary-button"
            disabled={deleting}
            onClick={() => setDeleteTarget(null)}
          >
            <X size={15} aria-hidden="true" />
            {t("取消")}
          </button>
          <button
            className="danger-button"
            disabled={deleting}
            onClick={() => void deleteMessage()}
          >
            {deleting ? (
              <LoaderCircle size={15} className="spinning" aria-hidden="true" />
            ) : (
              <Trash2 size={15} aria-hidden="true" />
            )}
            {deleting ? t("删除中…") : t("确认删除")}
          </button>
        </div>
      </Modal>
    </div>
    </AttachmentActionsContext.Provider>
  );
}

async function exportConversation(engine: ChatEngine, peer: Profile) {
  const messages = await engine.storage.getMessages(peer.id);
  const remark = engine
    .getSnapshot()
    .conversations.find(
      (conversation) => conversation.peer.id === peer.id,
    )?.remark;
  await saveBlob(
    new Blob(
      [
        JSON.stringify(
          { exportedAt: new Date().toISOString(), peer, remark, messages },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
    i18n.t("蜂鸟-{{value}}-聊天记录.json", { value: remark || peer.name }),
  );
}
