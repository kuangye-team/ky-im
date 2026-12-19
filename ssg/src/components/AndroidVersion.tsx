import { useState, useSyncExternalStore } from "react";
import { downloadApk, getApkDownload, openDownloads, subscribeApkDownload } from "../android-apk";
import { Download, ExternalLink, LoaderCircle, FolderOpen, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getAndroidUpdate, refreshAndroidUpdate, subscribeAndroidUpdate } from "../android-updates";
import { openExternalUrl } from "../external-links";
import "./DesktopVersion.css";

export function AndroidUpdateBadge({ showVersion = false }: { showVersion?: boolean }) {
  const { t } = useTranslation();
  const { update } = useSyncExternalStore(subscribeAndroidUpdate, getAndroidUpdate);
  if (update?.status !== "available") return null;
  const version = `v${update.version}`;
  return <span className="android-update-badge" role="img" aria-label={t("可更新至 {{version}}", { version })}>
    {showVersion && version}
  </span>;
}

export function AndroidVersion() {
  const state = useSyncExternalStore(subscribeAndroidUpdate, getAndroidUpdate);
  const { update } = state;
  return <VersionDetails key={update?.status === "available" ? update.version : ""} {...state} />;
}

function VersionDetails({ installed, update, checking, failed }: ReturnType<typeof getAndroidUpdate>) {
  const { t } = useTranslation();
  const transfer = useSyncExternalStore(subscribeApkDownload, getApkDownload);
  const download = update?.status === "available" && transfer?.version === update.version ? transfer : undefined;
  const downloading = transfer?.status === "downloading";
  const ready = download?.status === "ready";
  const progress = downloading ? transfer.percent : undefined;
  const label = ready ? t("查看下载文件") : !downloading ? t("在应用内下载")
    : progress === 100 ? t("正在校验更新…")
    : progress === undefined ? t("正在下载更新…") : t("下载中 {{percent}}%", { percent: progress });
  const [notice, setNotice] = useState("");

  function check() {
    setNotice("");
    void refreshAndroidUpdate();
  }

  async function viewDownloads() {
    setNotice("");
    try {
      await openDownloads();
    } catch {
      setNotice("请打开手机的文件管理器，在“下载”中找到安装包。");
    }
  }

  return <section className="about-version" aria-label={t("应用版本")}>
    <div className="about-version-info" role="status" aria-atomic="true">
      <span className="about-current-version">{t("当前版本")}
        <strong>{installed ? `v${installed}` : t(installed === null ? "暂时无法读取版本" : "读取中…")}</strong>
      </span>
      {update?.status === "available" && <span className="about-update-status has-update">
        {t("可更新至 {{version}}", { version: `v${update.version}` })}
      </span>}
      {!failed && update?.status === "current" && <span>{t("已是最新版本")}</span>}
      {!failed && update?.status === "unpublished" && <span>{t("本次发布未提供 Android 安装包。")}</span>}
      {failed && <span>{t("暂时无法检查更新，请稍后重试。")}</span>}
    </div>
    <div className="about-version-actions">
      <button className="secondary-button" disabled={installed === undefined || checking || downloading} onClick={check}>
        {checking ? <LoaderCircle size={16} className="update-banner-spinner" /> : <RefreshCw size={16} />}
        {t(checking ? "正在检查更新…" : "检查更新")}
      </button>
      {update?.status === "available" && <>
        <button className="primary-button" disabled={downloading}
          onClick={() => {
            setNotice("");
            void (ready ? viewDownloads() : downloadApk(update));
          }}>
          {downloading ? <LoaderCircle size={16} className="update-banner-spinner" /> : ready ? <FolderOpen size={16} /> : <Download size={16} />}
          {label}
        </button>
        {ready && <button className="secondary-button" onClick={() => {
          setNotice("");
          void downloadApk(update);
        }}>{t("重新下载")}</button>}
        <button className="secondary-button" onClick={() => {
          setNotice("");
          void openExternalUrl(update.url).catch(() => setNotice("链接暂时无法打开，请稍后重试。"));
        }}><ExternalLink size={16} />{t("用浏览器下载")}</button>
      </>}
    </div>
    {ready && <p className="about-version-error" role="status">
      {t("已保存到“下载”。请点击 {{name}} 安装更新。", { name: download.name })}
    </p>}
    {download?.status === "failed" && <p className="about-version-error" role="alert">{t(download.message)}</p>}
    {notice && <p className="about-version-error" role="alert">{t(notice)}</p>}
  </section>;
}
