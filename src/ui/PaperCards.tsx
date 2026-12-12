import React, { useMemo, useState } from "react";
import type { SourceReference, StoredMessage } from "../core/types";
import { citationIndex, paperKey } from "../core/citations";
import { evidenceGroups } from "./sourceGroups";
import { evidenceCoverage } from "./evidenceCoverage";
import { useMenuText } from "./menuLocale";

// These fields are display-only, never added to model context or retrieval.
function bibliographicLine(libraryID: number, itemKey: string) {
  if (typeof Zotero === "undefined" || !Zotero.Items?.getByLibraryAndKey) return "";
  try {
    const item = Zotero.Items.getByLibraryAndKey(libraryID, itemKey);
    if (!item || item.deleted) return "";
    const authors = item
      .getCreators()
      .filter((c) => c.creatorTypeID === Zotero.CreatorTypes.getID("author"));
    const names = authors
      .slice(0, 2)
      .map((c) => c.lastName || c.firstName)
      .filter(Boolean);
    const byline =
      authors.length > 2 && names.length ? names[0] + " et al." : names.join(" & ");
    const year = String(item.getField("date") || "").match(/\b[12]\d{3}\b/)?.[0];
    return [byline, year, item.getField("publicationTitle")]
      .filter(Boolean)
      .join(" · ");
  } catch (error) {
    Zotero.logError(error as Error);
    return "";
  }
}

type Navigation = {
  onLocate: (source: SourceReference) => void;
  onOpen: (source: SourceReference) => void;
};

export function SourceCard({
  source,
  sources = [source],
  number = 1,
  anchorPrefix = "",
  onLocate,
  onOpen,
  selected,
  onCheck,
  disabled,
  onReturn,
  activeSource,
}: Navigation & {
  source: SourceReference;
  sources?: SourceReference[];
  number?: number;
  anchorPrefix?: string;
  selected?: boolean;
  onCheck?: (checked: boolean) => void;
  disabled?: boolean;
  onReturn?: () => void;
  activeSource?: string;
}) {
  const t = useMenuText();
  const { libraryID, itemKey } = source.item;
  const meta = useMemo(
    () => bibliographicLine(libraryID, itemKey),
    [libraryID, itemKey],
  );
  const evidence = evidenceGroups(sources);
  const attachments = new Map<string, typeof evidence>();
  for (const entry of evidence) {
    const ref = entry.source.attachment;
    const key = ref ? ref.libraryID + ":" + ref.itemKey : "metadata";
    if (!attachments.has(key)) attachments.set(key, []);
    attachments.get(key)!.push(entry);
  }
  const full = evidence.find((e) => e.source.field === "fulltext");
  const abstract = evidence.some((e) => e.source.field === "abstract");
  const openSource = full?.source.attachment
    ? full.source
    : sources.find((s) => s.attachment) || source;
  const title = source.item.title || source.label;
  const anchors = (ids: string[]) =>
    ids.map((id) => (
      <span
        className="zaichat-evidence-anchor"
        key={id}
        id={anchorPrefix + id}
        tabIndex={-1}
      />
    ));
  return (
    <article className="zaichat-source-entry" data-selected={!!selected}>
      {anchors(sources.filter((s) => !s.snippet?.trim()).map((s) => s.sourceID))}
      <div className="zaichat-paper-title">
        <span className="zaichat-paper-number">[{number}]</span>
        <strong>{title}</strong>
        {onCheck && (
          <input
            type="checkbox"
            checked={selected}
            disabled={disabled}
            aria-label={t("Select paper {number}", { number }) + " · " + title}
            onChange={(e) => onCheck(e.currentTarget.checked)}
          />
        )}
      </div>
      {meta && <div className="zaichat-paper-meta">{meta}</div>}
      <div className="zaichat-source-actions">
        <span
          className="zaichat-evidence-level"
          data-level={full ? "fulltext" : abstract ? "abstract" : "other"}
        >
          {t(
            full
              ? "Full-text excerpts"
              : abstract
                ? "Abstract evidence"
                : evidence.length
                  ? "Evidence"
                  : "Metadata only",
          )}
        </span>
        <button onClick={() => onLocate(source)}>{t("定位")}</button>
        <button onClick={() => onOpen(openSource)}>{t("打开")}</button>
      </div>
      {(evidence.length > 0 || evidenceCoverage(source, t)) && (
        <details className="zaichat-source-evidence">
          <summary>
            {t("Evidence and reading coverage")} ·{" "}
            {t("{count} passages", { count: evidence.length })}
          </summary>
          {!evidence.length && <p>{evidenceCoverage(source, t)}</p>}
          {[...attachments.values()].map((group) => {
            const first = group[0].source;
            return (
              <section key={group[0].ids[0]} className="zaichat-attachment-evidence">
                <div className="zaichat-source-actions">
                  <strong>
                    {first.attachment?.title ||
                      first.attachment?.itemKey ||
                      t("条目元数据")}
                  </strong>
                  {attachments.size > 1 && first.attachment && (
                    <button onClick={() => onOpen(first)}>{t("打开此附件")}</button>
                  )}
                </div>
                {group.map((entry) => (
                  <div
                    key={entry.ids[0]}
                    className="zaichat-evidence-passage"
                    data-current={entry.ids.includes(activeSource || "")}
                  >
                    {anchors(entry.ids)}
                    <small>
                      [{number}] ·{" "}
                      {t(
                        entry.source.field === "abstract"
                          ? "摘要字段"
                          : entry.source.field === "fulltext"
                            ? "附件原文"
                            : "证据",
                      )}
                      {entry.source.provenance?.section === "references" &&
                        " · " + t("Reference list")}
                      {entry.source.position &&
                        " · " +
                          t("Cache characters {start}–{end}", entry.source.position)}
                    </small>
                    <p tabIndex={0}>{entry.source.snippet}</p>
                  </div>
                ))}
                {[
                  ...new Set(
                    group
                      .map((entry) => evidenceCoverage(entry.source, t))
                      .filter(Boolean),
                  ),
                ].map((value) => (
                  <p key={value} className="zaichat-paper-meta">
                    {value}
                  </p>
                ))}
              </section>
            );
          })}
        </details>
      )}
      {onReturn && (
        <button className="zaichat-back-citation" onClick={onReturn}>
          ↑ {t("Back to citation")}
        </button>
      )}
    </article>
  );
}

