import { useRef, useState } from "react";
import { Check, ChevronDown, Palette } from "lucide-react";
import { useTranslation } from "react-i18next";
import { THEME_CONFIG } from "../theme-config";
import { useTheme } from "../theme";
import { ThemeCourier, ThemeImage, TideScene } from "./ThemeImage";
import { Modal } from "./Modal";

export function ThemeSelector({ row = false, iconOnly = false }: { row?: boolean; iconOnly?: boolean } = {}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const { id: selected, select } = useTheme();
  const trigger = useRef<HTMLButtonElement>(null);
  const current = THEME_CONFIG.options.find(theme => theme.id === selected)!;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={iconOnly ? "theme-trigger theme-icon" : "theme-trigger"}
        aria-label={t("切换主题")}
        aria-description={t("正在使用 {{theme}}", { theme: t(current.name) })}
        title={t("切换主题")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Palette size={16} aria-hidden="true" />
        {row && <strong>{t("主题")}</strong>}
        {!iconOnly && <span>{t(current.name)}</span>}
        {!iconOnly && <ChevronDown size={13} aria-hidden="true" />}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        onCloseAutoFocus={() => trigger.current?.focus()}
        title={t("换一种心情")}
        className="theme-modal"
      >
        <div className="theme-grid" role="group" aria-label={t("选择主题")}>
          {THEME_CONFIG.options.map((theme) => (
            <button
              key={theme.id}
              type="button"
              className="theme-card"
              aria-label={t(theme.name)}
              aria-pressed={selected === theme.id}
              onClick={() => select(theme.id)}
            >
              <span className={`theme-preview preview-${theme.id}`} aria-hidden="true">
                {theme.id === "sky" && <ThemeImage className="coast" theme="sky" name="coast" />}
                {theme.id === "tide" && <TideScene />}
                <ThemeCourier theme={theme.id} />
              </span>
              <span className="theme-card-copy">
                <span>
                  <strong>{t(theme.name)}</strong>
                  <small>{t(theme.description)}</small>
                </span>
                <span className="theme-card-check" aria-hidden="true">
                  {selected === theme.id && (
                    <Check size={13} strokeWidth={2.5} />
                  )}
                </span>
              </span>
            </button>
          ))}
        </div>
        <div className="theme-modal-footer">
          <span className="theme-current" role="status">
            <Check size={15} aria-hidden="true" />
            {t("正在使用 {{theme}}", { theme: t(current.name) })}
          </span>
          <button
            type="button"
            className="primary-button"
            onClick={() => setOpen(false)}
          >
            <Check size={16} aria-hidden="true" />
            {t("就用这个")}
          </button>
        </div>
      </Modal>
    </>
  );
}
