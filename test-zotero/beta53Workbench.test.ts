import React from "react";
import { createRoot } from "react-dom/client";
import { ChatApp } from "../src/ui/ChatApp";
import { AnswerActions } from "../src/ui/AnswerActions";
import { MenuLocaleContext } from "../src/ui/menuLocale";
import { applySearchScope } from "../src/host/searchScope";
import { ZoteroRetriever } from "../src/host/zoteroRetriever";
import { WriteExecutor } from "../src/host/writeExecutor";
import { answerNoteHTML } from "../src/core/answerExport";
import { captureUI } from "./uiCapture";
import type { ChatSnapshot } from "../src/core/chatManager";
import type { StoredMessage } from "../src/core/types";

describe("Beta 53 workbench", function () {
  it("selects a removable task without altering or sending the draft, selects scope and previews one answer in narrow and detached layouts", async function () {
    this.timeout(120000);
    const previousRootURI = (globalThis as any).rootURI;
    (globalThis as any).rootURI = "chrome://zaichat/";
    const win = Zotero.getMainWindow();
    const probe = win.document.createElementNS("http://www.w3.org/1999/xhtml", "div");
    probe.style.cssText =
      "position:fixed;right:12px;top:40px;width:340px;height:660px;z-index:99999";
    win.document.documentElement.append(probe);
    const root = createRoot(probe);
    const paper = {
      libraryID: Zotero.Libraries.userLibraryID,
      itemKey: "SYNTH053",
      title: "Synthetic target",
    };
    const message: StoredMessage = {
      id: "answer",
      role: "assistant",
      displayText: "Synthetic result [S53]",
      candidateCoverage: { previewed: 8, total: 50, turnUnique: 12 },
      createdAt: "now",
      sourceRefs: [{ sourceID: "S53", item: paper, label: paper.title }],
    };
    const snapshot: ChatSnapshot = {
      running: false,
      conversations: [],
      streamingText: "",
      status: "Ready",
      queuedMessages: [],
      queuePaused: false,
      operations: [],
      active: {
        id: "synthetic",
        schemaVersion: 1,
        title: "Synthetic scope UI",
        createdAt: "now",
        updatedAt: "now",
        messages: [message],
      },
    };
    const scopes: string[] = [],
      saved: string[] = [],
      copied: string[] = [],
      sent: string[] = [];
    const manager = {
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      subscribe: () => () => undefined,
      availableContext: () => [],
      setSearchScope: (kind: string) => scopes.push(kind),
      answerNoteTargets: () => [paper],
      saveAnswerNote: async (id: string) => {
        saved.push(id);
      },
      submit: async (text: string) => {
        sent.push(text);
      },
    };
    let popup: Window | undefined;
    const wait = () => Zotero.Promise.delay(80);
    const button = (label: string) =>
      [...probe.querySelectorAll("button")].find(
        (entry) => entry.textContent?.trim() === label,
      ) as HTMLButtonElement;
    try {
      root.render(
        React.createElement(
          MenuLocaleContext.Provider,
          { value: "en-US" },
          React.createElement(ChatApp, {
            manager: manager as any,
            window: win,
            getProfile: () => undefined,
            getSettings: () => ({
              systemPrompt: "",
              maxToolCalls: 80,
              maxAttachments: 20,
            }),
            onExport: () => undefined,
            onLocate: () => undefined,
            onOpen: () => undefined,
            onOpenSettings: () => undefined,
          }),
        ),
      );
      for (let i = 0; i < 100 && !probe.querySelector("textarea"); i++) await wait();
      const input = probe.querySelector("textarea") as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(
        win.HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(input, "Unsent draft");
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      await wait();
      (probe.querySelector('[aria-label="Quick tasks"]') as HTMLButtonElement).click();
      await wait();
      const task = [...probe.querySelectorAll('[role="option"]')].find(
        (entry) => entry.textContent === "Compare papers",
      ) as HTMLElement;
      task.click();
      await wait();
      const clearTask = probe.querySelector(
        '[aria-label="Clear task"]',
      ) as HTMLButtonElement;
      if (
        input.value !== "Unsent draft" ||
        !clearTask ||
        !input.placeholder.includes("compare") ||
        sent.length
      )
        throw Error("Quick task overwrote or sent the draft");
      clearTask.click();
      await wait();
      if (
        input.value !== "Unsent draft" ||
        probe.querySelector('[aria-label="Clear task"]') ||
        sent.length
      )
        throw Error("Task cancellation failed");
      (probe.querySelector('[aria-label="Quick tasks"]') as HTMLButtonElement).click();
      await wait();
      (
        [...probe.querySelectorAll('[role="option"]')].find(
          (entry) => entry.textContent === "Find papers",
        ) as HTMLElement
      ).click();
      await wait();
      (probe.querySelector('[aria-label="Search scope"]') as HTMLButtonElement).click();
      await wait();
      const options = probe.querySelectorAll('[role="option"]');
      if (options.length !== 3) throw Error("Scope options duplicated");
      (options[2] as HTMLElement).click();
      await wait();
      if (scopes[0] !== "items") throw Error("Scope selection failed");
      for (const width of [320, 380, 480, 760, 820]) {
        probe.style.width = `${width}px`;
        await wait();
        const shell = probe.querySelector(".zaichat-shell")!;
        if (shell.scrollWidth > shell.clientWidth + 2)
          throw Error("New controls overflow the shell");
        const surface = probe.querySelector(".zaichat-compose-surface")!;
        if (
          surface.getBoundingClientRect().height > 165 ||
          surface.scrollWidth > surface.clientWidth + 2 ||
          surface.scrollHeight > surface.clientHeight + 2
        )
          throw Error(
            "Oversize composer at " +
              width +
              "px: " +
              surface.getBoundingClientRect().height,
          );
        for (const selector of [
          ".zaichat-composer-actions",
          ".zaichat-header",
          ".zaichat-task-bar",
        ]) {
          const row = probe.querySelector(selector)!;
          if (row.scrollWidth > row.clientWidth + 2)
            throw Error(selector + " overflows at " + width);
        }
        await captureUI(probe, "beta55-idle-" + width);
      }
      const stats = probe.querySelector(".zaichat-search-stats") as HTMLDetailsElement;
      if (!stats || stats.open || !stats.textContent?.includes("12 unique previews"))
        throw Error("Missing coverage detail");
      button("Save as note").click();
      await wait();
      if (
        saved.length ||
        probe
          .querySelector(".zaichat-note-preview")
          ?.textContent?.includes("检索记录") ||
        !probe.querySelector(".zaichat-note-preview")?.textContent?.includes("S53")
      )
        throw Error("Preview missing or wrote before confirmation");
      button("Cancel").click();
      await wait();
      if (saved.length) throw Error("Cancel wrote a note");
      stats.open = true;
      (stats.querySelector("input") as HTMLInputElement).click();
      await wait();
      popup = win.openDialog(
        "chrome://zaichat/content/chatWindow.xhtml",
        "",
        "chrome,dialog=no,resizable,width=820,height=760",
      ) as Window;
      for (
        let i = 0;
        i < 100 && !popup.document.getElementById("zaichat-window-root");
        i++
      )
        await wait();
      popup.document.getElementById("zaichat-window-root")!.append(probe);
      button("Save as note").click();
      await wait();
      if (probe.querySelector('[role="dialog"]')?.ownerDocument !== popup.document)
        throw Error("Note preview opened in the wrong document");
      if (
        !probe.querySelector(".zaichat-note-preview")?.textContent?.includes("检索记录")
      )
        throw Error("Opt-in counts missing");
      await captureUI(probe, "beta53-note-preview");
      button("Confirm save").click();
      await wait();
      if (saved.length !== 1 || saved[0] !== message.id)
        throw Error("Confirmed answer not saved once");
      root.render(
        React.createElement(
          MenuLocaleContext.Provider,
          { value: "en-US" },
          React.createElement(AnswerActions, {
            message,
            manager: manager as any,
            window: win,
            disabled: false,
            copy: async (text) => {
              copied.push(text);
            },
          }),
        ),
      );
      await wait();
      button("Copy answer").click();
      await wait();
      if (
        copied.length !== 1 ||
        !copied[0].includes("S53") ||
        !copied[0].includes("zotero://select/")
      )
        throw Error("Copy omitted citation mapping");
    } finally {
      root.unmount();
      probe.remove();
      popup?.close();
      (globalThis as any).rootURI = previousRootURI;
    }
  });

  it("enforces real collection searches and creates then undoes a source-linked child note", async function () {
    this.timeout(60000);
    if (!String(Zotero.Profile.dir).includes(".scaffold"))
      throw Error("Test requires isolated profile");
    const collection = new Zotero.Collection();
    collection.name = "Synthetic beta53 scope";
    const inside = new Zotero.Item("journalArticle"),
      outside = new Zotero.Item("journalArticle");
    let note: Zotero.Item | undefined;
    let stage = "setup";
    let failure: { message: string; actual: string; expected: string } | undefined;
    const progress = async (value: string) => {
      stage = value;
      await IOUtils.writeUTF8(
        PathUtils.join(Zotero.Profile.dir, "beta53-stage.txt"),
        value,
      );
    };
    try {
      await collection.saveTx();
      for (const paper of [inside, outside]) {
        paper.setField("title", "ZaiChatScope53 synthetic calibration");
        if (paper === inside) paper.addToCollection(collection.id);
        await paper.saveTx();
      }
      await progress("resolve scope");
      const context = await applySearchScope({
        refs: {
          items: [],
          attachments: [],
          notes: [],
          annotations: [],
          collections: [],
          searchScope: {
            kind: "collection",
            collection: {
              libraryID: collection.libraryID,
              key: collection.key,
              name: collection.name,
            },
          },
        },
      });
      await progress("search scoped library");
      const result = await new ZoteroRetriever().searchLibrary({
        required: [["ZaiChatScope53"]],
        optional: [],
        excluded: [],
        limit: 18,
        scopeItemKeys: context.scopeItemKeys,
      });
      if (result.items.length !== 1 || result.items[0].item.itemKey !== inside.key)
        throw Error("Scoped search leaked or lost a collection member");
      const ref = { libraryID: inside.libraryID, itemKey: inside.key };
      const executor = new WriteExecutor();
      await progress("create note");
      const record = await executor.execute({
        id: "native53",
        conversationID: "synthetic",
        createdAt: new Date().toISOString(),
        status: "pending",
        proposals: [
          {
            id: "note",
            kind: "create-note",
            target: ref,
            label: "Synthetic note",
            html: answerNoteHTML({
              id: "m",
              role: "assistant",
              createdAt: "now",
              displayText: "P<0.01 [S53]",
              sourceRefs: [{ sourceID: "S53", item: ref, label: "Synthetic source" }],
            }),
          },
        ],
      });
      await progress("validate note");
      const created = record.changes[0].created![0];
      note =
        (await Zotero.Items.getByLibraryAndKeyAsync(
          created.libraryID,
          created.itemKey,
        )) || undefined;
      if (
        !note ||
        note.parentItemID !== inside.id ||
        !note.getNote().includes("zotero://select/") ||
        !note.getNote().includes("S53")
      )
        throw Error("Saved note lost parent or source link");
      await progress("undo note");
      await executor.undo(record);
      if (!note.deleted || record.status !== "undone") throw Error("Note undo failed");
    } catch (error) {
      failure = {
        message: "Beta 53 integration failed at " + stage,
        actual: String(error),
        expected: "Scoped search and undoable child note",
      };
      await IOUtils.writeUTF8(
        PathUtils.join(Zotero.Profile.dir, "beta53-stage.txt"),
        JSON.stringify(failure),
      );
    } finally {
      if (note) await note.eraseTx();
      for (const paper of [inside, outside])
        if (paper.id) {
          await Zotero.Items.loadDataTypes([paper], ["collections"]);
          await paper.eraseTx();
        }
      if (collection.id) await collection.eraseTx();
    }
    if (failure) throw failure;
  });
});
