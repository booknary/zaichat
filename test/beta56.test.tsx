import React from "react";
import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MessageText } from "../src/ui/MessageText";
import { PaperCards } from "../src/ui/PaperCards";
import { citationIndex } from "../src/core/citations";
import { answerMarkdown, answerNoteHTML } from "../src/core/answerExport";
import { evidenceGroups } from "../src/ui/sourceGroups";
import type { SourceReference, StoredMessage } from "../src/core/types";

const first: SourceReference = {
  sourceID: "src-a",
  label: "Paper A",
  item: { libraryID: 1, itemKey: "A" },
  field: "abstract",
  snippet: "A short abstract",
};
const detail: SourceReference = {
  ...first,
  sourceID: "src-b",
  field: "fulltext",
  snippet: "Exact evidence",
  position: { start: 1, end: 15 },
};
const second: SourceReference = {
  sourceID: "src-c",
  label: "Paper C",
  item: { libraryID: 1, itemKey: "C" },
  field: "fulltext",
};
const message: StoredMessage = {
  id: "reply",
  createdAt: "now",
  role: "assistant",
  displayText: "[src-c] [sourceID: src-b] [src-a] and src-c",
  sourceRefs: [first, detail, second],
};
it("assigns one number per paper in first citation order across rendering and export", () => {
  const index = citationIndex(message.displayText, message.sourceRefs!);
  expect(index.groups).toEqual([[second], [first, detail]]);
  expect(index.byID.get("src-b")).toEqual({ number: 2, source: detail });
  const html = renderToStaticMarkup(
    <MessageText text={message.displayText} sources={message.sourceRefs} />,
  );
  expect([...html.matchAll(/>\[(\d+)\]<\/button>/g)].map((m) => m[1])).toEqual([
    "1",
    "2",
    "2",
    "1",
  ]);
  const copy = answerMarkdown(message);
  expect(copy).toContain("[1] [2] [2] and [1]");
  expect(copy).not.toContain("src-");
  expect(copy.match(/zotero:\/\/select/g)).toHaveLength(2);
  expect(copy).toContain("Exact evidence");
  expect(copy).toContain("A short abstract");
  expect(answerNoteHTML(message)).toContain("[1] [2] [2] and [1]");
  expect(message.displayText).toContain("src-b");
});
it("keeps code examples distinct from actual citations and isolates libraries", () => {
  const other = {
    ...first,
    sourceID: "src-other",
    item: { ...first.item, libraryID: 2 },
  };
  const text = "`src-other`\n~~~\n[src-other]\n~~~\n[src-a] [src-other]";
  const copy = answerMarkdown({
    ...message,
    displayText: text,
    sourceRefs: [other, first],
  });
  expect(copy).toContain("`src-other`\n~~~\n[src-other]\n~~~\n[1] [2]");
  expect(citationIndex(text, [other, first]).groups).toHaveLength(2);
});
it("preserves cache locations, deduplicates aliases and avoids overstating full text coverage", () => {
  const alias = { ...detail, sourceID: "src-alias" };
  const later = { ...detail, sourceID: "src-later", position: { start: 51, end: 65 } };
  expect(evidenceGroups([detail, alias, later]).map((e) => e.ids)).toEqual([
    ["src-b", "src-alias"],
    ["src-later"],
  ]);
  const html = renderToStaticMarkup(
    <PaperCards
      message={message}
      disabled={true}
      onFollow={vi.fn()}
      onReturn={vi.fn()}
      onOpen={vi.fn()}
      onLocate={vi.fn()}
    />,
  );
  expect(html.match(/class="zaichat-source-entry"/g)).toHaveLength(2);
  expect(html).toContain("仅元数据");
  expect(html.match(/正文片段/g)).toHaveLength(1);
  expect(html).toContain('id="evidence-reply-src-c"');
  expect(html).toContain("缓存字符 1–15");
  expect(html.match(/type="checkbox" disabled/g)).toHaveLength(2);
});

it("escapes literal brackets and backslashes in exported titles", () => {
  const text = answerMarkdown({
    ...message,
    sourceRefs: [
      { ...second, label: "A [study] " + String.fromCharCode(92) + " data" },
    ],
  });
  expect(text).toContain(String.raw`A \[study\] \\ data`);
});
