import React from "react";
import { createRoot } from "react-dom/client";
import { ModelPicker } from "../src/ui/ModelPicker";
import { QuickSwitch } from "../src/ui/QuickSwitch";
import { MenuLocaleContext, createMenuTranslator } from "../src/ui/menuLocale";
import { normalizeModelProfile } from "../src/utils/prefs";
import { captureUI } from "./uiCapture";

declare function describe(name: string, suite: () => void): void;
declare function it(
  name: string,
  run: (this: { timeout(ms: number): void }) => Promise<void>,
): void;

describe("Beta 60 model controls", function () {
  it("keeps actions in view and navigates each popup independently", async function () {
    this.timeout(60000);
    const host = Zotero as typeof Zotero & { Profile: { dir: string } };
    if (!String(host.Profile.dir).includes(".scaffold"))
      throw Error("Isolated profile required");
    const win = Zotero.getMainWindow();
    const panel = win.document.createElementNS(
      "http://www.w3.org/1999/xhtml",
      "div",
    ) as HTMLElement;
    panel.style.cssText =
      "position:fixed;right:10px;top:15px;z-index:99999;background:Canvas";
    panel.className = "zaichat-shell";
    win.document.documentElement!.append(panel);
    const root = createRoot(panel);
    const wait = () => Zotero.Promise.delay(55);
    const focus = () => win.document.activeElement;
    const get = (query: string) => {
      const node = panel.querySelector<HTMLElement>(query);
      if (!node) throw Error("Missing " + query);
      return node;
    };
    const fits = (query: string) => {
      const box = panel.getBoundingClientRect();
      const node = get(query);
      const rect = node.getBoundingClientRect();
      if (
        rect.width < 1 ||
        rect.height < 1 ||
        rect.left < box.left - 1 ||
        rect.right > box.right + 1 ||
        rect.top < box.top - 1 ||
        rect.bottom > box.bottom + 1 ||
        node.scrollWidth > node.clientWidth + 2
      )
        throw Error("Out of bounds " + query);
      return rect;
    };
    const key = async (
      node: HTMLElement,
      value: string,
      shiftKey = false,
      composing = false,
    ) => {
      node.dispatchEvent(
        new win.KeyboardEvent("keydown", {
          key: value,
          shiftKey,
          bubbles: true,
          cancelable: true,
          isComposing: composing,
        }),
      );
      await wait();
    };
    const type = async (node: HTMLElement, value: string) => {
      Object.getOwnPropertyDescriptor(
        win.HTMLInputElement.prototype,
        "value",
      )!.set!.call(node, value);
      node.dispatchEvent(new win.Event("input", { bubbles: true }));
      await wait();
    };
    const profiles = Array.from(
      { length: 12 },
      (_, index) =>
        normalizeModelProfile({
          id: "menu-" + index,
          displayName: "Example " + index,
          provider: "bailian",
          baseURL: "https://chat.example.invalid/v1",
          model:
            index === 0
              ? "demo-" + "LongDeployment".repeat(7)
              : "model-choice-" + index,
        })!,
    );
    const catalog = Array.from(
      { length: 80 },
      (_, index) => "vanchin/example-model-" + index,
    );
    const chosen: string[] = [];
    let closed = 0;
    let stage = "initial";
    try {
      for (const [width, height, locale] of [
        [320, 360, "en-US"],
        [380, 510, "zh-CN"],
        [640, 440, "en-US"],
        [820, 660, "zh-CN"],
        [1360, 720, "en-US"],
      ] as const) {
        stage = "dialog " + width;
        panel.style.width = width + "px";
        panel.style.height = height + "px";
        const t = createMenuTranslator(locale);
        root.render(
          React.createElement(
            MenuLocaleContext.Provider,
            { value: locale },
            React.createElement(ModelPicker, {
              key: String(width),
              profile: profiles[0],
              profiles,
              loadModels: async () => catalog,
              onSave: (value) => chosen.push(value.model),
              onOpenSettings: () => {
                throw Error("Unexpected settings action");
              },
              onClose: () => {
                closed++;
              },
            }),
          ),
        );
        await wait();
        const body = get(".zaichat-model-body");
        const close = get(".zaichat-dialog-header button");
        const save = get(".zaichat-model-footer button");
        const trigger = get(".zaichat-select-trigger");
        if (focus() !== trigger) throw Error("Missing initial dialog focus");
        const checkLayout = () => {
          fits(".zaichat-model-dialog");
          const header = fits(".zaichat-dialog-header");
          const form = fits(".zaichat-model-body");
          const footer = fits(".zaichat-model-footer");
          fits(".zaichat-model-footer button");
          fits(".zaichat-dialog-header button");
          if (
            header.bottom > form.top + 1 ||
            form.bottom > footer.top + 1 ||
            form.height < 60
          )
            throw Error("Actions obstruct model fields");
        };
        checkLayout();
        await key(close, "Tab", true);
        if (focus() !== save) throw Error("Shift+Tab escaped dialog");
        await key(save, "Tab");
        if (focus() !== close) throw Error("Tab escaped dialog");
        trigger.click();
        await wait();
        stage = "submenu " + width;
        const search = get(".zaichat-select-menu input");
        if (focus() !== search) throw Error("Search not focused");
        await type(search, "no such model");
        if (
          !get(".zaichat-select-menu [role=status]").textContent ||
          panel.querySelector('[role="option"]')
        )
          throw Error("No empty selection hint");
        await key(search, "Escape", false, true);
        if (focus() !== search) throw Error("IME Escape closed popup");
        await key(search, "Escape");
        if (
          closed ||
          focus() !== trigger ||
          panel.querySelector(".zaichat-select-menu")
        )
          throw Error("Escape should restore just the submenu");
        trigger.click();
        await wait();
        await key(get(".zaichat-select-menu input"), "Tab");
        if (focus() !== get(".zaichat-model-actions button"))
          throw Error("Tab did not follow dialog order");
        const fetchButton = get(".zaichat-model-actions button:last-child");
        fetchButton.click();
        await wait();
        const list = get('[aria-label="' + t("Provider model list") + '"]');
        if (!list.textContent?.includes(t("Select a model")))
          throw Error("Catalog placeholder repeats the field label");
        list.scrollIntoView({ block: "center" });
        await wait();
        list.click();
        await wait();
        stage = "catalog " + width;
        const filter = get(".zaichat-select-menu input");
        const choices = get(".zaichat-select-menu [role=listbox]");
        choices.scrollTop = choices.scrollHeight;
        await wait();
        const menu = fits(".zaichat-select-menu");
        const region = body.getBoundingClientRect();
        if (menu.top < region.top - 1 || menu.bottom > region.bottom + 1)
          throw Error("Catalog covers the close or save action");
        const field = fits(".zaichat-select-menu input");
        if (
          field.top < menu.top - 1 ||
          field.bottom > choices.getBoundingClientRect().top + 1
        )
          throw Error("Search hidden by options");
        if (width === 320 || width === 820)
          await captureUI(panel, "beta60-directory-" + width);
        await type(filter, "example-model-79");
        await key(filter, "Enter");
        const model = get(".zaichat-model-body input:not([type=checkbox])");
        if (
          (model as HTMLInputElement).value !== "example-model-79" ||
          focus() !== list
        )
          throw Error("Keyboard selection failed");
        stage = "scroll " + width;
        await type(model, profiles[0].model);
        const full = get(".zaichat-full-model-id summary");
        full.click();
        await wait();
        if (get(".zaichat-full-model-id code").textContent !== profiles[0].model)
          throw Error("Full ID lost");
        full.scrollIntoView({ block: "start" });
        await wait();
        checkLayout();
        if (width === 320 || width === 380 || width === 820)
          await captureUI(panel, "beta60-dialog-" + width);
        get(".zaichat-model-advanced summary").click();
        await wait();
        body.scrollTop = body.scrollHeight;
        await wait();
        checkLayout();
      }
      await key(get(".zaichat-model-footer button"), "Escape");
      if (Number(closed) !== 1 || chosen.length)
        throw Error("Escape submitted the form");
      stage = "quick switch";
      panel.style.width = "320px";
      panel.style.height = "360px";
      root.render(
        React.createElement(
          MenuLocaleContext.Provider,
          { value: "zh-CN" },
          React.createElement(QuickSwitch, {
            profile: profiles[0],
            profiles,
            close: () => {
              closed++;
            },
            save: (value) => chosen.push(value.model),
            manage: () => {},
            advanced: () => {},
          }),
        ),
      );
      await wait();
      fits(".zaichat-quick-footer");
      fits(".zaichat-quick-list");
      fits(".zaichat-dialog-header");
      await captureUI(panel, "beta60-quick-320");
      const input = get(".zaichat-quick-search input");
      await type(input, "choice-11");
      get(".zaichat-quick-search button").click();
      await wait();
      if (
        focus() !== input ||
        panel.querySelectorAll(".zaichat-quick-profile").length !== profiles.length
      )
        throw Error("Clear search failed");
      await type(input, "choice-11");
      await key(input, "Enter", false, true);
      if (chosen.length) throw Error("IME unexpectedly chose model");
      await key(input, "Enter");
      if (chosen.join() !== profiles[11].model || Number(closed) !== 2)
        throw Error("Single filtered model selection failed");
    } catch (error) {
      throw {
        message: "Model layout failed at " + stage,
        actual: String(error),
        expected: "Visible controls, independent keyboard navigation",
      };
    } finally {
      root.unmount();
      panel.remove();
    }
  });
});
