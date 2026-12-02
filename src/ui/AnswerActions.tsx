import React, { useEffect, useRef, useState } from "react";
import { ChatManager } from "../core/chatManager";
import { answerMarkdown } from "../core/answerExport";
import { StoredMessage, ZoteroObjectRef } from "../core/types";
import { SelectMenu } from "./SelectMenu";
import { useMenuText } from "./menuLocale";

export function AnswerActions({
  message,
  manager,
  window: win,
  disabled,
  copy,
}: {
  message: StoredMessage;
  manager: ChatManager;
  window: _ZoteroTypes.MainWindow;
  disabled: boolean;
  copy: (text: string) => Promise<void>;
}) {
  const t = useMenuText();
  const [notice, setNotice] = useState("");
  const [targets, setTargets] = useState<ZoteroObjectRef[] | undefined>();
  const [target, setTarget] = useState("");
  const [saving, setSaving] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const key = (ref: ZoteroObjectRef) => `${ref.libraryID}:${ref.itemKey}`;
  useEffect(() => {
    if (targets) close.current?.focus();
  }, [targets]);
  const dismiss = () => {
    setTargets(undefined);
    saveButton.current?.focus();
  };
  return (
    <div className="zaichat-answer-actions">
      <button
        onClick={() => {
          void copy(answerMarkdown(message))
            .then(() => setNotice(t("Copied with sources")))
            .catch((error) => setNotice(String(error)));
        }}
      >
        {t("Copy answer")}
      </button>
      <button
        ref={saveButton}
        disabled={disabled}
        onClick={() => {
          try {
            const choices = manager.answerNoteTargets(message.id, win);
            setTargets(choices);
            setTarget(choices.length === 1 ? key(choices[0]) : "");
            setNotice("");
          } catch (error) {
            setNotice(String(error));
          }
        }}
      >
        {t("Save as note")}
      </button>
      {!targets && notice && <span role="status">{notice}</span>}
      {targets && (
        <div
          className="zaichat-dialog-backdrop"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              if (!saving) dismiss();
            }
          }}
        >
          <div
            className="zaichat-dialog zaichat-note-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("Save answer as note")}
          >
            <div className="zaichat-dialog-header">
              <strong>{t("Save answer as note")}</strong>
              <button
                ref={close}
                disabled={saving}
                onClick={dismiss}
                aria-label={t("Close")}
              >
                ×
              </button>
            </div>
            <p>
              {t(
                "Creates a child note under the chosen paper. Sources are included; no model request is made.",
              )}
            </p>
            <SelectMenu
              label={t("Target paper")}
              value={target}
              disabled={saving}
              searchable
              options={[
                { value: "", label: t("Choose a target paper"), disabled: true },
                ...targets.map((ref) => ({
                  value: key(ref),
                  label: ref.title || ref.itemKey,
                })),
              ]}
              onChange={setTarget}
            />
            {!targets.length && (
              <p>{t("Select a paper in My Library, then reopen this preview.")}</p>
            )}
            <pre className="zaichat-note-preview">{answerMarkdown(message)}</pre>
            {notice && <p role="alert">{notice}</p>}
            <div className="zaichat-dialog-actions">
              <button disabled={saving} onClick={dismiss}>
                {t("Cancel")}
              </button>
              <button
                className="zaichat-primary-button"
                disabled={!target || saving || disabled}
                onClick={async () => {
                  const ref = targets.find((entry) => key(entry) === target);
                  if (!ref || saving) return;
                  setSaving(true);
                  try {
                    await manager.saveAnswerNote(message.id, ref);
                    dismiss();
                    setNotice(t("Answer saved as note"));
                  } catch (error) {
                    setNotice(String(error));
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                {t(saving ? "Saving…" : "Confirm save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
