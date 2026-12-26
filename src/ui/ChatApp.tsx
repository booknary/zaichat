import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { ConversationFind } from "./ConversationFind";
import { useChatScroll } from "./useChatScroll";
import { handleDialogKey } from "./dialogKeyboard";
import { groupSources } from "./sourceGroups";
import { PaperCards } from "./PaperCards";
export { SourceCard } from "./PaperCards";
import { ChatManager } from "../core/chatManager";
import { AvailableContext, reconcileContext } from "../core/contextManager";
import { reasoningLabel } from "../agent/providerCapabilities";
import { ModelProfile, PendingWriteBatch, SourceReference } from "../core/types";
import { compactAgentEvents } from "./agentEvents";
import { evidenceCoverage } from "./evidenceCoverage";
import { MessageText } from "./MessageText";
import { HistoryPanel } from "./HistoryPanel";
import { QuickSwitch } from "./QuickSwitch";
import { ModelPicker, ModelSelection } from "./ModelPicker";
import { conversationUsage } from "../agent/tokenUsage";
import { profileLabel, useMenuText } from "./menuLocale";
import { AnswerActions } from "./AnswerActions";
import { quickTasks, taskLabel } from "./quickTasks";
import { displayTitle, userView } from "../core/quickTasks";
import { answerView } from "../core/answerExport";
import type { QuickTaskID } from "../core/types";
import { SelectMenu } from "./SelectMenu";
import { RunProgress } from "./RunProgress";

const iconPaths = {
  history: "M3 5h18v14H3z M9 5v14",
  rename: "m15 5 4 4M4 20l4-1L21 6l-4-4L4 15z",
  add: "M12 4v16M4 12h16",
  window: "M10 5H4v15h15v-6M14 3h7v7M21 3l-10 10",
  find: "M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0",
  summarize: "M5 3h10l4 4v14H5z M14 3v5h5M9 12h6M9 16h4",
  compare: "M10 5H3v14h7zM21 5h-7v14h7z",
  methods: "M3 6h6M3 11h4M3 16h6M12 12l3 3 6-7",
};
const taskHints = {
  find: "Topic, title or author",
  summarize: "Key findings and limits",
  compare: "Similarities and differences",
  methods: "Check against the source",
};
function HeaderIcon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={iconPaths[name]} />
    </svg>
  );
}

