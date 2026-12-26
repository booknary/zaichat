import React, { useLayoutEffect, useRef, useState } from "react";
import { ModelProfile } from "../core/types";
import { catalogAlternative, catalogRequestID } from "../agent/modelCatalog";
import {
  resolveProviderCapabilities,
  reasoningModes,
} from "../agent/providerCapabilities";
import { SelectMenu } from "./SelectMenu";
import { handleDialogKey } from "./dialogKeyboard";
import { profileLabel, useMenuText } from "./menuLocale";

export type ModelSelection = Pick<
  ModelProfile,
  "model" | "reasoningEnabled" | "reasoningEffort" | "reasoningMode"
> & { profileID?: string; makeDefault?: boolean; activateOnly?: boolean };
export function ModelPicker({
  profile,
  profiles = [profile],
  defaultProfileID,
  onOpenSettings,
  loadModels,
  onSave,
  onClose,
}: {
  profile: ModelProfile;
  profiles?: ModelProfile[];
  defaultProfileID?: string;
  onOpenSettings?: () => void;
  loadModels: (profile?: ModelProfile) => Promise<string[]>;
  onSave: (value: ModelSelection) => void;
  onClose: () => void;
}) {
  const t = useMenuText();
  const [selection, setSelection] = useState({
    id: profile.id,
    baseURL: profile.baseURL,
  });
  const selectedProfile = profiles.find(
    (entry) => entry.id === selection.id && entry.baseURL === selection.baseURL,
  );
  const [reasoningMode, setReasoningMode] = useState(profile.reasoningMode || "auto");
  const [model, setModel] = useState(profile.model);
  const [catalogID, setCatalogID] = useState(profile.model);
  const [models, setModels] = useState<string[]>([]);
  const alternative =
    selectedProfile && catalogAlternative(selectedProfile, catalogID, model.trim());
  const [enabled, setEnabled] = useState(profile.reasoningEnabled);
  const [effort, setEffort] = useState(profile.reasoningEffort);
  const [makeDefault, setMakeDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const statusRef = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (status && !busy) statusRef.current?.scrollIntoView({ block: "nearest" });
  }, [status, busy]);
  const dialog = useRef<HTMLDivElement>(null);
  const requestID = useRef<HTMLInputElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    dialog.current
      ?.querySelector<HTMLElement>(".zaichat-select-trigger")
      ?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const field = requestID.current;
    const win = field?.ownerDocument?.defaultView;
    if (!field || !win) return;
    const measure = () => setClipped(field.scrollWidth > field.clientWidth + 1);
    const observer = new win.ResizeObserver(measure);
    observer.observe(field);
    measure();
    return () => observer.disconnect();
  }, [model]);
  const capabilities = resolveProviderCapabilities({
    baseURL: selectedProfile?.baseURL || "",
    provider: selectedProfile?.provider,
    model: model.trim(),
    reasoningMode,
  });
  const values = capabilities.reasoningEffortValues;
  const selectedEffort = values.includes(effort) ? effort : values[0] || effort;
  return (
    <div
      className="zaichat-dialog-backdrop zaichat-model-backdrop"
      onKeyDown={(event) => handleDialogKey(event, onClose)}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="zaichat-dialog zaichat-model-dialog"
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("切换模型")}
      >
        <div className="zaichat-dialog-header">
          <strong>{t("模型与思考强度")}</strong>
          <button aria-label={t("关闭")} onClick={onClose}>
            ×
          </button>
        </div>
        <div className="zaichat-model-body">
          <label>
            {t("Saved model profiles")}
            <SelectMenu
              label={t("Saved model profiles")}
              value={selection.id}
              searchable={profiles.length > 4}
              searchLabel={t("Search models")}
              disabled={busy}
              options={profiles.map((entry) => ({
                value: entry.id,
                label:
                  profileLabel(entry) +
                  (entry.id === defaultProfileID ? " · " + t("Default") : ""),
              }))}
              onChange={(id) => {
                const next = profiles.find((entry) => entry.id === id);
                if (!next) return;
                setMakeDefault(false);
                setSelection({ id: next.id, baseURL: next.baseURL });
                setModel(next.model);
                setCatalogID(next.model);
                setModels([]);
                setEnabled(next.reasoningEnabled);
                setEffort(next.reasoningEffort);
                setReasoningMode(next.reasoningMode || "auto");
                setStatus("");
              }}
            />
          </label>
          <div className="zaichat-model-actions">
            {onOpenSettings && (
              <button
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
              >
                {t("Manage model profiles")}
              </button>
            )}
            <button
              disabled={busy || !selectedProfile}
              onClick={async () => {
                if (!selectedProfile) return;
                setBusy(true);
                setStatus(t("加载中…"));
                try {
                  const ids = await loadModels(selectedProfile);
                  setModels(ids);
                  setStatus(
                    t("Fetched {count} models. Not all support chat or tool calls.", {
                      count: ids.length,
                    }),
                  );
                } catch (error) {
                  setStatus((error as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("获取提供商模型列表")}
            </button>
          </div>
          <p>{t("使用当前提供商和已保存的密钥，下次发送生效。")}</p>
          {!selectedProfile ? (
            <p role="alert">{t("Profile changed. Reopen model settings.")}</p>
          ) : (
            status && (
              <p ref={statusRef} role="status">
                {status}
              </p>
            )
          )}
          {selectedProfile && models.length > 0 && (
            <label>
              {t("Provider model list")}
              <SelectMenu
                label={t("Provider model list")}
                placeholder={t("Select a model")}
                value={models.includes(catalogID) ? catalogID : ""}
                options={models.map((id) => ({ value: id, label: id }))}
                onChange={(id) => {
                  setCatalogID(id);
                  setModel(catalogRequestID(selectedProfile, id));
                }}
                searchable
                searchLabel={t("Search models")}
              />
            </label>
          )}
          <label>
            {t("Request model ID")}
            <input
              ref={requestID}
              aria-label={t("手动模型名称")}
              value={model}
              title={model}
              onChange={(e) => {
                setCatalogID(e.target.value.trim());
                setModel(e.target.value);
              }}
            />
          </label>
          {clipped && (
            <details className="zaichat-full-model-id">
              <summary>{t("Full model ID")}</summary>
              <code>{model}</code>
            </details>
          )}
          {alternative && (
            <div className="zaichat-model-alias">
              <small>{t("Bailian usually omits vanchin/ in requests.")}</small>
              <button title={alternative.id} onClick={() => setModel(alternative.id)}>
                {t(alternative.label)}
              </button>
            </div>
          )}
          {capabilities.supportsThinking && (
            <label className="zaichat-checkbox-row">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              {t(
                capabilities.explicitThinkingToggle
                  ? "启用思考"
                  : "Set reasoning effort",
              )}
            </label>
          )}
          {capabilities.supportsReasoningEffort && (
            <label>
              {t("思考强度")}
              <SelectMenu
                label={t("思考强度")}
                value={selectedEffort}
                disabled={!enabled}
                options={values.map((value) => ({ value, label: t(value) }))}
                onChange={(value) =>
                  setEffort(value as ModelProfile["reasoningEffort"])
                }
              />
            </label>
          )}
          <details className="zaichat-model-advanced">
            <summary>{t("Advanced compatibility")}</summary>
            <label>
              {t("Reasoning parameter")}
              <SelectMenu
                label={t("Reasoning parameter")}
                value={reasoningMode}
                options={reasoningModes.map(([value, label]) => ({
                  value,
                  label: t(label),
                }))}
                onChange={(value) =>
                  setReasoningMode(value as NonNullable<ModelProfile["reasoningMode"]>)
                }
              />
            </label>
            <p>
              {t(
                "Automatic uses known provider rules; unknown services keep provider defaults. Select an explicit parameter only if documented by your service.",
              )}
            </p>
          </details>
        </div>
        <div className="zaichat-model-footer">
          <label className="zaichat-checkbox-row">
            <input
              type="checkbox"
              checked={makeDefault}
              onChange={(event) => setMakeDefault(event.target.checked)}
            />
            {t("Use as default on startup")}
          </label>
          <button
            className="zaichat-primary-button"
            disabled={!model.trim() || busy || !selectedProfile}
            onClick={() => {
              if (!selectedProfile) return;
              try {
                onSave({
                  profileID: selectedProfile.id,
                  makeDefault,
                  reasoningMode,
                  model: model.trim(),
                  reasoningEnabled: enabled,
                  reasoningEffort: selectedEffort,
                });
                onClose();
              } catch (error) {
                setStatus((error as Error).message);
              }
            }}
          >
            {t("保存并使用")}
          </button>
        </div>
      </div>
    </div>
  );
}
