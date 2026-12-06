import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ZoomIn, ZoomOut } from "lucide-react";
import { TransformComponent, TransformWrapper, useControls, useTransformComponent } from "react-zoom-pan-pinch";
import type { StorageAdapter } from "../core/types";
import type { ImagePreview } from "./attachmentActions";
import { Modal } from "./Modal";

const maxScale = 6;

function ZoomButtons() {
  const { t } = useTranslation();
  const { zoomIn, zoomOut } = useControls();
  const scale = useTransformComponent(({ state }) => state.scale);
  return <>
    <button className="icon-button" aria-label={t("缩小")} title={t("缩小")} disabled={scale <= 1} onClick={() => zoomOut(1)}>
      <ZoomOut size={20} />
    </button>
    <button className="icon-button" aria-label={t("放大")} title={t("放大")} disabled={scale >= maxScale} onClick={() => zoomIn(1)}>
      <ZoomIn size={20} />
    </button>
  </>;
}

export function AttachmentPreview({ file, storage, close }: {
  file: ImagePreview; storage: StorageAdapter; close: () => void;
}) {
  const { t } = useTranslation();
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    async function load() {
      const blob = file.blob || await storage.getAttachment(file.id);
      if (!active) return;
      if (!blob) throw new Error("附件尚未接收完成或已被清除");
      url = URL.createObjectURL(file.mime && blob.type !== file.mime ? blob.slice(0, blob.size, file.mime) : blob);
      setSrc(url);
    }
    void load().catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : "无法读取附件");
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file, storage]);
  const title = file.name || t("文件预览");
  const status = error ? <p role="alert">{t(error)}</p> : !src ? <p role="status">{t("正在载入预览…")}</p> : null;
  const image = <img className="lightbox-image" src={src || undefined} alt={title} draggable={false}
    onError={() => setError("无法预览这个文件")} />;
  return <TransformWrapper centerOnInit centerZoomedOut maxScale={maxScale}
    autoAlignment={{ sizeX: 0, sizeY: 0 }} doubleClick={{ mode: "toggle", step: 1 }}>
    <Modal open onClose={close} title={title} className="image-viewer-dialog"
      overlayClassName="image-viewer-overlay" headerActions={!status && <ZoomButtons />}>
      {status || <TransformComponent wrapperClass="image-viewport" wrapperProps={{
        // A tap also generates a mousedown, which would start a pan during double-tap zoom.
        onPointerDown: event => { if (event.pointerType === "touch") event.preventDefault(); },
      }}>{image}</TransformComponent>}
    </Modal>
  </TransformWrapper>;
}
