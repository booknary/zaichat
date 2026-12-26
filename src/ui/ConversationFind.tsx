import React, { useLayoutEffect, useRef, useState } from "react";
import { useMenuText } from "./menuLocale";

// Search rendered question/answer text only. Control labels, diagnostic
// events, citation targets and private reasoning are outside this boundary.
function findText(container: HTMLElement, query: string) {
  const hits: Range[] = [];
  if (!query.trim()) return hits;
  const pattern = new RegExp(
    query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "giu",
  );
  const doc = container.ownerDocument!;
  const blocks = container.querySelectorAll<HTMLElement>(
    ".zaichat-user-text, .zaichat-answer-body .zaichat-markdown > :not(.zaichat-table-scroll), .zaichat-answer-body .zaichat-markdown :is(td,th)",
  );
  for (const block of blocks) {
    const walker = doc.createTreeWalker(block, 4);
    const parts: { node: Text; start: number }[] = [];
    let content = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      parts.push({ node: node as Text, start: content.length });
      content += node.nodeValue;
    }
    let index = 0;
    for (const match of content.matchAll(pattern)) {
      const range = doc.createRange();
      const start = match.index!;
      const end = start + match[0].length;
      while (parts[index + 1] && parts[index + 1].start <= start) index++;
      range.setStart(parts[index].node, start - parts[index].start);
      while (parts[index + 1] && parts[index + 1].start < end) index++;
      range.setEnd(parts[index].node, end - parts[index].start);
      hits.push(range);
    }
  }
  return hits;
}

export function ConversationFind({
  messages,
  close,
  revision,
}: {
  messages: React.RefObject<HTMLDivElement | null>;
  close: () => void;
  revision: string;
}) {
  const t = useMenuText();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Range[]>([]);
  const [current, setCurrent] = useState(0);
  useLayoutEffect(() => {
    input.current?.focus();
  }, []);
  useLayoutEffect(() => {
    if (!messages.current) return;
    const results = findText(messages.current, query);
    setHits(results);
    setCurrent((i) => Math.min(i, Math.max(0, results.length - 1)));
  }, [query, revision]);
  useLayoutEffect(() => {
    const box = messages.current;
    const hit = hits[current];
    if (!box || !hit || !box.contains(hit.startContainer)) return;
    const block = hit.startContainer.parentElement?.closest(
      ".zaichat-markdown > *, .zaichat-user-text, td, th",
    );
    if (!block) return;
    // Firefox versions without Custom Highlights still mark the matching line.
    const view = box.ownerDocument?.defaultView as any;
    const registry = view?.CSS?.highlights;
    const highlight = registry && view.Highlight ? new view.Highlight(hit) : null;
    if (highlight) registry.set("zaichat-match", highlight);
    block.setAttribute("data-find-match", "true");
    const scroller = block.closest(".zaichat-table-scroll,.zaichat-code-line");
    const reveal = () => {
      if (!box.contains(hit.startContainer)) return;
      const rect = hit.getBoundingClientRect();
      if (scroller) {
        const bounds = scroller.getBoundingClientRect();
        if (rect.left < bounds.left || rect.right > bounds.right)
          scroller.scrollLeft += rect.left - bounds.left - 8;
      }
      const frame = box.getBoundingClientRect();
      if (rect.top < frame.top + 16 || rect.bottom > frame.bottom - 16)
        box.scrollTop +=
          rect.top - frame.top - Math.max(4, (frame.height - rect.height) / 2);
    };
    reveal();
    const resize = view?.ResizeObserver && new view.ResizeObserver(reveal);
    resize?.observe(box);
    view?.addEventListener("resize", reveal);
    return () => {
      view?.removeEventListener("resize", reveal);
      resize?.disconnect();
      block.removeAttribute("data-find-match");
      if (highlight && registry.get("zaichat-match") === highlight)
        registry.delete("zaichat-match");
    };
  }, [hits, current]);
  const move = (step: number) => {
    if (hits.length) setCurrent((i) => (i + step + hits.length) % hits.length);
  };
  return (
    <div
      className="zaichat-find"
      role="search"
      aria-label={t("Find in this chat")}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          close();
        }
      }}
    >
      <input
        ref={input}
        value={query}
        aria-label={t("Find in messages")}
        placeholder={t("Find in messages")}
        onChange={(e) => {
          setQuery(e.currentTarget.value);
          setCurrent(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            move(e.shiftKey ? -1 : 1);
          }
        }}
      />
      <span role="status">
        {query.trim()
          ? hits.length
            ? current + 1 + " / " + hits.length
            : t("No matches")
          : ""}
      </span>
      <button
        disabled={!hits.length}
        aria-label={t("Previous match")}
        title={t("Previous match")}
        onClick={() => move(-1)}
      >
        ↑
      </button>
      <button
        disabled={!hits.length}
        aria-label={t("Next match")}
        title={t("Next match")}
        onClick={() => move(1)}
      >
        ↓
      </button>
      <button aria-label={t("关闭")} title={t("关闭")} onClick={close}>
        ×
      </button>
    </div>
  );
}
