import React from "react";
import { createRoot } from "react-dom/client";
import { ChatApp } from "../src/ui/ChatApp";
import { MenuLocaleContext } from "../src/ui/menuLocale";
import { ChatManager } from "../src/core/chatManager";
import { applySearchScope } from "../src/host/searchScope";
import type { ChatConversation, SourceReference } from "../src/core/types";
import { captureUI } from "./uiCapture";

describe("Beta 56 paper workbench", function () {
  it("opens exact passages, returns to the citation and scopes a draft to the chosen library items", async function () {
    this.timeout(90000);
    if (!String(Zotero.Profile.dir).includes(".scaffold"))
      throw Error("Requires isolated profile");
    const original = (globalThis as any).rootURI;
    (globalThis as any).rootURI = "chrome://zaichat/";
    const papers: Zotero.Item[] = [];
    const win = Zotero.getMainWindow();
    const probe = win.document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    probe.style.cssText =
      "position:fixed;right:10px;top:20px;width:380px;height:740px;z-index:99999";
    win.document.documentElement.append(probe);
    const root = createRoot(probe);
    const wait = () => Zotero.Promise.delay(90);
    const get = (name: string) => {
      const el = probe.querySelector(name);
      if (!el) throw Error("Missing " + name);
      return el as HTMLElement;
    };
    try {
      for (const title of [
        "Seasonal shifts in coastal habitats across three regions",
        "Local variation in seasonal observations",
        "A review of observation methods",
        "Regional datasets and coverage",
      ]) {
        const paper = new Zotero.Item("journalArticle");
        papers.push(paper);
        paper.setField("title", title);
        paper.setField("date", "2024");
        paper.setField("publicationTitle", "Journal of Field Studies");
        paper.setCreators([
          { lastName: "Example", firstName: "Alex", creatorType: "author" },
        ]);
        await paper.saveTx();
      }
      function ref(
        i: number,
        id: string,
        field: SourceReference["field"],
        snippet?: string,
      ): SourceReference {
        const paper = papers[i],
          title = String(paper.getField("title"));
        return {
          sourceID: "src-" + id,
          item: { libraryID: paper.libraryID, itemKey: paper.key, title },
          label: title,
          field,
          snippet,
        };
      }
      const sources: SourceReference[] = [
        ref(1, "two", "abstract", "Sites were observed during two seasons."),
        ref(0, "one", "abstract", "Repeated observations at coastal sites."),
        {
          ...ref(
            0,
            "detail",
            "fulltext",
            "The same sites were surveyed once per month.",
          ),
          attachment: {
            libraryID: papers[0].libraryID,
            itemKey: "SYNTH056",
            title: "Main text",
          },
          position: { start: 452, end: 497 },
          coverage: { scannedChars: 1200, cacheChars: 1800, truncated: true },
        },
        ref(2, "three", "title"),
        ref(3, "four", "abstract", "Regional coverage varies."),
      ];
      let chat: ChatConversation = {
        id: "test",
        schemaVersion: 1,
        createdAt: "now",
        updatedAt: "now",
        title: "不同地区的季节变化",
        messages: [
          {
            id: "msg",
            createdAt: "now",
            role: "assistant",
            sourceRefs: sources,
            displayText:
              "两篇研究关注季节变化 [src-one] [src-two]。第一篇采用逐月观测 [src-detail]。另有方法综述 [src-three] 和区域数据 [src-four]。",
          },
        ],
      };
      const repo = {
        initialize: async () => {},
        list: () => [{ id: chat.id, title: chat.title }],
        get: () => JSON.parse(JSON.stringify(chat)),
        update: (c: ChatConversation) => {
          chat = c;
        },
      };
      const manager = new ChatManager(
        repo as any,
        { getAvailable: () => [] } as any,
        {} as any,
        {} as any,
        {} as any,
      );
      await manager.initialize();
      let sends = 0;
      manager.submit = async () => {
        sends++;
      };
      const render = (language: "zh-CN" | "en-US") =>
        root.render(
          React.createElement(
            MenuLocaleContext.Provider,
            { value: language },
            React.createElement(ChatApp, {
              manager,
              window: win,
              getProfile: () =>
                ({ model: "synthetic", protocol: "native-tools" }) as any,
              getSettings: () => ({
                systemPrompt: "",
                maxToolCalls: 80,
                maxAttachments: 20,
              }),
              onLocate: () => {},
              onOpen: () => {},
              onExport: () => {},
              onOpenSettings: () => {},
              onToggleDisplay: () => {},
            }),
          ),
        );
      render("zh-CN");
      for (let i = 0; i < 80 && !probe.querySelector("textarea"); i++) await wait();
      const buttons = [
        ...probe.querySelectorAll(".zaichat-citation-button"),
      ] as HTMLElement[];
      if (
        buttons.map((b) => b.textContent).join("") !== "[1][2][1][3][4]" ||
        probe.querySelectorAll(".zaichat-source-entry").length !== 4
      )
        throw Error("Incorrect paper numbering");
      if (
        !get(".zaichat-paper-meta").textContent?.includes("Example") ||
        !get(".zaichat-paper-meta").textContent?.includes("2024")
      )
        throw Error("Bibliographic fields missing");
      const checks = [
        ...probe.querySelectorAll(".zaichat-paper-title input"),
      ] as HTMLInputElement[];
      checks[0].click();
      await wait();
      checks[1].click();
      await wait();
      if (chat.searchScope || sends) throw Error("Selecting sent or changed scope");
      for (const language of ["en-US", "zh-CN"] as const) {
        render(language);
        await wait();
        for (const width of [320, 380, 480, 820]) {
          probe.style.width = width + "px";
          await wait();
          for (const item of probe.querySelectorAll(
            ".zaichat-messages,.zaichat-paper-title,.zaichat-source-entry,.zaichat-follow-panel,.zaichat-composer-actions,.zaichat-source-actions",
          )) {
            if (item.scrollWidth > item.clientWidth + 2)
              throw Error("Overflow " + item.className + " at " + width);
          }
          await captureUI(probe, "beta56-" + language + "-" + width);
        }
      }
      probe.style.width = "380px";
      await wait();
      buttons[2].click();
      await wait();
      const target = get("#evidence-msg-src-detail");
      if (
        !target.closest("details")?.hasAttribute("open") ||
        target.ownerDocument?.activeElement !== target
      )
        throw Error("Wrong passage");
      if (!target.closest('[data-current="true"]'))
        throw Error("The selected passage was not highlighted");
      for (const width of [320, 380, 480, 820]) {
        probe.style.width = width + "px";
        await wait();
        target
          .closest(".zaichat-evidence-passage")!
          .scrollIntoView({ block: "center" });
        await wait();
        const detail = get(".zaichat-source-evidence");
        if (detail.scrollWidth > detail.clientWidth + 2)
          throw Error("Passage overflow at " + width);
        await captureUI(probe, "beta56-evidence-" + width);
      }
      probe.style.width = "380px";
      await wait();
      get(".zaichat-back-citation").click();
      await wait();
      if (win.document.activeElement !== buttons[2])
        throw Error("Citation focus not restored");
      buttons[4].click();
      await wait();
      if (
        !get(".zaichat-more-papers").hasAttribute("open") ||
        !get("#evidence-msg-src-four").closest("details")?.hasAttribute("open")
      )
        throw Error("Nested evidence remains hidden");
      buttons[3].click();
      await wait();
      if (win.document.activeElement !== get("#evidence-msg-src-three"))
        throw Error("Metadata-only link lost");
      get(".zaichat-follow-panel button:last-child").click();
      await wait();
      const scoped = manager.getSnapshot().active?.searchScope;
      if (
        scoped?.kind !== "items" ||
        scoped.items.length !== 2 ||
        scoped.items[0].itemKey !== papers[0].key ||
        scoped.items[1].itemKey !== papers[1].key
      )
        throw Error("Incorrect selected items");
      const applied = await applySearchScope({
        refs: {
          items: [],
          notes: [],
          attachments: [],
          annotations: [],
          collections: [],
          searchScope: scoped,
        },
      });
      if (applied.scopeItemKeys?.length !== 2 || applied.refs.items.length !== 2)
        throw Error("Selection not applied");
      const draft = get("textarea") as HTMLTextAreaElement;
      if (!draft.value.includes("比较") || sends)
        throw Error("Comparison must be an editable draft");
      await captureUI(probe, "beta56-compare");
      const originalDraft = draft.value;
      checks[2].click();
      await wait();
      get(".zaichat-follow-panel button").click();
      await wait();
      if (
        draft.value !== originalDraft ||
        sends ||
        get(".zaichat-task-bar button").title.indexOf("review") < 0
      )
        throw Error("Follow-up lost draft or scope");
      manager.setSearchScope("all", win);
      if (manager.getSnapshot().active?.searchScope)
        throw Error("Cannot leave selection");
    } finally {
      root.unmount();
      probe.remove();
      (globalThis as any).rootURI = original;
      for (const paper of papers) if (paper.id) await paper.eraseTx();
    }
  });
});
