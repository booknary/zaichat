import React from "react";
import { createRoot } from "react-dom/client";
import { ChatApp } from "../src/ui/ChatApp";
import { MenuLocaleContext } from "../src/ui/menuLocale";
import { normalizeModelProfile } from "../src/utils/prefs";
import { captureUI } from "./uiCapture";

declare function describe(name: string, suite: () => void): void;
declare function it(
  name: string,
  run: (this: { timeout(ms: number): void }) => Promise<void>,
): void;

describe("Beta 60 paper filters", () => {
  it("retains selection, numbering and exact citation navigation across filters and pane sizes", async function () {
    this.timeout(60000);
    const host = Zotero as typeof Zotero & { Profile: { dir: string } };
    if (!String(host.Profile.dir).includes(".scaffold"))
      throw Error("Isolated profile required");
    const win = Zotero.getMainWindow();
    const panel = win.document.createElementNS(
      "http://www.w3.org/1999/xhtml",
      "div",
    ) as HTMLDivElement;
    panel.style.cssText =
      "position:fixed;right:10px;top:18px;width:380px;height:720px;z-index:99999;background:Canvas";
    win.document.documentElement!.append(panel);
    const oldURI = (globalThis as any).rootURI;
    (globalThis as any).rootURI = "chrome://zaichat/";
    const root = createRoot(panel);
    const wait = () => Zotero.Promise.delay(80);
    const element = <T extends HTMLElement = HTMLElement>(selector: string) => {
      const control = panel.querySelector<T>(selector);
      if (!control) throw Error("Missing " + selector);
      return control;
    };
    const click = async (control: HTMLElement) => {
      control.click();
      await wait();
    };
    const refs = [
      "Seasonal shifts across elevations",
      "Regional variation at forest margins",
      "Sampling and field observations",
      "Urban weather records",
      "Seasonal patterns at high altitude",
      "Comparing two observation methods",
    ].map((title, index) => ({
      item: {
        libraryID: Zotero.Libraries.userLibraryID,
        itemKey: "SYNTH60" + index,
        title,
      },
      label: title,
      sourceID: "src-ref" + index,
      field: "abstract",
      snippet:
        index === 5
          ? "Field observations were recorded monthly at every site. ".repeat(45)
          : "Monthly observations.",
    }));
    const answer = {
      role: "assistant",
      id: "reply",
      createdAt: "now",
      sourceRefs: refs,
      displayText:
        "观察方法和季节变化 " + refs.map((r) => "[" + r.sourceID + "]").join(" "),
    };
    const row = { id: "chat", title: "季节与海拔", createdAt: "now", updatedAt: "now" };
    const snapshot = {
      running: false,
      streamingText: "",
      status: "Ready",
      operations: [],
      queuedMessages: [],
      queuePaused: false,
      conversations: [row],
      active: { ...row, schemaVersion: 1, messages: [answer] },
    };
    let submits = 0;
    const requests: string[][] = [];
    const manager = {
      getSnapshot: () => snapshot,
      getServerSnapshot: () => snapshot,
      subscribe: () => () => {},
      availableContext: () => [],
      useAnswerPapers: (_message: string, ids: string[]) => requests.push(ids),
      submit: () => {
        submits++;
      },
    };
    const profile = normalizeModelProfile({
      id: "demo",
      model: "example",
      baseURL: "https://example.invalid/v1",
    });
    const render = (locale: "en-US" | "zh-CN") =>
      root.render(
        React.createElement(
          MenuLocaleContext.Provider,
          { value: locale },
          React.createElement(ChatApp, {
            manager: manager as any,
            window: win,
            getProfile: () => profile,
            getSettings: () => ({
              systemPrompt: "",
              maxToolCalls: 80,
              maxAttachments: 20,
            }),
            onLocate: () => {},
            onOpen: () => {},
            onExport: () => {},
            onOpenSettings: () => {},
          }),
        ),
      );
    const numbers = () =>
      Array.from<Element>(panel.querySelectorAll(".zaichat-paper-number"))
        .filter(
          (n) =>
            !n.closest("[hidden],details:not([open])") &&
            n.getBoundingClientRect().width > 0,
        )
        .map((n) => n.textContent)
        .join("");
    const search = async (value: string) => {
      const input = element<HTMLInputElement>(".zaichat-paper-filter input[type=text]");
      Object.getOwnPropertyDescriptor(
        win.HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new win.Event("input", { bubbles: true }));
      await wait();
    };
    function assertLayout() {
      for (const item of panel.querySelectorAll(
        ".zaichat-sources,.zaichat-follow-panel,.zaichat-paper-filter,.zaichat-paper-tools,.zaichat-source-entry,.zaichat-evidence-passage,.zaichat-source-actions",
      )) {
        if (!item.getClientRects().length) continue;
        if (item.scrollWidth > item.clientWidth + 2)
          throw Error("Overflow in " + item.className);
        const children = Array.from<Element>(item.children).filter(
          (c) =>
            c.getClientRects().length &&
            !c.classList.contains("zaichat-evidence-anchor"),
        );
        if (
          !item.matches(
            ".zaichat-follow-panel,.zaichat-paper-filter,.zaichat-paper-tools",
          )
        )
          continue;
        for (const [i, node] of children.entries()) {
          const a = node.getBoundingClientRect();
          for (const sibling of children.slice(i + 1)) {
            const b = sibling.getBoundingClientRect();
            if (
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1 &&
              Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1
            )
              throw Error("Overlapping paper controls in " + item.className);
          }
        }
      }
    }
    let stage = "initial";
    try {
      render("zh-CN");
      for (let i = 0; i < 60 && !panel.querySelector(".zaichat-paper-filter"); i++)
        await wait();
      await wait();
      await captureUI(panel, "beta60-papers-initial");
      if (numbers() !== "[1][2][3]")
        throw Error(
          "Initial preview changed: " +
            numbers() +
            " of " +
            panel.querySelectorAll(".zaichat-paper-number").length +
            " open=" +
            panel.querySelector(".zaichat-more-papers")?.hasAttribute("open"),
        );
      stage = "search";
      await search("SEASONAL");
      if (numbers() !== "[1][5]") throw Error("Unexpected matches: " + numbers());
      await click(element(".zaichat-paper-tools button"));
      await search("[5]");
      if (
        numbers() !== "[5]" ||
        panel.querySelectorAll(".zaichat-paper-title input:checked").length !== 2
      )
        throw Error("Filtered selections lost");
      for (const width of [320, 380, 480, 820, 1100, 1360]) {
        stage = "filtered list at " + width;
        render(width === 320 || width === 820 || width === 1360 ? "en-US" : "zh-CN");
        panel.style.width = width + "px";
        await wait();
        element(".zaichat-paper-filter").scrollIntoView({ block: "center" });
        await wait();
        assertLayout();
        if ([320, 380, 1100].includes(width))
          await captureUI(panel, "beta60-papers-" + width);
      }
      stage = "filtered citation";
      const trigger = panel.querySelectorAll<HTMLButtonElement>(
        ".zaichat-citation-button",
      )[5];
      await click(trigger);
      const target = element("#evidence-reply-src-ref5");
      if (
        numbers() !== "[5][6]" ||
        win.document.activeElement !== target ||
        win.getComputedStyle(element(".zaichat-follow-panel"))?.position === "sticky" ||
        !target.closest('[data-current="true"]')
      )
        throw Error("Hidden citation not revealed or focused");
      for (let i = 0; i < 30 && !panel.querySelector(".zaichat-excerpt-toggle"); i++)
        await wait();
      const expand = element(".zaichat-excerpt-toggle");
      for (const width of [320, 820, 1360]) {
        panel.style.width = width + "px";
        await wait();
        target
          .closest(".zaichat-evidence-passage")!
          .scrollIntoView({ block: "center" });
        await wait();
        assertLayout();
        if (width === 320 || width === 1360)
          await captureUI(panel, "beta60-excerpt-" + width);
      }
      stage = "long excerpt";
      const text = target.closest(".zaichat-evidence-passage")!.querySelector("p")!;
      if (text.scrollHeight <= text.clientHeight)
        throw Error("Excerpt is not long enough");
      await click(expand);
      if (text.clientHeight + 2 < text.scrollHeight)
        throw Error("Excerpt did not expand");
      await click(expand);
      if (text.scrollHeight <= text.clientHeight)
        throw Error("Excerpt did not collapse");
      await click(element(".zaichat-back-citation"));
      if (numbers() !== "[5]" || win.document.activeElement !== trigger)
        throw Error("Citation return did not restore the filter and focus");
      stage = "selected only";
      await click(element(".zaichat-paper-filter button"));
      await click(element(".zaichat-paper-filter input[type=checkbox]"));
      if (numbers() !== "[1][5]" || requests.length || submits)
        throw Error("Selection or scope changed");
      await click(element(".zaichat-follow-panel button:last-child"));
      if (
        requests.join() !== "src-ref0,src-ref4" ||
        submits ||
        panel.querySelector(".zaichat-follow-panel")
      )
        throw Error("Wrong selection or unexpected request");
      await search("unmatched");
      if (
        numbers() ||
        !element<HTMLButtonElement>(".zaichat-paper-tools button").disabled
      )
        throw Error("Empty filter changed selection");
      await search("");
      await click(element(".zaichat-paper-tools button"));
      await click(element(".zaichat-paper-tools button"));
      if (
        panel.querySelector(".zaichat-paper-title input:checked") ||
        requests.length !== 1 ||
        submits
      )
        throw Error("Clearing selected items changed scope");
    } catch (error) {
      throw {
        message: "Papers failed at " + stage,
        actual: String(error),
        expected: "Stable filtered previews and passage links",
      };
    } finally {
      root.unmount();
      panel.remove();
      (globalThis as any).rootURI = oldURI;
    }
  });
});