export function PaperCards({
  message,
  onLocate,
  onOpen,
  disabled,
  onFollow,
  onReturn,
  activeSource,
}: Navigation & {
  message: StoredMessage;
  disabled: boolean;
  onFollow: (ids: string[], compare: boolean) => boolean;
  activeSource?: string;
  onReturn: () => void;
}) {
  const t = useMenuText();
  const { groups } = useMemo(
    () => citationIndex(message.displayText, message.sourceRefs || []),
    [message.displayText, message.sourceRefs],
  );
  const [checked, setChecked] = useState<string[]>([]);
  const selected = groups.filter((group) => checked.includes(paperKey(group[0])));
  const count = selected.length;
  const follow = (compare: boolean) => {
    if (
      onFollow(
        selected.map((group) => group[0].sourceID),
        compare,
      )
    )
      setChecked([]);
  };
  const cards = groups.map((group, i) => {
    const key = paperKey(group[0]);
    return (
      <SourceCard
        key={key}
        source={group[0]}
        sources={group}
        number={i + 1}
        anchorPrefix={"evidence-" + message.id + "-"}
        onLocate={onLocate}
        onOpen={onOpen}
        disabled={disabled}
        selected={checked.includes(key)}
        activeSource={activeSource}
        onReturn={group.some((s) => s.sourceID === activeSource) ? onReturn : undefined}
        onCheck={(value) =>
          setChecked((prev) =>
            value ? [...prev, key] : prev.filter((id) => id !== key),
          )
        }
      />
    );
  });
  return (
    <div className="zaichat-sources">
      <div className="zaichat-paper-tools">
        <strong>{t("{count} papers", { count: groups.length })}</strong>
        <span>
          ·{" "}
          {t("{count} evidence passages", {
            count: groups.reduce((n, g) => n + evidenceGroups(g).length, 0),
          })}
        </span>
        <button
          disabled={disabled}
          onClick={() => setChecked(count ? [] : groups.map((g) => paperKey(g[0])))}
        >
          {t(count ? "Clear" : "Select all")}
        </button>
      </div>
      {count > 0 && (
        <div className="zaichat-follow-panel" data-sticky={cards.length > 3}>
          <span>{t("Set scope to {count} papers", { count })}</span>
          <button
            disabled={disabled}
            className="zaichat-primary-button"
            onClick={() => follow(false)}
          >
            {t("Ask about selection")}
          </button>
          {count >= 2 && (
            <button disabled={disabled} onClick={() => follow(true)}>
              {t("Compare")}
            </button>
          )}
        </div>
      )}
      {cards.slice(0, 3)}
      {cards.length > 3 && (
        <details className="zaichat-more-papers">
          <summary>{t("{count} more papers", { count: cards.length - 3 })}</summary>
          {cards.slice(3)}
        </details>
      )}
    </div>
  );
}
