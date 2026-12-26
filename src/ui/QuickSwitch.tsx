import React, { useEffect, useRef, useState } from "react";
import type { ModelProfile } from "../core/types";
import { detectProvider, providerPresets } from "../agent/providerPresets";
import {
  reasoningLabel,
  resolveProviderCapabilities,
} from "../agent/providerCapabilities";
import { useMenuText } from "./menuLocale";
import { handleDialogKey } from "./dialogKeyboard";
import type { ModelSelection } from "./ModelPicker";

export function QuickSwitch({
  profile,
  profiles = [profile],
  defaultProfileID,
  save,
  close,
  advanced,
  manage,
}: {
  profile: ModelProfile;
  profiles?: ModelProfile[];
  defaultProfileID?: string;
  save: (value: ModelSelection) => void;
  close: () => void;
  advanced: () => void;
  manage: () => void;
}) {
  const t = useMenuText();
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const capabilities = resolveProviderCapabilities(profile);
  const effortLabel = (entry: ModelProfile) => {
    const level = reasoningLabel(entry);
    return ["low", "medium", "high", "max"].includes(level)
      ? t("Reasoning effort") + " · " + t(level)
      : t(level);
  };
  const groups = new Map<string, ModelProfile[]>();
  for (const entry of profiles) {
    const platform = detectProvider(entry);
    const label = t(
      providerPresets.find((p) => p.id === platform)?.label ||
        "Custom OpenAI-compatible",
    );
    if (
      ![label, entry.model, entry.displayName]
        .join(" ")
        .toLocaleLowerCase()
        .includes(filter.trim().toLocaleLowerCase())
    )
      continue;
    const items = groups.get(label) || [];
    items.push(entry);
    groups.set(label, items);
  }
  useEffect(() => {
    const initial =
      search.current ||
      root.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    (initial || root.current?.querySelector("button"))?.focus();
  }, []);
  const apply = (next: ModelProfile, activateOnly: boolean) => {
    try {
      save({
        profileID: next.id,
        model: next.model,
        reasoningMode: next.reasoningMode,
        reasoningEnabled: next.reasoningEnabled,
        reasoningEffort: next.reasoningEffort,
        activateOnly,
      });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const setEffort = (enabled: boolean, effort = profile.reasoningEffort) =>
    apply({ ...profile, reasoningEnabled: enabled, reasoningEffort: effort }, false);
  return (
    <div
      className="zaichat-dialog-backdrop zaichat-quick-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(event) => {
        handleDialogKey(event, close);
        if (
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229
        )
          return;
        if (!["ArrowUp", "ArrowDown", "Home", "End", "Enter"].includes(event.key))
          return;
        const choices = [
          ...root.current!.querySelectorAll<HTMLButtonElement>(
            ".zaichat-quick-profile:not(:disabled)",
          ),
        ];
        if (!choices.length) return;
        const index = choices.indexOf(event.target as HTMLButtonElement);
        if (index < 0 && event.target !== search.current) return;
        if (event.key === "Enter") {
          if (
            event.target === search.current &&
            filter.trim() &&
            choices.length === 1
          ) {
            event.preventDefault();
            choices[0].click();
          }
          return;
        }
        if (index < 0 && (event.key === "Home" || event.key === "End")) return;
        event.preventDefault();
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? choices.length - 1
              : event.key === "ArrowDown"
                ? (index + 1) % choices.length
                : index <= 0
                  ? choices.length - 1
                  : index - 1;
        choices[next].focus();
      }}
    >
      <div
        className="zaichat-dialog zaichat-quick-switch"
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={t("切换模型")}
      >
        <div className="zaichat-dialog-header">
          <strong>{t("切换模型")}</strong>
          <button aria-label={t("关闭")} onClick={close}>
            ×
          </button>
        </div>
        {profiles.length > 4 && (
          <div className="zaichat-quick-search">
            <input
              ref={search}
              className="zaichat-dialog-search"
              value={filter}
              aria-label={t("Search models")}
              placeholder={t("Search models")}
              onChange={(event) => setFilter(event.target.value)}
            />
            {filter && (
              <button
                aria-label={t("Clear search")}
                onClick={() => {
                  setFilter("");
                  search.current?.focus();
                }}
              >
                ×
              </button>
            )}
          </div>
        )}
        <div className="zaichat-quick-options">
          <div className="zaichat-quick-list">
            {groups.size === 0 && <p role="status">{t("No matching models")}</p>}
            {[...groups].map(([label, items]) => (
              <div key={label} className="zaichat-quick-group">
                <div className="zaichat-history-group-name">{label}</div>
                {items.map((entry) => (
                  <button
                    key={entry.id}
                    className="zaichat-quick-profile"
                    title={entry.model}
                    aria-current={entry.id === profile.id}
                    disabled={!entry.model.trim()}
                    onClick={() => apply(entry, true)}
                  >
                    <span className="zaichat-quick-check" aria-hidden="true">
                      {entry.id === profile.id ? "✓" : ""}
                    </span>
                    <span className="zaichat-quick-info">
                      <strong>{entry.model}</strong>
                      <span className="zaichat-quick-meta">
                        {entry.id === defaultProfileID && (
                          <span className="zaichat-default-tag">{t("Default")}</span>
                        )}
                        <span>{effortLabel(entry)}</span>
                      </span>
                      {entry.displayName &&
                        t(entry.displayName) !== label &&
                        entry.displayName !== entry.model && (
                          <span className="zaichat-quick-detail">
                            {entry.displayName}
                          </span>
                        )}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
          {capabilities.supportsThinking && (
            <div className="zaichat-quick-effort">
              <strong>
                {t(capabilities.supportsReasoningEffort ? "思考强度" : "Thinking")}
              </strong>
              <div role="group" aria-label={t("思考强度")}>
                <button
                  aria-pressed={!profile.reasoningEnabled}
                  onClick={() => setEffort(false)}
                >
                  {t(capabilities.explicitThinkingToggle ? "Off" : "Default")}
                </button>
                {capabilities.supportsReasoningEffort ? (
                  capabilities.reasoningEffortValues.map((level) => (
                    <button
                      key={level}
                      aria-pressed={
                        profile.reasoningEnabled && reasoningLabel(profile) === level
                      }
                      onClick={() => setEffort(true, level)}
                    >
                      {t(level)}
                    </button>
                  ))
                ) : (
                  <button
                    aria-pressed={profile.reasoningEnabled}
                    onClick={() => setEffort(true)}
                  >
                    {t("On")}
                  </button>
                )}
              </div>
            </div>
          )}
          {error && <div role="alert">{error}</div>}
        </div>
        <div className="zaichat-quick-footer">
          <button className="zaichat-model-details" onClick={advanced}>
            {t("Model options")}
          </button>
          <button
            onClick={() => {
              close();
              manage();
            }}
          >
            {t("Manage model profiles")}
          </button>
        </div>
      </div>
    </div>
  );
}
