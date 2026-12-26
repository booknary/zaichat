import { citationIndex, mapCitations } from "./citations";
import { StoredMessage, ZoteroObjectRef } from "./types";
import { sanitizeMarkdown } from "../utils/sanitize";

export function itemLink(ref: ZoteroObjectRef): string {
  return `zotero://select/library/items/${encodeURIComponent(ref.itemKey)}`;
}

export function candidateCoverageText(
  counts: NonNullable<StoredMessage["candidateCoverage"]>,
): string {
  return (
    "检索记录 · 当前计划已展示 " +
    counts.previewed +
    "/" +
    counts.total +
    " 篇，尚未在该计划展示 " +
    (counts.total - counts.previewed) +
    " 篇" +
    (counts.unavailable ? "，其中 " + counts.unavailable + " 篇刷新时已不可用" : "") +
    "。本轮跨计划去重后共展示 " +
    counts.turnUnique +
    " 篇。"
  );
}

export function answerView(message: StoredMessage): StoredMessage {
  if (message.role !== "assistant" || message.candidateCoverage) return message;
  const match =
    /\n\n检索记录 · 当前计划已展示 (\d+)\/(\d+) 篇，尚未在该计划展示 (\d+) 篇。本轮跨计划去重后共展示 (\d+) 篇。$/u.exec(
      message.displayText,
    );
  if (!match || +match[1] + +match[3] !== +match[2]) return message;
  return {
    ...message,
    displayText: message.displayText.slice(0, match.index),
    candidateCoverage: {
      previewed: +match[1],
      total: +match[2],
      turnUnique: +match[4],
    },
  };
}

export function answerMarkdown(
  original: StoredMessage,
  includeCoverage = false,
): string {
  const message = answerView(original);
  const { groups, byID } = citationIndex(message.displayText, message.sourceRefs || []);
  const numbered = mapCitations(message.displayText, (id, original) => {
    const entry = byID.get(id);
    return entry ? "[" + entry.number + "]" : original;
  });
  return (
    sanitizeMarkdown(numbered) +
    (includeCoverage && message.candidateCoverage
      ? "\n\n" + candidateCoverageText(message.candidateCoverage)
      : "") +
    (groups.length
      ? "\n\n---\n\nSources / 来源\n\n" +
        groups
          .map((sources, index) => {
            const source = sources[0];
            const label = sanitizeMarkdown(source.label)
              .replace(/[\]\\[]/g, "\\$&")
              .replace(/\s+/g, " ");
            const details = sources
              .map((entry) => {
                const legacy = entry.sourceID.startsWith("src-")
                  ? ""
                  : "[" + entry.sourceID + "] ";
                const field = entry.field || "";
                const position = entry.position
                  ? " · chars " + entry.position.start + "–" + entry.position.end
                  : "";
                const note = entry.snippet
                  ? "\n  " + sanitizeMarkdown(entry.snippet).replace(/\n/g, "\n  ")
                  : "";
                return legacy + field + position + note;
              })
              .filter(Boolean);
            return (
              "- [" +
              (index + 1) +
              "] [" +
              label +
              "](" +
              itemLink(source.item) +
              ")" +
              (details.length ? "\n  " + details.join("\n  ") : "")
            );
          })
          .join("\n\n")
      : "")
  );
}

const escapeHTML = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Preserve the exact Markdown preview as text; never insert model HTML into a note.
export function answerNoteHTML(
  message: StoredMessage,
  includeCoverage = false,
): string {
  const text = answerMarkdown(message, includeCoverage);
  const links = [
    ...new Map(
      (message.sourceRefs || []).map((source) => [itemLink(source.item), source.label]),
    ).entries(),
  ];
  return `<h2>ZaiChat</h2>${text
    .split(/\n\n/)
    .map((paragraph) => `<p>${escapeHTML(paragraph).replace(/\n/g, "<br />")}</p>`)
    .join(
      "",
    )}${links.map(([url, title]) => `<p><a href="${escapeHTML(url)}">${escapeHTML(title)}</a></p>`).join("")}`;
}
