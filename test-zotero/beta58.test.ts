import React from "react";
import { createRoot } from "react-dom/client";
import { ChatApp } from "../src/ui/ChatApp";
import { MenuLocaleContext } from "../src/ui/menuLocale";
import { normalizeModelProfile } from "../src/utils/prefs";
import { captureUI } from "./uiCapture";
import type { AvailableContext } from "../src/core/contextManager";
import type { ChatSnapshot } from "../src/core/chatManager";
import type { ChatConversation } from "../src/core/types";

describe("Beta 58 context, branches and approval", function () {
  it("keeps failed drafts, consumes attachments once and separates approvals", async function () {
    this.timeout(90000);
    if (!String(Zotero.Profile.dir).includes(".scaffold"))
      throw Error("Requires the isolated profile");
    const win = Zotero.getMainWindow();
    const oldURI = (globalThis as any).rootURI;
    (globalThis as any).rootURI = "chrome://zaichat/";
    const probe = win.document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    probe.style.cssText =
      "position:fixed;right:10px;top:25px;height:650px;width:380px;z-index:99999";
    win.document.documentElement.append(probe);
    const root = createRoot(probe);
    const wait = () => Zotero.Promise.delay(95);
    const el = (selector: string) => {
      const node = probe.querySelector(selector);
      if (!node) throw Error("Missing " + selector);
      return node as HTMLElement;
    };
    const click = async (selector: string) => {
      el(selector).click();
      await wait();
    };
    const input = async (selector: string, text: string) => {
      const node = el(selector);
      Object.getOwnPropertyDescriptor(
        win.HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(node, text);
      node.dispatchEvent(new win.Event("input", { bubbles: true }));
      await wait();
    };
    const long = "SeasonalPatternsAndObservationMethods".repeat(2);
    const profile = normalizeModelProfile({
      id: "p58",
      displayName: "离线演示 · Synthetic",
      provider: "openai",
      model: "example-" + long,
      baseURL: "https://example.invalid/v1",
    })!;
    const now = new Date().toISOString();
    const scope = "季节性观测研究与方法对比 · " + long;
    const original: ChatConversation = {
      id: "original",
      title: "不同季节中样地的观测方法与结果 " + long,
      createdAt: now,
      updatedAt: now,
      schemaVersion: 1,
      messages: [
        {
          id: "ask",
          role: "user",
          createdAt: now,
          displayText: "比较观测方法。",
          contextRefs: {
            items: [],
            attachments: [],
            notes: [],
            annotations: [],
            collections: [],
            searchScope: {
              kind: "collection",
              collection: { libraryID: 1, key: "SCOPE", name: scope },
            },
          },
        },
        {
          id: "reply",
          role: "assistant",
          createdAt: now,
          displayText: "两项研究的观测时间与频率不同。",
        },
      ],
    };
    let snapshot: ChatSnapshot = {
      running: false,
      streamingText: "",
      queuePaused: false,
      queuedMessages: [],
      operations: [],
      status: "Ready",
      conversations: [original],
      active: original,
    };
    const listeners = new Set<() => void>();
    const show = (patch: Partial<ChatSnapshot>) => {
      snapshot = { ...snapshot, ...patch };
      for (const cb of listeners) cb();
    };
    let selection = "A";
    const calls: AvailableContext[][] = [];
    let decision = "";
    const manager = {
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      availableContext: (): AvailableContext[] => [
        {
          id: "item",
          label: "长期季节性观测的采样方法 · " + long,
          kind: "item",
          ref: { libraryID: 1, itemKey: "SYNTH058" },
        },
        {
          id: "selection-" + selection,
          label: "Selected text (9 chars)",
          kind: "selection",
          ephemeralText: "Excerpt " + selection,
        },
      ],
      submit: async (
        _text: string,
        selected: AvailableContext[],
        ...args: unknown[]
      ) => {
        calls.push(selected);
        if (calls.length === 1) throw Error("请检查附加的上下文是否在检索范围内。");
        (args.at(-1) as () => void)();
      },
      editAndRerun: async (id: string, text: string, ...args: unknown[]) => {
        const branch: ChatConversation = {
          ...original,
          id: "branch",
          title: text,
          branchOf: { conversationID: original.id, messageID: id },
          messages: [{ ...original.messages[0], displayText: text }],
        };
        (args.at(-1) as () => void)();
        show({ active: branch, conversations: [branch, original] });
      },
      selectConversation: (id: string) => {
        if (id === original.id) show({ active: original, pendingBatch: undefined });
      },
      approve: async (ids: string[], batch: string) => {
        decision = batch + "/" + ids.join(",");
        show({ pendingBatch: undefined });
      },
    };
    const render = (language: "zh-CN" | "en-US") =>
      root.render(
        React.createElement(
          MenuLocaleContext.Provider,
          { value: language },
          React.createElement(ChatApp, {
            manager: manager as any,
            window: win,
            getProfile: () => profile,
            getProfiles: () => [profile],
            getDefaultProfileID: () => profile.id,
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
              throw Error("Unexpected provider request");
            },
            onSelectModel: () => {},
          }),
        ),
      );
    let stage = "mount";
    const layout = async (area: string, rows: string) => {
      for (const [width, height] of [
        [320, 510],
        [380, 710],
        [640, 560],
        [820, 700],
        [1100, 720],
        [1360, 760],
      ]) {
        const language =
          width === 320 || width === 640 || width === 1100 ? "en-US" : "zh-CN";
        stage = area + "-" + language + "-" + width;
        probe.style.width = width + "px";
        probe.style.height = height + "px";
        render(language);
        win.dispatchEvent(new win.Event("resize"));
        await wait();
        el(area);
        const bounds = probe.getBoundingClientRect();
        for (const row of probe.querySelectorAll(
          ".zaichat-branch button, .zaichat-context-summary",
        )) {
          const caption = row.querySelector("span")!.getBoundingClientRect();
          if (caption.left < row.getBoundingClientRect().left - 1 || caption.width < 90)
            throw Error("Leading label clipped in " + row.className);
        }
        for (const input of probe.querySelectorAll(".zaichat-context-option input")) {
          if (input.getBoundingClientRect().width < 12)
            throw Error("Context checkbox collapsed");
        }
        const editPanel = probe.querySelector(".zaichat-edit-dialog");
        if (
          editPanel &&
          el(".zaichat-edit-dialog .zaichat-primary-button").getBoundingClientRect()
            .bottom >
            editPanel.getBoundingClientRect().bottom + 1
        )
          throw Error("Confirm button hidden in edit dialog");
        for (const node of probe.querySelectorAll(
          area + "," + rows + ",.zaichat-header,.zaichat-composer-actions",
        )) {
          const box = node.getBoundingClientRect();
          if (
            !box.width ||
            !box.height ||
            box.left < bounds.left - 1 ||
            box.right > bounds.right + 1 ||
            node.scrollWidth > node.clientWidth + 2
          )
            throw Error(
              "Overflow in " +
                node.className +
                " " +
                node.scrollWidth +
                "/" +
                node.clientWidth,
            );
          if (!node.matches(rows)) continue;
          const rects = [...node.children].map((child) =>
            child.getBoundingClientRect(),
          );
          for (const [index, a] of rects.entries()) {
            for (const b of rects.slice(index + 1)) {
              if (
                Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
                Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1
              )
                throw Error("Overlap in " + node.className);
            }
          }
        }
        for (const selector of [".zaichat-composer", ".zaichat-dialog"]) {
          const box = probe.querySelector(selector)?.getBoundingClientRect();
          if (box && (box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1))
            throw Error("Vertical escape in " + selector);
        }
        if (
          width === 380 ||
          width === 820 ||
          (width === 320 && area === ".zaichat-edit-dialog")
        )
          await captureUI(probe, "beta58-" + stage.slice(9));
      }
    };
    try {
      render("zh-CN");
      for (let i = 0; i < 100 && !probe.querySelector("textarea"); i++) await wait();
      const draft = ".zaichat-composer textarea";
      const send = ".zaichat-send-button";
      const panel = ".zaichat-context-dialog";
      const excerpt = ".zaichat-context-option:last-child input";
      const done = panel + " .zaichat-primary-button";
      const attached = ".zaichat-context-summary";
      const edit = ".zaichat-message-actions button";
      stage = "refresh";
      await input(draft, "核对观测时间。");
      await click(".zaichat-context-button");
      await click(".zaichat-context-option input");
      await click(excerpt);
      selection = "B";
      await click(panel + " .zaichat-dialog-actions button");
      if (
        (el(excerpt) as HTMLInputElement).checked ||
        !el(panel + " [role=status]").textContent
      )
        throw Error("Obsolete selection remained checked");
      await layout(
        panel,
        ".zaichat-context-option,.zaichat-dialog-actions,.zaichat-dialog-header",
      );
      await click(excerpt);
      await click(done);
      selection = "C";
      stage = "preflight";
      await click(send);
      if (calls.length || !el(".zaichat-send-error").textContent)
        throw Error("A changed excerpt was sent");
      await click(attached);
      await click(excerpt);
      await click(done);
      await click(send);
      if (
        !el(attached).title.includes(long) ||
        !(el(draft) as HTMLTextAreaElement).value ||
        !el(".zaichat-send-error").textContent?.includes("检索范围")
      )
        throw Error("Preflight error lost the draft");
      await layout(".zaichat-composer", ".zaichat-attached,.zaichat-send-error");
      stage = "consume";
      await click(send);
      if (
        probe.querySelector(attached) ||
        (el(draft) as HTMLTextAreaElement).value ||
        calls[1]?.[1]?.ephemeralText !== "Excerpt C"
      )
        throw Error("Wrong context on accepted message");
      await input(draft, "继续。");
      await click(send);
      if (calls[2]?.length !== 0) throw Error("One-time context leaked");
      await input(draft, "原会话草稿");
      await click(edit);
      const info = el(".zaichat-branch-info").textContent;
      if (!info?.includes(scope) || !info.includes(profile.model))
        throw Error("Missing original scope or current model");
      await layout(
        ".zaichat-edit-dialog",
        ".zaichat-branch-info,.zaichat-dialog-actions,.zaichat-dialog-header",
      );
      await input(".zaichat-edit-dialog textarea", "比较不同季节的观测频率。");
      await click(".zaichat-edit-dialog .zaichat-primary-button");
      if (
        (el(draft) as HTMLTextAreaElement).value ||
        snapshot.active?.branchOf?.messageID !== "ask"
      )
        throw Error("Branch inherited the draft or wrong source");
      await layout(".zaichat-branch", ".zaichat-branch");
      await click(".zaichat-branch button");
      if (
        (el(draft) as HTMLTextAreaElement).value !== "原会话草稿" ||
        snapshot.active?.id !== original.id
      )
        throw Error("Original draft lost on return");
      stage = "approval";
      show({
        pendingBatch: {
          id: "batch58",
          status: "pending",
          conversationID: original.id,
          createdAt: now,
          proposals: ["创建笔记并保存方法对照", "保存采样频率摘要"].map((label, i) => ({
            id: "p" + i,
            kind: "create-note" as const,
            html: "<p>Synthetic</p>",
            target: { libraryID: 1, itemKey: "SYNTH058" },
            label: label + " · " + long,
          })),
        },
      });
      await wait();
      if (
        !(el(send) as HTMLButtonElement).disabled ||
        !(el(edit) as HTMLButtonElement).disabled
      )
        throw Error("Unresolved approval allows submission");
      await click(".zaichat-review-link");
      if (win.document.activeElement !== el(".zaichat-approval"))
        throw Error("Approval link failed to focus card");
      await click(".zaichat-approval input");
      await layout(
        ".zaichat-approval",
        ".zaichat-approval label,.zaichat-dialog-actions",
      );
      await click(".zaichat-approval .zaichat-primary-button");
      if (decision !== "batch58/p1" || (el(send) as HTMLButtonElement).disabled)
        throw Error("Approval selection or owner mismatch");
    } catch (error) {
      throw {
        message: "Beta 58 UI failed at " + stage,
        actual: String(error),
        expected: "Responsive, isolated interactions",
      };
    } finally {
      root.unmount();
      probe.remove();
      (globalThis as any).rootURI = oldURI;
    }
  });
});
