import { useLayoutEffect, useRef, useState } from "react";

// A missing position opens at the most recent question. "end" also survives
// resizing the sidebar and returning to a conversation with new replies.
export function useChatScroll(
  key: string,
  isBranch: boolean,
  lastID: string | undefined,
  streamingText: string | undefined,
  searching: boolean,
) {
  const messagesRef = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number | "end">());
  const lastTop = useRef(0);
  const streaming = useRef(false);
  const [away, setAway] = useState(false);
  const record = () => {
    const box = messagesRef.current;
    if (!box || !box.clientHeight) return;
    const atEnd = box.scrollHeight - box.clientHeight - box.scrollTop <= 24;
    lastTop.current = box.scrollTop;
    positions.current.set(key, atEnd ? "end" : box.scrollTop);
    setAway(!atEnd);
  };
  const latest = () => {
    const box = messagesRef.current;
    if (!box) return;
    box.scrollTop = box.scrollHeight;
    record();
  };
  useLayoutEffect(() => {
    const box = messagesRef.current;
    if (!box) return;
    let restored = false;
    const restore = () => {
      if (!box.clientHeight) return;
      restored = true;
      const saved = positions.current.get(key);
      if (saved === "end" || (saved === undefined && isBranch)) latest();
      else {
        const questions = box.querySelectorAll<HTMLElement>('[data-role="user"]');
        const question = questions[questions.length - 1];
        box.scrollTop =
          saved ??
          (question
            ? box.scrollTop +
              question.getBoundingClientRect().top -
              box.getBoundingClientRect().top -
              14
            : 0);
        record();
      }
    };
    restore();
    box.addEventListener("scroll", record);
    const view = box.ownerDocument?.defaultView;
    const Observer = view?.ResizeObserver;
    const resize =
      Observer &&
      new Observer(() => {
        if (!restored) {
          restore();
          return;
        }
        if (
          positions.current.get(key) === "end" &&
          !box.querySelector("[data-find-match]")
        )
          latest();
        else record();
      });
    resize?.observe(box);
    const changes = view && new view.MutationObserver(record);
    changes?.observe(box, {
      attributes: true,
      subtree: true,
      attributeFilter: ["hidden", "open", "data-selected", "data-expanded"],
    });
    return () => {
      resize?.disconnect();
      changes?.disconnect();
      box.removeEventListener("scroll", record);
    };
  }, [key]);
  useLayoutEffect(() => {
    const box = messagesRef.current;
    if (!box || !box.clientHeight) return;
    const start = !!streamingText && !streaming.current;
    streaming.current = !!streamingText;
    // A stream delta can be committed before Gecko dispatches the scroll event.
    if (
      !searching &&
      positions.current.get(key) === "end" &&
      (start || box.scrollTop >= lastTop.current - 2)
    ) {
      // A finished answer can append many evidence cards at once. Keep the
      // answer on screen instead of skipping straight to the last card.
      const answer = box.querySelector<HTMLElement>(
        '.zaichat-message:last-child[data-role="assistant"] .zaichat-answer-body',
      );
      if (answer && !streamingText) {
        const bottom = answer.getBoundingClientRect().bottom;
        const view = box.getBoundingClientRect();
        if (bottom > view.bottom)
          box.scrollTop += Math.max(
            0,
            Math.min(
              bottom - view.bottom + 10,
              answer.getBoundingClientRect().top - view.top - 10,
            ),
          );
        record();
      } else latest();
    } else record();
  }, [lastID, streamingText, key]);
  return { messagesRef, away, latest };
}
