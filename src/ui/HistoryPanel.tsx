import React, { useEffect, useRef, useState } from "react";
import type { ChatManager } from "../core/chatManager";
import type { ConversationIndexEntry } from "../core/types";
import { useMenuText } from "./menuLocale";

export function historyGroups(entries: ConversationIndexEntry[], now = new Date()) {
  const day = (offset: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset).getTime();
  const [today, yesterday, week, month] = [0, 1, 6, 29].map(day);
  const groups = [
    "Pinned",
    "Today",
    "Yesterday",
    "Previous 7 days",
    "Previous 30 days",
    "Older",
  ].map((label) => ({ label, rows: [] as ConversationIndexEntry[] }));
  for (const row of entries) {
    const time = Date.parse(row.updatedAt);
    const index = row.pinned
      ? 0
      : time >= today
        ? 1
        : time >= yesterday
          ? 2
          : time >= week
            ? 3
            : time >= month
              ? 4
              : 5;
    groups[index].rows.push(row);
  }
  return groups.filter((group) => group.rows.length);
}

export function HistoryPanel({
  manager,
  entries,
  activeID,
  runningID,
  pendingIDs,
  close,
  exportChat,
}: {
  manager: ChatManager;
  entries: ConversationIndexEntry[];
  activeID?: string;
  runningID?: string;
  pendingIDs?: string[];
  close: () => void;
  exportChat: (entry: ConversationIndexEntry) => void | Promise<void>;
}) {
  const t = useMenuText();
  const host = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [docked, setDocked] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const isDocked = () =>
    host.current?.ownerDocument?.defaultView?.getComputedStyle(host.current)
      ?.position === "static";
  const filtered = query.trim() ? manager.searchConversations(query) : entries;
  useEffect(() => {
    const body = host.current!.parentElement!;
    const measure = () => setDocked(isDocked());
    measure();
    const win = body.ownerDocument!.defaultView!;
    const Observer = win.ResizeObserver;
    const observer = new Observer(measure);
    observer.observe(body);
    // Background Zotero windows can defer ResizeObserver until the next paint.
    win.addEventListener("resize", measure);
    search.current?.focus();
    return () => {
      observer.disconnect();
      win.removeEventListener("resize", measure);
    };
  }, []);
  const choose = (id?: string) => {
    if (id) manager.selectConversation(id);
    else manager.newConversation();
    setExpanded(undefined);
    setEditing(undefined);
    if (!id) setQuery("");
    if (!isDocked()) close();
  };
  const save = (id: string) => {
    if (!name.trim()) return;
    manager.renameConversation(id, name);
    setEditing(undefined);
    setExpanded(undefined);
  };
  const action = async (run: () => void | Promise<void>) => {
    setError("");
    try {
      await run();
      setExpanded(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div
      className="zaichat-history-host"
      ref={host}
      data-docked={docked}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDocked()) close();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          if (editing) setEditing(undefined);
          else if (expanded) setExpanded(undefined);
          else close();
        }
        if (e.key === "Tab" && !isDocked()) {
          const fields = [
            ...host.current!.querySelectorAll<HTMLElement>(
              "button:not(:disabled),input",
            ),
          ].filter((x) => x.getClientRects().length);
          if (e.shiftKey && e.target === fields[0]) {
            e.preventDefault();
            fields.at(-1)?.focus();
          } else if (!e.shiftKey && e.target === fields.at(-1)) {
            e.preventDefault();
            fields[0]?.focus();
          }
        }
      }}
    >
      <div
        className="zaichat-history-dialog"
        role="dialog"
        aria-modal={!docked}
        aria-label={t("Chat history")}
      >
        <div className="zaichat-dialog-header">
          <strong>{t("Chat history")}</strong>
          <button
            title={t("New chat")}
            aria-label={t("New chat")}
            onClick={() => choose()}
          >
            ＋
          </button>
          <button aria-label={t("Close chat history")} onClick={close}>
            ×
          </button>
        </div>
        <div className="zaichat-history-search">
          <input
            className="zaichat-dialog-search"
            ref={search}
            aria-label={t("Search chats")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setExpanded(undefined);
              setEditing(undefined);
            }}
            title={t("Search titles and messages")}
            placeholder={t("Search chats")}
          />
          {query && (
            <button
              aria-label={t("Clear search")}
              onClick={() => {
                setQuery("");
                search.current?.focus();
              }}
            >
              ×
            </button>
          )}
        </div>
        {error && <div role="alert">{error}</div>}
        <div className="zaichat-dialog-list">
          {!filtered.length && (
            <p className="zaichat-history-empty">{t("No matching conversations")}</p>
          )}
          {historyGroups(filtered).map((group) => (
            <div className="zaichat-history-group" key={group.label}>
              <div className="zaichat-history-group-name">{t(group.label)}</div>
              {group.rows.map((row) => {
                const title = row.title === "New chat" ? t("New chat") : row.title;
                const open = expanded === row.id;
                const date = new Date(row.updatedAt);
                const valid = Number.isFinite(date.getTime());
                return (
                  <div
                    key={row.id}
                    className="zaichat-history-row"
                    data-current={row.id === activeID}
                  >
                    {editing === row.id ? (
                      <div className="zaichat-history-edit">
                        <input
                          autoFocus
                          value={name}
                          maxLength={120}
                          aria-label={t("Conversation title")}
                          onChange={(e) => setName(e.target.value)}
                          onKeyDown={(e) => {
                            if (
                              e.key === "Enter" &&
                              !e.nativeEvent.isComposing &&
                              e.keyCode !== 229
                            )
                              save(row.id);
                          }}
                        />
                        <button onClick={() => setEditing(undefined)}>
                          {t("Cancel")}
                        </button>
                        <button
                          className="zaichat-primary-button"
                          disabled={!name.trim()}
                          onClick={() => save(row.id)}
                        >
                          {t("Save title")}
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          className="zaichat-history-item"
                          aria-current={row.id === activeID}
                          title={title}
                          disabled={row.unreadable}
                          onClick={() => choose(row.id)}
                        >
                          <span className="zaichat-history-title">
                            {row.unreadable ? "⚠ " : ""}
                            {title}
                          </span>
                          {row.matchPreview && (
                            <span className="zaichat-history-preview">
                              {row.matchPreview}
                            </span>
                          )}
                          <time
                            dateTime={row.updatedAt}
                            title={valid ? date.toLocaleString() : ""}
                          >
                            {row.id === runningID ? t("Working") + " · " : ""}
                            {pendingIDs?.includes(row.id)
                              ? t("waiting-approval") + " · "
                              : ""}
                            {valid
                              ? date.toLocaleString(undefined, {
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "—"}
                          </time>
                        </button>
                        <button
                          className="zaichat-history-more"
                          aria-expanded={open}
                          aria-label={t("Actions for {title}", { title })}
                          onClick={() => setExpanded(open ? undefined : row.id)}
                        >
                          ⋯
                        </button>
                        <div className="zaichat-history-options" hidden={!open}>
                          <button
                            disabled={row.unreadable}
                            onClick={() =>
                              void action(() =>
                                manager.pinConversation(row.id, !row.pinned),
                              )
                            }
                          >
                            {t(row.pinned ? "Unpin" : "Pin")}
                          </button>
                          <button
                            disabled={row.unreadable}
                            onClick={() => {
                              setName(title);
                              setEditing(row.id);
                            }}
                          >
                            {t("Rename")}
                          </button>
                          <button
                            disabled={row.unreadable}
                            onClick={() => void action(() => exportChat(row))}
                          >
                            {t("Export")}
                          </button>
                          <button
                            className="zaichat-history-delete"
                            disabled={
                              row.id === runningID || pendingIDs?.includes(row.id)
                            }
                            title={t("Delete conversation")}
                            aria-label={t("Delete {title}", { title })}
                            onClick={() => {
                              if (
                                host.current!.ownerDocument!.defaultView!.confirm(
                                  t("Delete conversation “{title}”?", { title }),
                                )
                              )
                                void action(() => manager.deleteConversation(row.id));
                            }}
                          >
                            {t("Delete")}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <button
          className="zaichat-history-export"
          disabled={!entries.some((e) => e.id === activeID && !e.unreadable)}
          onClick={() =>
            void action(() => exportChat(entries.find((e) => e.id === activeID)!))
          }
        >
          {t("Export Markdown")}
        </button>
      </div>
    </div>
  );
}
