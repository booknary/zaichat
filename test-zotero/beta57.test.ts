import React from "react";
import { createRoot } from "react-dom/client";
import { ChatApp } from "../src/ui/ChatApp";
import { MenuLocaleContext } from "../src/ui/menuLocale";
import { normalizeModelProfile } from "../src/utils/prefs";
import { captureUI } from "./uiCapture";
import type { ChatSnapshot } from "../src/core/chatManager";
import type { ModelSelection } from "../src/ui/ModelPicker";

describe("Beta 57 responsive workspace", function () {
  it("switches saved profiles, keeps drafts and docks history only when the pane is wide", async function () {
    this.timeout(90000);
    if (!String(Zotero.Profile.dir).includes(".scaffold"))
      throw Error("Requires the isolated profile");
    const win = Zotero.getMainWindow();
    const oldURI = (globalThis as any).rootURI;
    (globalThis as any).rootURI = "chrome://zaichat/";
    const probe = win.document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    probe.style.cssText =
      "position:fixed;right:10px;top:25px;height:710px;width:380px;z-index:99999";
    win.document.documentElement.append(probe);
    const root = createRoot(probe);
    const wait = () => Zotero.Promise.delay(95);
    const el = (selector: string) => {
      const target = probe.querySelector(selector);
      if (!target) throw Error("Missing " + selector);
      return target as HTMLElement;
    };
    const click = async (selector: string) => {
      el(selector).click();
      await wait();
    };
    const entries = [
      "沿海观测的季节性变化",
      "对照不同地区的采样方法",
      "文献综述与数据质量检查",
      "群落监测的长期变化与季节差异",
      "比较两个时期的观察记录",
      "Methods and observations from long-term coastal surveys",
    ].map((title, i) => {
      const date = new Date();
      date.setDate(date.getDate() - [0, 0, 1, 3, 14, 50][i]);
      return {
        id: "m" + i,
        title,
        updatedAt: date.toISOString(),
        createdAt: date.toISOString(),
        pinned: i === 1,
      };
    });
    const profiles = [
      ["deepseek", "DeepSeek 官方", "deepseek-flash"],
      ["bailian", "阿里云百炼", "deepseek-v4.1-flash-1017"],
      ["bailian", "阿里云百炼", "qwen-plus"],
      ["openai", "OpenAI 官方", "gpt-5"],
      [
        "ark",
        "火山方舟",
        "example-model-with-an-extra-long-identifier-to-check-wrapping",
      ],
    ].map(
      ([provider, displayName, model], i) =>
        normalizeModelProfile({
          id: "profile" + i,
          provider,
          displayName,
          model,
          baseURL: i === 0 ? "https://api.deepseek.com" : "https://example.invalid/v1",
          reasoningEnabled: true,
          reasoningEffort: "high",
        })!,
    );
    let profile = profiles[0];
    const messages: any[] = [
      {
        id: "ask",
        createdAt: "now",
        role: "user",
        displayText: "比较这两篇研究的采样方式和证据范围。",
      },
      {
        id: "reply",
        createdAt: "now",
        role: "assistant",
        displayText:
          "## 采样方式对比\n两篇研究采用了不同的观测频率。\n\n- **逐月调查**　第一篇在相同地点进行连续观测 [src-a]。\n- **分季调查**　第二篇对比两个季节的样点 [src-b]。\n\n### 证据范围\n以上比较基于两篇摘要。要核对采样间隔和样本量，可继续查阅方法部分。",
        sourceRefs: [
          "Seasonal patterns across coastal habitats",
          "Field surveys of regional variation",
        ].map((label, i) => ({
          sourceID: i ? "src-b" : "src-a",
          item: {
            libraryID: Zotero.Libraries.userLibraryID,
            itemKey: i ? "SYNTH57B" : "SYNTH57A",
          },
          label,
          field: "abstract",
          snippet: i
            ? "Two seasons were compared."
            : "Monthly observations at fixed sites.",
        })),
      },
    ];
    let snapshot: ChatSnapshot = {
      running: false,
      streamingText: "",
      queuePaused: false,
      queuedMessages: [],
      operations: [],
      status: "Ready",
      conversations: entries,
      active: { schemaVersion: 1, ...entries[0], messages },
    };
    const listeners = new Set<() => void>();
    const notify = () => {
      snapshot = { ...snapshot };
      for (const listener of listeners) listener();
    };
    let calls = 0;
    const manager = {
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      subscribe: (cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      availableContext: () => [],
      searchConversations: (text: string) =>
        entries.filter((e) => e.title.includes(text)),
      selectConversation: (id: string) => {
        snapshot.active = {
          schemaVersion: 1,
          ...entries.find((e) => e.id === id)!,
          messages: id === "m0" ? messages : [],
        };
        notify();
      },
      submit: () => {
        calls++;
      },
    };
    const selected: ModelSelection[] = [];
    const render = (language: "zh-CN" | "en-US") =>
      root.render(
        React.createElement(
          MenuLocaleContext.Provider,
          { value: language },
          React.createElement(ChatApp, {
            manager: manager as any,
            window: win,
            getProfile: () => profile,
            getProfiles: () => profiles,
            getDefaultProfileID: () => profiles[0].id,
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
            onSelectModel: (selection: ModelSelection) => {
              selected.push(selection);
              profile = profiles.find((p) => p.id === selection.profileID)!;
              notify();
            },
          }),
        ),
      );
    function checkRows(selector: string, width: number) {
      for (const row of probe.querySelectorAll(selector)) {
        const box = row.getBoundingClientRect();
        if (row.scrollHeight > row.clientHeight + 2 || box.height < 45)
          throw Error(
            "Bad row height at " +
              width +
              ": " +
              row.className +
              " " +
              row.scrollHeight +
              "/" +
              row.clientHeight,
          );
        const parts = [
          ...row.querySelectorAll(
            ".zaichat-quick-info strong,.zaichat-quick-meta,.zaichat-quick-detail",
          ),
        ];
        for (const [i, part] of parts.entries()) {
          const a = part.getBoundingClientRect();
          for (const next of parts.slice(i + 1)) {
            const b = next.getBoundingClientRect();
            if (
              Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1
            )
              throw Error("Overlapping model description at " + width);
          }
        }
        for (const child of [...row.children, ...parts]) {
          const rect = child.getBoundingClientRect();
          if (
            rect.top < box.top - 1 ||
            rect.bottom > box.bottom + 1 ||
            rect.left < box.left - 1 ||
            rect.right > box.right + 1
          )
            throw Error("Label escaped " + row.className + " at " + width);
        }
      }
    }
    function checkWidth(selector: string, width: number) {
      const nodes = probe.querySelectorAll(selector);
      if (!nodes.length) throw Error("No layout nodes " + selector);
      for (const item of nodes) {
        if (item.scrollWidth > item.clientWidth + 2)
          throw Error(
            "Overflow at " +
              width +
              "px in " +
              item.className +
              " (" +
              item.scrollWidth +
              "/" +
              item.clientWidth +
              ")",
          );
      }
    }
    try {
      render("zh-CN");
      for (let i = 0; i < 100 && !probe.querySelector("textarea"); i++) await wait();
      const draft = el("textarea") as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(
        win.HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(draft, "进一步核对采样时间");
      draft.dispatchEvent(new win.Event("input", { bubbles: true }));
      await wait();
      const scopeToggle = ".zaichat-task-bar .zaichat-select-trigger";
      await click(scopeToggle);
      const menu = el(".zaichat-select-menu").getBoundingClientRect();
      const toggle = el(scopeToggle).getBoundingClientRect();
      if (Math.abs(toggle.top - menu.bottom - 4) > 2)
        throw Error("Scope menu detached from its trigger");
      await click(scopeToggle);
      const history = ".zaichat-header button:first-of-type";
      await click(history);
      for (const width of [320, 380, 480, 820, 1100, 1360]) {
        probe.style.width = width + "px";
        win.dispatchEvent(new win.Event("resize"));
        await wait();
        const docked = el(".zaichat-body").clientWidth >= 760;
        if (docked !== width >= 760)
          throw Error(
            "Unexpected body width " + el(".zaichat-body").clientWidth + " at " + width,
          );
        for (
          let i = 0;
          i < 15 && el(".zaichat-history-host").dataset.docked !== String(docked);
          i++
        )
          await wait();
        if (el(".zaichat-history-host").dataset.docked !== String(docked))
          throw Error(
            "History state mismatch " +
              width +
              " " +
              win.getComputedStyle(el(".zaichat-history-host")).position +
              " " +
              el(".zaichat-history-host").dataset.docked,
          );
        checkRows(".zaichat-history-item", width);
        const main = el(".zaichat-main"),
          panel = el(".zaichat-history-dialog");
        if (main.clientWidth < width - 100 !== docked)
          throw Error("Incorrect history mode at " + width);
        if (
          docked &&
          panel.getBoundingClientRect().right > main.getBoundingClientRect().left + 1
        )
          throw Error("History covered answer");
        checkWidth(
          ".zaichat-history-dialog,.zaichat-history-row,.zaichat-header,.zaichat-messages,.zaichat-composer-actions",
          width,
        );
        await captureUI(probe, "beta57-history-" + width);
      }
      probe.style.width = "820px";
      await wait();
      await click(".zaichat-history-more");
      checkWidth(".zaichat-history-options:not([hidden])", 820);
      await click(".zaichat-history-item");
      if (!probe.querySelector(".zaichat-history-dialog") || draft.value)
        throw Error("Dock closed or draft leaked");
      await captureUI(probe, "beta57-empty");
      probe.style.width = "380px";
      await wait();
      (probe.querySelectorAll(".zaichat-history-item")[1] as HTMLElement).click();
      await wait();
      if (
        probe.querySelector(".zaichat-history-dialog") ||
        draft.value !== "进一步核对采样时间"
      )
        throw Error("Drawer or draft failed");
      probe.style.width = "1100px";
      await wait();
      const body = el('[data-papers="true"] .zaichat-answer-body');
      if (
        body.getBoundingClientRect().right >
        el(".zaichat-sources").getBoundingClientRect().left
      )
        throw Error("Evidence did not split");
      await click(".zaichat-citation-button");
      if (!el(".zaichat-source-evidence").hasAttribute("open"))
        throw Error("Wide citation did not expand");
      await captureUI(probe, "beta57-evidence");
      await click(".zaichat-back-citation");
      el(".zaichat-shell").style.colorScheme = "dark";
      await wait();
      const dark = win.getComputedStyle(el(".zaichat-shell"));
      if (
        dark.color === dark.backgroundColor ||
        dark.backgroundColor === "rgb(255, 255, 255)"
      )
        throw Error("Missing dark surface");
      await captureUI(probe, "beta57-dark");
      el(".zaichat-shell").style.colorScheme = "";
      await click(".zaichat-heading button");
      for (const lang of ["zh-CN", "en-US"] as const) {
        render(lang);
        await wait();
        for (const width of [320, 380, 480, 820]) {
          probe.style.width = width + "px";
          probe.style.height = width === 320 ? "450px" : "710px";
          await wait();
          checkRows(".zaichat-quick-profile", width);
          checkWidth(
            ".zaichat-quick-switch,.zaichat-quick-profile,.zaichat-quick-list,.zaichat-quick-footer",
            width,
          );
          if (
            el(".zaichat-quick-switch").getBoundingClientRect().bottom >
            probe.getBoundingClientRect().bottom + 2
          )
            throw Error("Quick menu clipped");
          const list = el(".zaichat-quick-list");
          for (const button of probe.querySelectorAll(
            ".zaichat-quick-footer button,.zaichat-quick-effort button",
          )) {
            if (
              button.scrollHeight > button.clientHeight + 2 ||
              button.scrollWidth > button.clientWidth + 2
            )
              throw Error("Clipped model option " + width + " " + button.textContent);
          }
          list.scrollTop = 0;
          await wait();
          await captureUI(probe, "beta57-model-" + lang + "-" + width);
          if (width === 320 || width === 380) {
            list.scrollTop = list.scrollHeight;
            await wait();
            const last = Array.from(list.querySelectorAll(".zaichat-quick-profile")).at(
              -1,
            )!;
            if (
              last.getBoundingClientRect().bottom >
              list.getBoundingClientRect().bottom + 1
            )
              throw Error("Last model inaccessible");
            await captureUI(probe, "beta57-long-" + lang + "-" + width);
          }
        }
      }
      probe.style.width = "380px";
      el(".zaichat-shell").style.colorScheme = "dark";
      const search = el(".zaichat-quick-switch input");
      search.focus();
      search.dispatchEvent(
        new win.KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
      );
      await wait();
      if (
        win.document.activeElement !==
        Array.from(probe.querySelectorAll(".zaichat-quick-profile")).at(-1)
      )
        throw Error("Up did not focus the last model");
      await captureUI(probe, "beta57-model-dark");
      const hint = win.getComputedStyle(search, "::placeholder");
      const field = win.getComputedStyle(search);
      const channel = (rgb: string) => Number(rgb.match(/\d+/)?.[0]);
      if (
        channel(hint.color) < 150 ||
        Number(hint.opacity) < 0.55 ||
        channel(field.color) < 150
      )
        throw Error(
          "Dark search contrast " +
            [hint.color, hint.opacity, field.color, field.backgroundColor],
        );

      el(".zaichat-shell").style.colorScheme = "";
      if (
        probe.querySelectorAll(".zaichat-quick-profile").length !== 5 ||
        probe.querySelectorAll(".zaichat-default-tag").length !== 1
      )
        throw Error("Profile list mismatch");
      const filter = el(".zaichat-quick-switch input") as HTMLInputElement;
      Object.getOwnPropertyDescriptor(
        win.HTMLInputElement.prototype,
        "value",
      )!.set!.call(filter, "qwen");
      filter.dispatchEvent(new win.Event("input", { bubbles: true }));
      await wait();
      if (probe.querySelectorAll(".zaichat-quick-profile").length !== 1)
        throw Error("Model search failed");
      await click(".zaichat-quick-profile");
      if (
        !selected[0]?.activateOnly ||
        selected[0]?.profileID !== "profile2" ||
        selected[0].makeDefault ||
        calls ||
        probe.querySelector(".zaichat-quick-switch")
      )
        throw Error("Selection changed default or sent a request");
      if (
        !el(".zaichat-heading button").textContent?.includes("qwen-plus") ||
        draft.value !== "进一步核对采样时间"
      )
        throw Error("Switch lost draft or did not refresh");
      await click(".zaichat-heading button");
      await click(".zaichat-quick-profile");
      await click(".zaichat-heading button");
      await click(".zaichat-quick-effort button:last-child");
      if (selected.at(-1)?.reasoningEffort !== "max" || selected.at(-1)?.activateOnly)
        throw Error("Quick effort failed");
      profiles.splice(2);
      render("zh-CN");
      await wait();
      await click(".zaichat-heading button");
      if (probe.querySelector(".zaichat-quick-switch input"))
        throw Error("Unnecessary filter");
      checkRows(".zaichat-quick-profile", 380);
      await captureUI(probe, "beta57-two");
      profiles[1] = {
        ...profiles[1],
        model: "model" + "abcdefghijk".repeat(6),
        displayName: "Custom profile with a long name for checking wrapping",
      };
      probe.style.width = "320px";
      el(".zaichat-shell").style.setProperty("--zaichat-font-body", "18px");
      notify();
      await wait();
      checkWidth(
        ".zaichat-quick-profile,.zaichat-quick-switch,.zaichat-quick-footer,.zaichat-quick-effort",
        320,
      );
      checkRows(".zaichat-quick-profile", 320);
      await captureUI(probe, "beta57-large");
      el(".zaichat-quick-profile").dispatchEvent(
        new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
      await wait();
      if (
        probe.querySelector(".zaichat-quick-switch") ||
        win.document.activeElement !== el(".zaichat-heading button")
      )
        throw Error("Escape did not return focus");
    } catch (error) {
      throw {
        message: "Responsive layout failure",
        actual:
          String((error as any)?.message || error) +
          " " +
          String((error as any)?.stack || "").slice(0, 280),
        expected: "Working responsive controls",
      };
    } finally {
      root.unmount();
      probe.remove();
      (globalThis as any).rootURI = oldURI;
    }
  });
});