export function ChatApp({
  manager,
  window: win,
  getProfile,
  getProfiles,
  getDefaultProfileID,
  getSettings,
  onExport,
  onLocate,
  onOpen,
  onOpenSettings,
  loadModels,
  onSelectModel,
  onToggleDisplay,
}: {
  manager: ChatManager;
  window: _ZoteroTypes.MainWindow;
  getProfile: () => ModelProfile | undefined;
  getProfiles?: () => ModelProfile[];
  getDefaultProfileID?: () => string;
  getSettings: () => {
    systemPrompt: string;
    maxToolCalls: number;
    maxAttachments: number;
    developerDiagnostics?: boolean;
  };
  onExport: (markdown: string, suggestedName: string) => void | Promise<void>;
  onLocate: (source: SourceReference) => void;
  onOpen: (source: SourceReference) => void;
  onOpenSettings: () => void;
  loadModels?: (profile?: ModelProfile) => Promise<string[]>;
  onSelectModel?: (value: ModelSelection) => void;
  onToggleDisplay?: () => void;
}) {
  const t = useMenuText();
  const shellRef = useRef<HTMLDivElement>(null);
  const snapshot = useSyncExternalStore(
    manager.subscribe.bind(manager),
    manager.getSnapshot,
    manager.getServerSnapshot,
  );
  const uiWindow = () => shellRef.current?.ownerDocument?.defaultView || win;
  const [editing, setEditing] = useState<{ id: string; text: string }>();
  const [editError, setEditError] = useState("");
  const [checkingEdit, setCheckingEdit] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const contextDialog = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const findToggle = useRef<HTMLButtonElement>(null);
  const draftKey = snapshot.active?.id || "new";
  const [findKey, setFindKey] = useState<string>();
  const finding = findKey === draftKey;
  const findOrigin = useRef<HTMLElement | null>(null);
  const closeFind = () => {
    setFindKey(undefined);
    const origin = findOrigin.current;
    (origin?.isConnected && shellRef.current?.contains(origin)
      ? origin
      : findToggle.current
    )?.focus({ preventScroll: true });
  };
  const openFind = () => {
    if (!finding)
      findOrigin.current = shellRef.current?.ownerDocument
        ?.activeElement as HTMLElement | null;
    setFindKey(draftKey);
    const input =
      shellRef.current?.querySelector<HTMLInputElement>(".zaichat-find input");
    input?.focus();
    input?.select();
  };
  const [citation, setCitation] = useState<{
    messageID: string;
    sourceID: string;
    trigger: HTMLButtonElement;
  }>();
  const showEvidence = (
    messageID: string,
    source: SourceReference,
    trigger: HTMLButtonElement,
  ) => {
    const anchorID = "evidence-" + messageID + "-" + source.sourceID;
    const target = Array.from<HTMLElement>(
      (shellRef.current?.querySelectorAll(".zaichat-evidence-anchor") as
        | NodeListOf<HTMLElement>
        | undefined) || [],
    ).find((anchor) => anchor.id === anchorID);
    if (!target) {
      onLocate(source);
      return;
    }
    flushSync(() => setCitation({ messageID, sourceID: source.sourceID, trigger }));
    for (
      let parent = target.parentElement;
      parent && parent !== shellRef.current;
      parent = parent.parentElement
    ) {
      if (parent.localName === "details") parent.setAttribute("open", "");
    }
    const excerpt = target.closest(".zaichat-evidence-passage")?.querySelector("p");
    if (excerpt) excerpt.scrollTop = 0;
    target.focus({ preventScroll: true });
    (
      target.closest(".zaichat-evidence-passage,.zaichat-source-entry") || target
    ).scrollIntoView({ block: "center" });
  };
  useEffect(() => {
    if (editing) editRef.current?.focus();
  }, [editing?.id]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState<"quick" | "details" | undefined>();
  const historyToggle = useRef<HTMLButtonElement>(null);
  const modelToggle = useRef<HTMLButtonElement>(null);
  const closeModel = () => {
    setModelOpen(undefined);
    modelToggle.current?.focus();
  };
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[draftKey] || "";
  const [modes, setModes] = useState<Record<string, QuickTaskID | undefined>>({});
  const task = quickTasks.find((item) => item.id === modes[draftKey]);
  const setTask = (id?: QuickTaskID) => setModes((old) => ({ ...old, [draftKey]: id }));
  const title = snapshot.active ? displayTitle(snapshot.active) : "";
  const lastMessage = snapshot.active?.messages.at(-1);
  const { messagesRef, away, latest } = useChatScroll(
    draftKey,
    Boolean(snapshot.active?.branchOf),
    lastMessage?.id,
    snapshot.streamingText,
    finding,
  );
  useEffect(() => {
    if (contextOpen)
      contextDialog.current
        ?.querySelector<HTMLElement>(
          "input:not(:disabled),.zaichat-dialog-actions button",
        )
        ?.focus({ preventScroll: true });
  }, [contextOpen]);
  const rememberFocus = () => {
    returnTo.current = shellRef.current?.ownerDocument!
      .activeElement as HTMLElement | null;
  };
  const dismissDialog = () => {
    setEditing(undefined);
    setContextOpen(false);
    const previous = returnTo.current;
    (previous?.isConnected && shellRef.current?.contains(previous)
      ? previous
      : composerRef.current
    )?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const input = composerRef.current;
    if (!input) return;
    let width = input.clientWidth;
    const measure = () => {
      input.style.height = "auto";
      input.style.height = Math.min(150, input.scrollHeight + 2) + "px";
    };
    measure();
    const view = input.ownerDocument?.defaultView;
    if (!view?.ResizeObserver) return;
    const observer = new view.ResizeObserver(() => {
      if (width === input.clientWidth) return;
      width = input.clientWidth;
      measure();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [draft, draftKey, task]);
  const setDraft = (value: string) =>
    setDrafts((previous) => ({ ...previous, [draftKey]: value }));
  const [followUpMode, setFollowUpMode] = useState<"steer" | "queue">("steer");
  const [selectedContext, setSelectedContext] = useState<AvailableContext[]>([]);
  const [choices, setChoices] = useState<AvailableContext[]>([]);
  const [contextNotice, setContextNotice] = useState("");
  const [sendError, setSendError] = useState("");
  const accepting = useRef(false);
  const available = [
    ...selectedContext.filter((entry) => !choices.some((x) => x.id === entry.id)),
    ...choices,
  ];
  const refreshContext = () => {
    const latest = manager.availableContext(win);
    const refreshed = reconcileContext(selectedContext, latest);
    const changed = refreshed.length !== selectedContext.length;
    setChoices(latest);
    setSelectedContext(refreshed);
    setContextNotice(
      changed ? t("Reader selection changed. Check the new text to attach it.") : "",
    );
    return changed;
  };
  const checkSelection = () => {
    if (selectedContext.some((e) => e.kind === "selection") && refreshContext())
      throw new Error(t("Reader selection changed. Check the new text to attach it."));
  };
  const openContext = () => {
    rememberFocus();
    refreshContext();
    setContextOpen(true);
  };
  const blocked = Boolean(snapshot.pendingBatch || snapshot.writing);
  const parent = snapshot.conversations.find(
    (row) => row.id === snapshot.active?.branchOf?.conversationID && !row.unreadable,
  );
  const original = snapshot.active?.messages.find((m) => m.id === editing?.id);
  const editScope = original?.contextRefs
    ? original.contextRefs.searchScope
    : snapshot.active?.searchScope;
  const profile = getProfile();
  const cachedProtocol =
    profile?.protocol === "auto" && manager.getCachedProtocol?.(profile);
  const usage = conversationUsage(snapshot.active);
  const modelLabel = profile
    ? profile.model + " · " + t(reasoningLabel(profile))
    : t("配置模型");
  const activeRun =
    snapshot.running && snapshot.runningConversationID === snapshot.active?.id;
  useEffect(() => {
    setFindKey(undefined);
    setCitation(undefined);
    setSelectedContext([]);
    setChoices([]);
    setContextNotice("");
    setSendError("");
    setEditing(undefined);
    setContextOpen(false);
  }, [draftKey]);

  const send = async (mode = followUpMode, reply?: string) => {
    if (blocked || accepting.current) return;
    const selectedProfile = getProfile();
    if (!selectedProfile) {
      onOpenSettings();
      return;
    }
    const value = reply ?? draft;
    if (!value.trim()) return;
    const chosen = reply === undefined && !snapshot.question ? task?.id : undefined;
    accepting.current = true;
    setSendError("");
    let accepted = false;
    const clearAccepted = () => {
      if (accepted) return;
      accepted = true;
      accepting.current = false;
      if (manager.getSnapshot().active?.id === draftKey && !snapshot.running) {
        setFindKey(undefined);
        latest();
      }
      setSelectedContext([]);
      setChoices([]);
      setContextOpen(false);
      if (reply !== undefined) return;
      setDrafts((old) => (old[draftKey] === value ? { ...old, [draftKey]: "" } : old));
      if (chosen)
        setModes((old) =>
          old[draftKey] === chosen ? { ...old, [draftKey]: undefined } : old,
        );
    };
    try {
      checkSelection();
      await manager.submit(
        value,
        selectedContext,
        selectedProfile,
        getSettings().systemPrompt,
        getSettings(),
        snapshot.question ? "steer" : mode,
        chosen,
        clearAccepted,
      );
      clearAccepted();
    } catch (error) {
      if (!accepted) accepting.current = false;
      if (manager.getSnapshot().active?.id === draftKey)
        setSendError(t(error instanceof Error ? error.message : String(error)));
    }
  };

  const rerun = (messageID: string, current: string) => {
    rememberFocus();
    setEditError("");
    setEditing({ id: messageID, text: current });
  };
  const submitEdit = async () => {
    const selectedProfile = getProfile();
    if (!editing?.text.trim() || accepting.current || blocked) return;
    if (!selectedProfile) return onOpenSettings();
    const message = editing;
    accepting.current = true;
    setCheckingEdit(true);
    let accepted = false;
    const clearAccepted = () => {
      if (accepted) return;
      accepted = true;
      accepting.current = false;
      setCheckingEdit(false);
      setEditing(undefined);
      setSelectedContext([]);
      setChoices([]);
    };
    try {
      checkSelection();
      await manager.editAndRerun(
        message.id,
        message.text,
        selectedContext,
        selectedProfile,
        getSettings().systemPrompt,
        getSettings(),
        clearAccepted,
      );
      clearAccepted();
    } catch (error) {
      if (!accepted) accepting.current = false;
      if (!accepted) setCheckingEdit(false);
      if (!accepted && manager.getSnapshot().active?.id === draftKey)
        setEditError(t(error instanceof Error ? error.message : String(error)));
    }
  };

  return (
    <div
      className="zaichat-shell"
      ref={shellRef}
      onKeyDown={(event) => {
        if (
          !lastMessage ||
          event.defaultPrevented ||
          !(event.ctrlKey || event.metaKey) ||
          event.altKey ||
          event.shiftKey ||
          event.key.toLowerCase() !== "f" ||
          event.nativeEvent.isComposing ||
          event.currentTarget.querySelector(
            '[aria-modal="true"],.zaichat-select-menu',
          ) ||
          (event.target as Element).closest(".zaichat-history-dialog")
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        openFind();
      }}
    >
      <div className="zaichat-header">
        <img
          className="zaichat-brand-icon"
          src={`${rootURI}content/icons/icon32.png`}
          alt="ZaiChat"
        />
        <button
          className="zaichat-icon-button"
          ref={historyToggle}
          aria-expanded={historyOpen}
          title={t("Chat history")}
          aria-label={t("Chat history")}
          onClick={() => setHistoryOpen((value) => !value)}
        >
          <HeaderIcon name="history" />
        </button>
        <div className="zaichat-heading">
          <strong title={title}>
            {!title || title === "New chat" ? t("New chat") : title}
          </strong>
          <button
            ref={modelToggle}
            aria-expanded={Boolean(modelOpen)}
            title={profile ? profile.displayName + " · " + modelLabel : modelLabel}
            disabled={snapshot.running}
            onClick={() =>
              profile && onSelectModel ? setModelOpen("quick") : onOpenSettings()
            }
          >
            <span>{modelLabel}</span>
            {profile && <span aria-hidden="true">▾</span>}
          </button>
        </div>
        {lastMessage && (
          <button
            className="zaichat-icon-button zaichat-find-toggle"
            ref={findToggle}
            aria-label={t("Find in this chat")}
            aria-expanded={finding}
            title={t("Find in this chat") + " · Ctrl/Cmd+F"}
            onClick={() => (finding ? closeFind() : openFind())}
          >
            <HeaderIcon name="find" />
          </button>
        )}
        <button
          className="zaichat-icon-button"
          title={t("Rename")}
          aria-label={t("Rename conversation")}
          onClick={() => {
            const newTitle = uiWindow().prompt(t("Conversation title"), title);
            if (newTitle != null) manager.renameActive(newTitle);
          }}
        >
          <HeaderIcon name="rename" />
        </button>
        <button
          className="zaichat-icon-button"
          title={t("New chat")}
          aria-label={t("New chat")}
          onClick={() => manager.newConversation()}
        >
          <HeaderIcon name="add" />
        </button>
        {onToggleDisplay && (
          <button
            className="zaichat-icon-button"
            title={t("切换侧栏 / 独立窗口")}
            aria-label={t("切换显示方式")}
            onClick={() => {
              if (finding) flushSync(() => setFindKey(undefined));
              onToggleDisplay();
            }}
          >
            <HeaderIcon name="window" />
          </button>
        )}
      </div>

      <div className="zaichat-body">
        {historyOpen && (
          <HistoryPanel
            manager={manager}
            entries={snapshot.conversations}
            activeID={snapshot.active?.id}
            runningID={snapshot.running ? snapshot.runningConversationID : undefined}
            pendingIDs={snapshot.pendingConversationIDs}
            close={() => {
              setHistoryOpen(false);
              historyToggle.current?.focus();
            }}
            exportChat={(entry) =>
              onExport(
                manager.exportMarkdown(entry.id),
                safeFilename(entry.title) + ".md",
              )
            }
          />
        )}
        <div className="zaichat-main">
          {finding && (
            <ConversationFind
              key={draftKey}
              messages={messagesRef}
              close={closeFind}
              revision={lastMessage?.id || ""}
            />
          )}
          {parent && (
            <div className="zaichat-branch">
              <span>{t("Branch")}</span>
              <button
                title={parent.title}
                onClick={() => manager.selectConversation(parent.id)}
              >
                <span>{t("Back to {title}", { title: parent.title })}</span>
              </button>
            </div>
          )}
          <div className="zaichat-messages" ref={messagesRef} tabIndex={0}>
            {!snapshot.active?.messages.length && (
              <div className="zaichat-empty-state">
                <img src={`${rootURI}content/icons/icon48.png`} alt="" />
                <strong>{t("Ask your library")}</strong>
                <p>
                  {t(
                    profile
                      ? "Choose a task or type your question below."
                      : "Find, compare, summarize, or organize papers in My Library.",
                  )}
                </p>
                {profile && (
                  <div className="zaichat-start-tasks">
                    {quickTasks.map((entry) => (
                      <button
                        key={entry.id}
                        aria-pressed={task?.id === entry.id}
                        aria-label={t(entry.label)}
                        title={t(taskHints[entry.id])}
                        onClick={() => {
                          setTask(task?.id === entry.id ? undefined : entry.id);
                          composerRef.current?.focus();
                        }}
                      >
                        <HeaderIcon name={entry.id} />
                        <span>{t(entry.label)}</span>
                        <small>{t(taskHints[entry.id])}</small>
                      </button>
                    ))}
                  </div>
                )}
                {!profile && (
                  <button onClick={onOpenSettings}>{t("Configure a model")}</button>
                )}
              </div>
            )}
            {snapshot.active?.messages
              .filter(
                (message) =>
                  !snapshot.question || message.questionID !== snapshot.question.id,
              )
              .map((message) => answerView(userView(message)))
              .map((message) => (
                <div
                  key={draftKey + ":" + message.id}
                  className={`zaichat-message ${message.error ? "zaichat-error" : ""}`}
                  data-role={message.role}
                  data-papers={Boolean(message.sourceRefs?.length)}
                >
                  <div className="zaichat-answer-body">
                    <div className="zaichat-message-bubble">
                      <div className="zaichat-message-label">
                        {message.role === "user" ? t("你") : "ZaiChat"}
                        {message.quickTask && (
                          <span className="zaichat-task-badge">
                            {t(taskLabel(message.quickTask))}
                          </span>
                        )}
                        {message.delivery && (
                          <span
                            className="zaichat-delivery"
                            data-delivery={message.delivery}
                          >
                            {t(
                              message.delivery === "pending"
                                ? "Guidance pending"
                                : message.delivery === "applied"
                                  ? "Guidance applied"
                                  : "Not applied; resend if needed",
                            )}
                          </span>
                        )}
                      </div>
                      {message.role === "assistant" ? (
                        <MessageText
                          text={message.displayText}
                          sources={message.sourceRefs}
                          onSource={(source, trigger) =>
                            showEvidence(message.id, source, trigger)
                          }
                        />
                      ) : (
                        <div className="zaichat-user-text">{message.displayText}</div>
                      )}
                    </div>
                    {message.role === "assistant" && message.displayText.trim() && (
                      <AnswerActions
                        message={message}
                        retry={
                          lastMessage?.id === message.id &&
                          !snapshot.running &&
                          snapshot.active?.messages.some((m) => m.role === "user")
                            ? () => {
                                const prior = snapshot.active?.messages.findLast(
                                  (m) =>
                                    m.role === "user" &&
                                    (!m.delivery || m.delivery === "applied"),
                                );
                                if (prior) rerun(prior.id, userView(prior).displayText);
                              }
                            : undefined
                        }
                        manager={manager}
                        window={win}
                        disabled={snapshot.running || blocked}
                        copy={(value) => copyText(uiWindow(), value)}
                      />
                    )}
                    {Boolean(message.evidenceCoverage?.length) && (
                      <details>
                        <summary>{t("本轮全文读取范围（插件记录）")}</summary>
                        {groupSources(message.evidenceCoverage || []).map((sources) => (
                          <p
                            key={`${sources[0].item.libraryID}:${sources[0].item.itemKey}`}
                          >
                            {sources[0].label}:{" "}
                            {[
                              ...new Set(
                                sources
                                  .map((source) => evidenceCoverage(source, t))
                                  .filter(Boolean),
                              ),
                            ].join("；")}
                          </p>
                        ))}
                      </details>
                    )}
                    {message.agentEvents?.some(
                      (event) =>
                        !["diagnostic", "provider-reasoning"].includes(event.type),
                    ) ? (
                      <details className="zaichat-agent-events">
                        <summary>
                          {
                            message.agentEvents.filter(
                              (event) =>
                                !["diagnostic", "provider-reasoning"].includes(
                                  event.type,
                                ),
                            ).length
                          }{" "}
                          {t("agent events")}
                        </summary>
                        <button
                          className="zaichat-copy-events"
                          onClick={() =>
                            void copyText(
                              win,
                              compactAgentEvents(
                                (message.agentEvents || []).filter(
                                  (event) =>
                                    !["diagnostic", "provider-reasoning"].includes(
                                      event.type,
                                    ),
                                ),
                              )
                                .map((event) => event.summary)
                                .join("\n"),
                            )
                          }
                        >
                          {t("Copy events")}
                        </button>
                        <div className="zaichat-agent-event-text">
                          {compactAgentEvents(
                            message.agentEvents.filter(
                              (event) =>
                                !["diagnostic", "provider-reasoning"].includes(
                                  event.type,
                                ),
                            ),
                          ).map((event) => (
                            <div key={event.id}>{event.summary}</div>
                          ))}
                        </div>
                      </details>
                    ) : null}
                    {getSettings().developerDiagnostics &&
                    message.agentEvents?.some((event) =>
                      ["diagnostic", "provider-reasoning"].includes(event.type),
                    ) ? (
                      <DeveloperDiagnostics
                        win={win}
                        events={message.agentEvents.filter((event) =>
                          ["diagnostic", "provider-reasoning"].includes(event.type),
                        )}
                      />
                    ) : null}
                    {message.role === "user" && !snapshot.running && (
                      <div className="zaichat-message-actions">
                        <button
                          disabled={blocked}
                          onClick={() => rerun(message.id, message.displayText)}
                        >
                          {t("编辑并重试")}
                        </button>
                      </div>
                    )}
                  </div>
                  {message.sourceRefs?.length ? (
                    <PaperCards
                      message={message}
                      onOpen={onOpen}
                      onLocate={onLocate}
                      activeSource={
                        citation?.messageID === message.id
                          ? citation.sourceID
                          : undefined
                      }
                      onReturn={() => {
                        citation?.trigger.focus({ preventScroll: true });
                        citation?.trigger.scrollIntoView({ block: "center" });
                        setCitation(undefined);
                      }}
                      disabled={snapshot.running || blocked}
                      onFollow={(ids, compare) => {
                        try {
                          manager.useAnswerPapers(message.id, ids);
                        } catch (error) {
                          uiWindow().alert(
                            error instanceof Error ? error.message : String(error),
                          );
                          return false;
                        }
                        setTask(compare ? "compare" : undefined);
                        if (compare && !draft.trim())
                          setDraft(
                            t(
                              "Compare the selected papers on their methods, findings and limitations.",
                            ),
                          );
                        composerRef.current?.focus();
                        return true;
                      }}
                    />
                  ) : null}
                </div>
              ))}
            {snapshot.streamingText && (
              <div className="zaichat-message" data-role="assistant">
                <div className="zaichat-message-bubble">
                  <div className="zaichat-message-label">ZaiChat</div>
                  <MessageText text={snapshot.streamingText} />
                </div>
              </div>
            )}
            {snapshot.pendingBatch && (
              <ApprovalCard
                key={snapshot.pendingBatch.id}
                manager={manager}
                batch={snapshot.pendingBatch}
                disabled={Boolean(snapshot.writing || activeRun)}
              />
            )}
            {snapshot.operations
              .filter((record) => record.status === "executed")
              .map((record) => (
                <div key={record.id} className="zaichat-card">
                  <span>{t("Write completed")}</span>{" "}
                  <button
                    disabled={blocked || activeRun}
                    onClick={() =>
                      void manager
                        .undo(record.id)
                        .catch((error) =>
                          uiWindow().alert(
                            t(error instanceof Error ? error.message : String(error)),
                          ),
                        )
                    }
                  >
                    {t("Undo")}
                  </button>
                </div>
              ))}
          </div>

          <div className="zaichat-compose-surface">
            <div className="zaichat-interaction-panels">
              {activeRun && !snapshot.question && (
                <RunProgress run={snapshot.active?.lastRun} />
              )}
              {snapshot.running && !activeRun && (
                <div className="zaichat-other-run">
                  <span>
                    {t("Another conversation is running; new messages will queue")}
                  </span>
                  <button
                    onClick={() =>
                      snapshot.runningConversationID &&
                      manager.selectConversation(snapshot.runningConversationID)
                    }
                  >
                    {t("View running conversation")}
                  </button>
                </div>
              )}
              {snapshot.question && (
                <div
                  className="zaichat-question"
                  role="region"
                  aria-label={t("Reply needed")}
                >
                  <strong>{t("Reply needed")}</strong>
                  <p>{snapshot.question.question}</p>
                  <div className="zaichat-question-choices">
                    {snapshot.question.choices.map((choice) => (
                      <button key={choice} onClick={() => void send("steer", choice)}>
                        {choice}
                      </button>
                    ))}
                  </div>
                  <small>
                    {t(
                      "Choose an option or type your own reply below. No model request is running while waiting.",
                    )}
                  </small>
                </div>
              )}
              {Boolean(snapshot.queuedMessages?.length) && (
                <details className="zaichat-message-queue" open>
                  <summary>
                    {t("Queued messages")} · {snapshot.queuedMessages.length}
                    {snapshot.queuePaused ||
                    snapshot.queuedMessages.some((entry) => entry.needsReview)
                      ? ` · ${t("Paused")}`
                      : ""}
                  </summary>
                  {snapshot.queuedMessages.map((entry) => (
                    <div className="zaichat-queue-entry" key={entry.id}>
                      <span>
                        {entry.quickTask && (
                          <strong>{t(taskLabel(entry.quickTask))} · </strong>
                        )}
                        {entry.text}
                      </span>
                      <button
                        title={t("Edit queued message")}
                        onClick={() => {
                          const value = uiWindow().prompt(
                            t("Edit queued message"),
                            entry.text,
                          );
                          if (value != null) manager.editQueued(entry.id, value);
                        }}
                      >
                        {t("Edit")}
                      </button>
                      <button
                        title={t("Remove queued message")}
                        onClick={() => manager.removeQueued(entry.id)}
                      >
                        {t("Remove")}
                      </button>
                    </div>
                  ))}
                  {!snapshot.running && !blocked && (
                    <button
                      className="zaichat-resume"
                      onClick={() => {
                        const selectedProfile = getProfile();
                        if (!selectedProfile) return onOpenSettings();
                        void manager
                          .resumeQueued(
                            selectedProfile,
                            getSettings().systemPrompt,
                            getSettings(),
                          )
                          .catch((error) =>
                            uiWindow().alert(
                              t(error instanceof Error ? error.message : String(error)),
                            ),
                          );
                      }}
                    >
                      {t("Resume queue")}
                      {profile && (
                        <small>
                          {new URL(profile.baseURL).host} · {profile.model}
                        </small>
                      )}
                    </button>
                  )}
                </details>
              )}
            </div>
            {sendError && (
              <div className="zaichat-send-error" role="alert">
                <span>{sendError}</span>
                <button aria-label={t("关闭")} onClick={() => setSendError("")}>
                  ×
                </button>
              </div>
            )}
            {snapshot.pendingBatch && (
              <button
                className="zaichat-review-link"
                onClick={() => {
                  const card =
                    shellRef.current?.querySelector<HTMLElement>(".zaichat-approval");
                  card?.focus({ preventScroll: true });
                  card?.scrollIntoView({ block: "center" });
                }}
              >
                {t("Review pending changes to continue")}
              </button>
            )}
            {!sendError &&
              !snapshot.pendingBatch &&
              !snapshot.running &&
              snapshot.status !== "Ready" && (
                <div
                  className="zaichat-status"
                  role="status"
                  data-warning={[
                    "Completed with tool errors",
                    "failed",
                    "Partial evidence",
                  ].includes(snapshot.status)}
                >
                  <span className="zaichat-status-dot" />
                  <span>{t(snapshot.status)}</span>
                </div>
              )}
            <div className="zaichat-task-bar">
              <SelectMenu
                label={t("Search scope")}
                tooltip={
                  snapshot.active?.searchScope?.kind === "items"
                    ? snapshot.active.searchScope.items
                        .map(
                          (item, index) =>
                            index + 1 + ". " + (item.title || item.itemKey),
                        )
                        .join("\n")
                    : undefined
                }
                value={snapshot.active?.searchScope?.kind || "all"}
                disabled={snapshot.running}
                options={[
                  { value: "all", label: t("Scope: My Library") },
                  {
                    value: "collection",
                    label:
                      snapshot.active?.searchScope?.kind === "collection"
                        ? t("Scope: {name}", {
                            name: snapshot.active.searchScope.collection.name,
                          })
                        : t("Use current collection (direct members)"),
                  },
                  {
                    value: "items",
                    label:
                      snapshot.active?.searchScope?.kind === "items"
                        ? t("Scope: {count} selected papers", {
                            count: snapshot.active.searchScope.items.length,
                          })
                        : t("Use selected papers"),
                  },
                ]}
                onChange={(value) => {
                  try {
                    manager.setSearchScope(value, win);
                  } catch (error) {
                    uiWindow().alert(String(error));
                  }
                }}
              />
              <div className="zaichat-task-choice" data-active={Boolean(task)}>
                <SelectMenu
                  label={t("Quick tasks")}
                  disabled={Boolean(snapshot.question)}
                  value={task?.id || ""}
                  options={[
                    { value: "", label: t("Quick tasks"), disabled: true },
                    ...quickTasks.map((task) => ({
                      value: task.id,
                      label: t(task.label),
                    })),
                  ]}
                  onChange={(id) => {
                    const task = quickTasks.find((entry) => entry.id === id);
                    if (task) {
                      setTask(task.id);
                      composerRef.current?.focus();
                    }
                  }}
                />
                {task && (
                  <button
                    aria-label={t("Clear task")}
                    title={t("Clear task")}
                    onClick={() => {
                      setTask();
                      composerRef.current?.focus();
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              {away && (
                <button
                  type="button"
                  className="zaichat-latest"
                  title={t("Jump to latest")}
                  aria-label={t("Jump to latest")}
                  onClick={() => {
                    latest();
                    messagesRef.current?.focus({ preventScroll: true });
                  }}
                >
                  <span aria-hidden="true">↓</span>
                  <span>{t("Latest")}</span>
                </button>
              )}
              <details
                className="zaichat-token-usage"
                title={t(
                  "本对话保留记录中，已完成请求由提供商报告的输入+输出累计；不是当前上下文大小或账单。旧记录、失败请求及未报告用量的请求可能缺失。",
                )}
              >
                <summary aria-label={t("Token usage")}>
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <circle
                      cx="10"
                      cy="10"
                      r="7.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                    <path
                      d="M10 2.5V10h7.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                    />
                  </svg>
                  <span>{t("Token usage")}</span>
                </summary>
                <div>
                  {profile && (
                    <div>
                      {t(
                        {
                          auto: "Auto",
                          "native-tools": "Native tools",
                          "json-actions": "Strict JSON actions",
                        }[profile.protocol],
                      )}
                      {cachedProtocol &&
                        " · " +
                          t(
                            cachedProtocol === "native-tools"
                              ? "Native tools"
                              : "Strict JSON actions",
                          )}
                    </div>
                  )}
                  {usage.reported
                    ? t("Reported {total} tokens (input {input} / output {output})", {
                        total: usage.totalTokens.toLocaleString(),
                        input: usage.promptTokens.toLocaleString(),
                        output: usage.completionTokens.toLocaleString(),
                      })
                    : t("Token 用量：尚无提供商报告")}
                  {usage.missing
                    ? ` · ${t("{count} unreported requests", { count: usage.missing })}`
                    : ""}
                </div>
              </details>
            </div>
            <div className="zaichat-composer">
              {selectedContext.length > 0 && (
                <div className="zaichat-attached">
                  <button
                    className="zaichat-context-summary"
                    onClick={openContext}
                    title={selectedContext.map((e) => e.label).join("\n")}
                  >
                    <span>
                      {t("Next message only · {count}", {
                        count: selectedContext.length,
                      })}{" "}
                      · {selectedContext.map((entry) => entry.label).join(", ")}
                    </span>
                  </button>
                  <button
                    aria-label={t("Clear")}
                    onClick={() => {
                      setSelectedContext([]);
                      setSendError("");
                    }}
                  >
                    ×
                  </button>
                </div>
              )}
              <textarea
                ref={composerRef}
                rows={2}
                title={t(
                  activeRun && !snapshot.question
                    ? "Enter uses selected mode · Ctrl/Cmd+Enter queues"
                    : "Enter 发送 · Shift+Enter 换行",
                )}
                aria-label={t("Message")}
                value={draft}
                placeholder={t(
                  snapshot.question
                    ? "Type your reply…"
                    : task
                      ? task.hint
                      : activeRun
                        ? "Add a detail or redirect this task…"
                        : "描述你想找的文献，或提出一个问题…",
                )}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing &&
                    event.keyCode !== 229
                  ) {
                    event.preventDefault();
                    void send(
                      snapshot.running && (event.ctrlKey || event.metaKey)
                        ? "queue"
                        : followUpMode,
                    );
                  }
                }}
              />
              <div className="zaichat-composer-actions">
                <button
                  className="zaichat-context-button"
                  title={t("Choose context")}
                  aria-label={t("Choose context")}
                  onClick={openContext}
                >
                  <HeaderIcon name="add" />
                  {!activeRun && <span>{t("Add context")}</span>}
                </button>
                {!activeRun && !snapshot.running && !snapshot.question && (
                  <span className="zaichat-input-hint">
                    {t("Enter to send · Shift+Enter for a new line")}
                  </span>
                )}
                {activeRun && (
                  <button
                    className="zaichat-stop-button"
                    onClick={() => manager.stop()}
                  >
                    {t("Stop")}
                  </button>
                )}
                {activeRun && !snapshot.question && (
                  <SelectMenu
                    label={t("Follow-up behavior")}
                    value={followUpMode}
                    options={[
                      { value: "steer", label: t("Steer this task") },
                      { value: "queue", label: t("Queue next message") },
                    ]}
                    onChange={(value) => setFollowUpMode(value as "steer" | "queue")}
                  />
                )}
                <button
                  className="zaichat-send-button zaichat-primary-button"
                  disabled={!draft.trim() || blocked}
                  onClick={() => void send()}
                >
                  {t(
                    snapshot.question
                      ? "Reply"
                      : activeRun
                        ? followUpMode === "steer"
                          ? "Steer"
                          : "Queue"
                        : snapshot.running
                          ? "Queue"
                          : "Send",
                  )}{" "}
                  ↑
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {editing && (
        <div
          className="zaichat-dialog-backdrop"
          onKeyDown={(event) =>
            handleDialogKey(event, () => {
              if (!checkingEdit) dismissDialog();
            })
          }
        >
          <div
            className="zaichat-dialog zaichat-edit-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("Edit message")}
          >
            <div className="zaichat-dialog-header">
              <strong>{t("Edit message")}</strong>
              <button
                disabled={checkingEdit}
                aria-label={t("关闭")}
                onClick={dismissDialog}
              >
                ×
              </button>
            </div>
            <div className="zaichat-branch-info">
              <strong>{t("Start a branch and keep the original chat")}</strong>
              <span title={profile ? profileLabel(profile) : undefined}>
                {profile ? profileLabel(profile) : t("配置模型")}
              </span>
              <span
                title={
                  editScope?.kind === "collection"
                    ? editScope.collection.name
                    : undefined
                }
              >
                {editScope?.kind === "items"
                  ? t("Scope: {count} selected papers", {
                      count: editScope.items.length,
                    })
                  : editScope?.kind === "collection"
                    ? t("Scope: {name}", { name: editScope.collection.name })
                    : t("Scope: My Library")}
              </span>
              <span>
                {t("Only current attachments are added ({count}).", {
                  count: selectedContext.length,
                })}
              </span>
            </div>
            <textarea
              ref={editRef}
              readOnly={checkingEdit}
              aria-label={t("Edit message")}
              value={editing.text}
              onChange={(event) => setEditing({ ...editing, text: event.target.value })}
            />
            {editError && <p role="alert">{editError}</p>}
            <div className="zaichat-dialog-actions">
              <button disabled={checkingEdit} onClick={dismissDialog}>
                {t("Cancel")}
              </button>
              <button
                className="zaichat-primary-button"
                disabled={
                  checkingEdit || !editing.text.trim() || snapshot.running || blocked
                }
                onClick={() => void submitEdit()}
              >
                {t(checkingEdit ? "Checking scope…" : "Edit & rerun")}
              </button>
            </div>
          </div>
        </div>
      )}
      {modelOpen === "quick" && profile && onSelectModel && (
        <QuickSwitch
          profile={profile}
          profiles={getProfiles?.()}
          defaultProfileID={getDefaultProfileID?.()}
          manage={onOpenSettings}
          close={closeModel}
          advanced={() => (loadModels ? setModelOpen("details") : onOpenSettings())}
          save={onSelectModel}
        />
      )}
      {modelOpen === "details" && profile && loadModels && onSelectModel && (
        <ModelPicker
          profile={profile}
          profiles={getProfiles?.()}
          defaultProfileID={getDefaultProfileID?.()}
          onOpenSettings={onOpenSettings}
          loadModels={loadModels}
          onSave={onSelectModel}
          onClose={closeModel}
        />
      )}
      {contextOpen && (
        <div
          className="zaichat-dialog-backdrop"
          role="presentation"
          onKeyDown={(event) => handleDialogKey(event, dismissDialog)}
          onClick={(event) => {
            if (event.target === event.currentTarget) dismissDialog();
          }}
        >
          <div
            className="zaichat-dialog zaichat-context-dialog"
            ref={contextDialog}
            role="dialog"
            aria-modal="true"
            aria-label={t("Choose context")}
          >
            <div className="zaichat-dialog-header">
              <div>
                <strong>{t("Attach context")}</strong>
                <span>{t("Only checked items are sent with your next message.")}</span>
              </div>
              <button aria-label={t("Close context")} onClick={dismissDialog}>
                ×
              </button>
            </div>
            {contextNotice && <div role="status">{contextNotice}</div>}
            <div className="zaichat-dialog-list zaichat-context-list">
              {available.length ? (
                available.map((entry) => {
                  const selected = selectedContext.some(
                    (value) => value.id === entry.id,
                  );
                  return (
                    <label key={entry.id} className="zaichat-context-option">
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={() => {
                          setContextNotice("");
                          setSendError("");
                          setSelectedContext((values) =>
                            selected
                              ? values.filter((value) => value.id !== entry.id)
                              : [...values, entry],
                          );
                        }}
                      />
                      <span>
                        <strong>{contextKindLabel(entry.kind, t)}</strong>
                        {entry.label}
                        {entry.kind === "selection" && (
                          <small>{entry.ephemeralText?.slice(0, 100)}</small>
                        )}
                      </span>
                    </label>
                  );
                })
              ) : (
                <p className="zaichat-dialog-empty">
                  {t(
                    "Select an item, collection, annotation, or reader text in Zotero, then refresh this list.",
                  )}
                </p>
              )}
            </div>
            <div className="zaichat-dialog-actions">
              <button onClick={refreshContext}>{t("Refresh")}</button>
              <button
                disabled={!selectedContext.length}
                onClick={() => {
                  setSelectedContext([]);
                  setSendError("");
                }}
              >
                {t("Clear")}
              </button>
              <button
                className="zaichat-primary-button"
                onClick={() => {
                  setContextOpen(false);
                  composerRef.current?.focus();
                }}
              >
                {t("Done")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DeveloperDiagnostics({
  win,
  events,
}: {
  win: _ZoteroTypes.MainWindow;
  events: import("../core/types").AgentEvent[];
}) {
  const t = useMenuText();
  const reasoning = events.filter(
    (event) => event.type === "provider-reasoning" && event.reasoningContent,
  );
  const structured = events.filter((event) => event.type === "diagnostic");
  const copyValue = [
    ...structured.map(
      (event) => `${event.summary}\n${JSON.stringify(event.details || {}, null, 2)}`,
    ),
    ...reasoning.map((event) => `${event.summary}\n${event.reasoningContent || ""}`),
  ].join("\n\n");
  return (
    <details className="zaichat-developer-diagnostics">
      <summary>{t("Developer diagnostics")}</summary>
      <button onClick={() => void copyText(win, copyValue)}>
        {t("Copy diagnostics")}
      </button>
      {structured.length ? (
        <details>
          <summary>
            {t("Structured Agent trace")} ({structured.length})
          </summary>
          {structured.map((event) => (
            <div key={event.id} className="zaichat-diagnostic-record">
              <strong>{event.summary}</strong>
              <pre>{JSON.stringify(event.details || {}, null, 2)}</pre>
            </div>
          ))}
        </details>
      ) : null}
      {reasoning.map((event) => (
        <details key={event.id} className="zaichat-provider-reasoning">
          <summary>{t("Model reasoning (provider-returned)")}</summary>
          <button onClick={() => void copyText(win, event.reasoningContent || "")}>
            {t("Copy reasoning")}
          </button>
          <pre>{event.reasoningContent}</pre>
        </details>
      ))}
    </details>
  );
}

function contextKindLabel(
  kind: AvailableContext["kind"],
  t: ReturnType<typeof useMenuText>,
): string {
  return {
    item: t("Item"),
    attachment: t("Attachment"),
    note: t("Note"),
    annotation: t("Annotation"),
    collection: t("Collection"),
    selection: t("Reader selection"),
  }[kind];
}

function safeFilename(value: string): string {
  return (
    [...value]
      .map((character) => (character.charCodeAt(0) < 32 ? " " : character))
      .join("")
      .replace(/[<>:"/\\|?*]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "")
      .slice(0, 80) || "zaichat-conversation"
  );
}

async function copyText(win: Window, value: string): Promise<void> {
  try {
    await win.navigator.clipboard.writeText(value);
  } catch {
    const helper = win.document.createElement("textarea");
    helper.value = value;
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    (win.document.body || win.document.documentElement)?.append(helper);
    helper.select();
    try {
      if (!win.document.execCommand("copy")) throw new Error("Clipboard unavailable");
    } finally {
      helper.remove();
    }
  }
}

function ApprovalCard({
  manager,
  batch,
  disabled,
}: {
  manager: ChatManager;
  batch: PendingWriteBatch;
  disabled: boolean;
}) {
  const t = useMenuText();
  const [error, setError] = useState("");
  const resolve = async (approve: boolean) => {
    try {
      setError("");
      if (approve) await manager.approve(selected, batch.id);
      else manager.reject(batch.id);
    } catch (e) {
      setError(t(e instanceof Error ? e.message : String(e)));
    }
  };
  const [selected, setSelected] = useState<string[]>(
    batch.proposals.map((proposal) => proposal.id),
  );
  return (
    <div className="zaichat-approval zaichat-card" tabIndex={-1}>
      <strong>{t("Approval required")}</strong>
      {batch.proposals.map((proposal) => (
        <label key={proposal.id}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={selected.includes(proposal.id)}
            onChange={() =>
              setSelected((values) =>
                values.includes(proposal.id)
                  ? values.filter((id) => id !== proposal.id)
                  : [...values, proposal.id],
              )
            }
          />{" "}
          <span>{proposal.label}</span>
        </label>
      ))}
      {error && <div role="alert">{error}</div>}
      <div className="zaichat-dialog-actions">
        <button
          className="zaichat-primary-button"
          disabled={disabled || !selected.length}
          onClick={() => void resolve(true)}
        >
          {t("Approve selected")}
        </button>{" "}
        <button disabled={disabled} onClick={() => void resolve(false)}>
          {t("Reject")}
        </button>
      </div>
    </div>
  );
}
