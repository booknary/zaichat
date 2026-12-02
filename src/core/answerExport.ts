import { StoredMessage, ZoteroObjectRef } from "./types";
import { sanitizeMarkdown } from "../utils/sanitize";

export function itemLink(ref: ZoteroObjectRef): string {
  return `zotero://select/library/items/${encodeURIComponent(ref.itemKey)}`;
}

export function answerMarkdown(message: StoredMessage): string {
  const sources = [
    ...new Map(
      (message.sourceRefs || []).map((source) => [source.sourceID, source]),
    ).values(),
  ];
  return (
    sanitizeMarkdown(message.displayText) +
    (sources.length
      ? "\n\n---\n\nSources / 来源\n\n" +
        sources
          .map((source) => {
            const label = sanitizeMarkdown(source.label)
              .replace(/[\]\\[]/g, "\\$&")
              .replace(/\s+/g, " ");
            return `- [${source.sourceID}] [${label}](${itemLink(source.item)})${source.field ? ` · ${source.field}` : ""}${source.position ? ` · chars ${source.position.start}–${source.position.end}` : ""}${source.snippet ? `\n  ${sanitizeMarkdown(source.snippet).replace(/\n/g, "\n  ")}` : ""}`;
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
export function answerNoteHTML(message: StoredMessage): string {
  const text = answerMarkdown(message);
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
