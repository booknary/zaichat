import React from "react";
import { createRoot } from "react-dom/client";
import { ChatApp } from "../src/ui/ChatApp";
import { MenuLocaleContext } from "../src/ui/menuLocale";
import { normalizeModelProfile } from "../src/utils/prefs";
import { captureUI } from "./uiCapture";
import type { ChatSnapshot } from "../src/core/chatManager";
import type { StoredMessage } from "../src/core/types";

declare function describe(name: string, suite: () => void): void;
declare function it(
  name: string,
  run: (this: { timeout(ms: number): void }) => Promise<void>,
): void;

describe("Beta 60 reading and navigation", function () {
  it("finds rendered text locally, keeps a reader's place and follows only at the end", async function () {
    this.timeout(90000);
    if (
      !String(
        (Zotero as typeof Zotero & { Profile: { dir: string } }).Profile.dir,
      ).includes(".scaffold")
    )
      throw Error("Isolated profile required");
    const win = Zotero.getMainWindow();
    const oldURI = (globalThis as any).rootURI;
    (globalThis as any).rootURI = "chrome://zaichat/";
    const probe = win.document.createElementNS(
      "http://www.w3.org/1999/xhtml",
      "div",
    ) as HTMLDivElement;
    probe.style.cssText =
      "position:fixed;right:6px;top:12px;width:320px;height:430px;z-index:99999;background:Canvas";
    win.document.documentElement!.append(probe);
    const root = createRoot(probe);
    const wait = () => Zotero.Promise.delay(75);
    const entry = {
      id: "read",
      title: "观测记录与调查方法 · Comparing field observations",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    };
    const profile = normalizeModelProfile({
      id: "offline",
      model: "example-local-model-with-long-identifier",
      baseURL: "http://127.0.0.1:9981/v1",
    })!;
    const messages: StoredMessage[] = Array.from({ length: 10 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      id: "m" + i,
      createdAt: entry.createdAt,
      displayText:
        i % 2
          ? "## 第 " +
            (i + 1) / 2 +
            " 组记录\n使用**固定样点**进行重复观察。各组起止日期不同，比较时应先核对月份。\n\n- 记录对应的观测时段和采样方法。\n- 绝对次数不能代替标准化后的频率。\n\n" +
            (i === 1 ? "Literal [a+b]" : "每周汇总并记录缺测的月份。")
          : "第 " + (i / 2 + 1) + " 组有哪些观测条件需要注意？",
    }));
    let snapshot: ChatSnapshot = {
      running: false,
      streamingText: "",
      queuePaused: false,
      queuedMessages: [],
      operations: [],
      status: "Ready",
      conversations: [entry],
      active: { schemaVersion: 1, ...entry, messages: [] },
    };
    const listeners = new Set<() => void>();
    let calls = 0;
    const update = async (patch: Partial<ChatSnapshot>) => {
      snapshot = { ...snapshot, ...patch };
      for (const cb of listeners) cb();
      await wait();
    };
    const manager = {
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      availableContext: () => [],
      submit: () => calls++,
    };
    const render = async (lang: "zh-CN" | "en-US") => {
      root.render(
        React.createElement(
          MenuLocaleContext.Provider,
          { value: lang },
          React.createElement(ChatApp, {
            manager: manager as any,
            window: win,
            getProfile: () => profile,
            getSettings: () => ({
              systemPrompt: "",
              maxToolCalls: 80,
              maxAttachments: 20,
            }),
            onExport: () => {},
            onLocate: () => {},
            onOpen: () => {},
            onOpenSettings: () => {},
            onToggleDisplay: () => {},
            loadModels: async () => {
              calls++;
              return [];
            },
          }),
        ),
      );
      await wait();
    };
    const el = (selector: string) => {
      const node = probe.querySelector(selector);
      if (!node) throw Error("Missing " + selector);
      return node as HTMLElement;
    };
    const click = async (selector: string) => {
      el(selector).click();
      await wait();
    };
    const input = async (selector: string, value: string) => {
      const node = el(selector);
      const prototype =
        node.localName === "input"
          ? win.HTMLInputElement.prototype
          : win.HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(node, value);
      node.dispatchEvent(new win.Event("input", { bubbles: true }));
      await wait();
    };
    const key = async (
      selector: string,
      value: string,
      init: KeyboardEventInit = {},
    ) => {
      el(selector).dispatchEvent(
        new win.KeyboardEvent("keydown", {
          key: value,
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
      await wait();
    };
    let stage = "empty";
    const sizes = [
      [320, 430],
      [380, 630],
      [480, 560],
      [640, 500],
      [820, 680],
      [1100, 710],
      [1360, 740],
    ];
    const check = async (width: number, height: number, panel: string) => {
      stage = panel + " " + width;
      probe.style.width = width + "px";
      probe.style.height = height + "px";
      win.dispatchEvent(new win.Event("resize"));
      await wait();
      const selectors = [
        ".zaichat-header",
        ".zaichat-messages",
        ".zaichat-task-bar",
        ".zaichat-composer-actions",
        ".zaichat-compose-surface",
        panel.startsWith("find") ? ".zaichat-find" : ".zaichat-start-tasks",
      ];
      for (const sel of selectors) {
        const row = el(sel);
        if (!row.clientWidth || row.scrollWidth > row.clientWidth + 2)
          throw Error(sel + " overflow: " + row.scrollWidth + " / " + row.clientWidth);
        if (sel !== ".zaichat-messages" && row.scrollHeight > row.clientHeight + 2)
          throw Error(
            sel + " clipped vertically: " + row.scrollHeight + " / " + row.clientHeight,
          );
      }
      if (panel === "find") {
        const active = el("[data-find-match]").getBoundingClientRect();
        const view = el(".zaichat-messages").getBoundingClientRect();
        if (active.top > view.bottom - 8 || active.bottom < view.top + 8)
          throw Error(
            "Match outside reading area at " +
              active.top +
              " vs " +
              view.top +
              ".." +
              view.bottom,
          );
      }
      const submit = el(".zaichat-send-button").getBoundingClientRect();
      for (const button of probe.querySelectorAll(".zaichat-start-tasks button")) {
        const frame = button.getBoundingClientRect();
        for (const part of button.children) {
          const label = part.getBoundingClientRect();
          if (
            label.height &&
            (label.top < frame.top - 1 ||
              label.bottom > frame.bottom + 1 ||
              label.right > frame.right + 1)
          )
            throw Error("Task text escapes the button at " + width);
        }
      }
      if (submit.bottom > probe.getBoundingClientRect().bottom + 1)
        throw Error("Send is out of view");
      if ([320, 380, 640, 1100].includes(width))
        await captureUI(probe, "beta60-" + panel + "-" + width);
    };
    try {
      await render("zh-CN");
      for (const [w, h] of sizes) await check(w, h, "empty");
      await click(".zaichat-start-tasks button");
      const text = ".zaichat-composer textarea";
      if (el(".zaichat-start-tasks button").getAttribute("aria-pressed") !== "true")
        throw Error("Task not active");
      await input(text, "未发送的草稿");
      await update({ active: { ...snapshot.active!, messages } });
      const box = el(".zaichat-messages");
      const find = ".zaichat-find input";
      el(text).focus();
      stage = "find across inline formatting";
      await key(text, "f", { ctrlKey: true });
      await input(find, "使用固定样点");
      const count = () => el(".zaichat-find [role=status]").textContent;
      if (count() !== "1 / 5") throw Error("Wrong result count: " + count());
      const top = box.scrollTop;
      await key(find, "Enter", { shiftKey: true });
      if (count() !== "5 / 5" || box.scrollTop <= top)
        throw Error("Previous did not wrap");
      await key(find, "Enter");
      if (count() !== "1 / 5") throw Error("Next did not wrap");
      await input(find, "[A+B]");
      if (count() !== "1 / 1") throw Error("Literal search failed");
      await input(find, "missing-search-text");
      if (!(el(".zaichat-find button") as HTMLButtonElement).disabled)
        throw Error("Empty result is selectable");
      await input(find, "固定样点");
      for (const [w, h] of sizes) await check(w, h, "find");
      stage = "close search and return";
      await key(find, "Escape");
      if (win.document.activeElement !== el(text))
        throw Error("Find did not return focus to draft");
      if (
        probe.querySelector(".zaichat-find,[data-find-match]") ||
        (el(text) as HTMLTextAreaElement).value !== "未发送的草稿"
      )
        throw Error("Find did not reset cleanly");
      await click(".zaichat-latest");
      const gap = () => box.scrollHeight - box.scrollTop - box.clientHeight;
      if (gap() > 3) throw Error("Cannot reach latest");
      stage = "follow live answer";
      const startOffset = box.scrollTop;
      const stream = "逐段核对各个样点的季节和频率。\n".repeat(36);
      await update({
        running: true,
        runningConversationID: entry.id,
        streamingText: stream,
      });
      if (gap() > 3)
        throw Error(
          "New output not followed " +
            startOffset +
            " -> " +
            box.scrollTop +
            ", gap " +
            gap(),
        );
      box.scrollTop = 120;
      await wait();
      const before = box.scrollTop;
      await update({ streamingText: stream + stream });
      if (Math.abs(box.scrollTop - before) > 3)
        throw Error(
          "New output interrupted reading " +
            before +
            " -> " +
            box.scrollTop +
            " gap " +
            gap(),
        );
      await click(".zaichat-latest");
      await update({ streamingText: stream + stream + stream });
      if (gap() > 3) throw Error("Following did not resume");
      stage = "English, compact, large type";
      await render("en-US");
      probe.style.width = "320px";
      probe.style.height = "408px";
      el(".zaichat-shell").style.setProperty("--zaichat-font-body", "16px");
      await input(
        text,
        "A long draft that should not block steering or the send button. ".repeat(10),
      );
      await click(".zaichat-find-toggle");
      await input(find, "fixed");
      await check(320, 408, "find-en");
      await key(find, "Escape");
      await click(".zaichat-context-button");
      await key(".zaichat-context-dialog button", "Escape");
      if (probe.querySelector(".zaichat-context-dialog"))
        throw Error("Context dialog not dismissed");
      if (calls) throw Error("Navigation caused network or send");
    } catch (error) {
      throw {
        message: "Reading workspace at " + stage,
        expected: "No clipping or loss of reading position",
        actual: String(error),
      };
    } finally {
      root.unmount();
      probe.remove();
      (globalThis as any).rootURI = oldURI;
    }
  });
});
