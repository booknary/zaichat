import React from "react";
import { createRoot } from "react-dom/client";
import { ModelPicker, type ModelSelection } from "../src/ui/ModelPicker";
import { createMenuTranslator, MenuLocaleContext } from "../src/ui/menuLocale";
import { renderPreferences } from "../src/ui/preferences";
import {
  getPref,
  normalizeModelProfile,
  setPref,
  writeModelProfiles,
} from "../src/utils/prefs";
import { captureUI } from "./uiCapture";

// The scaffold injects these hooks into the isolated Zotero test sandbox.
declare function describe(name: string, suite: () => void): void;
declare function it(
  name: string,
  run: (this: { timeout(ms: number): void }) => Promise<void>,
): void;

const windows = [
  [320, 430, "en-US"],
  [380, 650, "zh-CN"],
  [640, 500, "zh-CN"],
  [820, 700, "en-US"],
  [1100, 720, "zh-CN"],
  [1360, 760, "en-US"],
] as const;
const requestID = "example-" + "VeryLongModelNameForTesting".repeat(3);
const catalogID = "vanchin/" + requestID;
const otherID = "owner/another-model";
const directory = [catalogID, requestID, otherID];
const profile = () =>
  normalizeModelProfile({
    id: "synthetic-model-59",
    provider: "bailian",
    displayName: "离线演示 · Offline",
    baseURL: "https://catalog.example.invalid/v1",
    model: "manual-id",
  })!;

function isolatedPanel() {
  const host = Zotero as typeof Zotero & { Profile: { dir: string } };
  if (!String(host.Profile.dir).includes(".scaffold"))
    throw Error("Model picker test requires an isolated profile");
  const win = Zotero.getMainWindow();
  const probe = win.document.createElementNS(
    "http://www.w3.org/1999/xhtml",
    "div",
  ) as HTMLDivElement;
  probe.style.cssText =
    "position:fixed;right:10px;top:15px;background:Canvas;z-index:99999";
  win.document.documentElement!.append(probe);
  function el<T extends HTMLElement = HTMLElement>(selector: string) {
    const entry = probe.querySelector(selector);
    if (!entry) throw Error("Missing control " + selector);
    return entry as T;
  }
  const wait = () => Zotero.Promise.delay(60);
  const click = async (control: HTMLElement) => {
    control.click();
    await wait();
  };
  return { win, probe, wait, click, el };
}

function assertFits(
  control: HTMLElement,
  container: Element,
  label: string,
  vertical = false,
) {
  const r = control.getBoundingClientRect();
  const c = container.getBoundingClientRect();
  if (
    !r.width ||
    !r.height ||
    r.left < c.left - 1 ||
    r.right > c.right + 1 ||
    (vertical && (r.top < c.top - 1 || r.bottom > c.bottom + 1))
  )
    throw Error("Control is outside the visible panel: " + label);
}

function checkAlias(row: HTMLElement, container: Element) {
  assertFits(row, container, "alias");
  const hint = row.querySelector("small")!.getBoundingClientRect();
  const toggle = row.querySelector("button")!;
  const button = toggle.getBoundingClientRect();
  assertFits(toggle, row, "alias toggle", true);
  if (
    row.scrollWidth > row.clientWidth + 2 ||
    (Math.min(hint.right, button.right) > Math.max(hint.left, button.left) + 1 &&
      Math.min(hint.bottom, button.bottom) > Math.max(hint.top, button.top) + 1)
  )
    throw Error("Alias hint overlaps the switch or overflows");
}

describe("Beta 59 model IDs", function () {
  it("selects a raw directory ID, previews the request ID, and saves exactly the confirmed value", async function () {
    this.timeout(90000);
    const { win, probe, wait, click, el } = isolatedPanel();
    probe.className = "zaichat-shell";
    const root = createRoot(probe);
    const saved: ModelSelection[] = [];
    let stage = "mount";
    try {
      for (const [width, height, language] of windows) {
        const t = createMenuTranslator(language);
        stage = "load " + width;
        probe.style.width = width + "px";
        probe.style.height = height + "px";
        root.render(
          React.createElement(
            MenuLocaleContext.Provider,
            { value: language },
            React.createElement(ModelPicker, {
              key: width,
              profile: profile(),
              loadModels: async () => directory,
              onSave: (value: ModelSelection) => saved.push(value),
              onClose: () => {},
            }),
          ),
        );
        await wait();
        const dialog = el(".zaichat-model-dialog");
        const button = (label: string) => {
          const buttons = Array.from(
            dialog.querySelectorAll("button"),
          ) as HTMLButtonElement[];
          const node = buttons.find((b) => b.textContent === t(label));
          if (!node) throw Error("Missing " + label);
          return node;
        };
        const input = el<HTMLInputElement>(
          '[aria-label="' + t("Manual model name") + '"]',
        );
        const reveal = async (element: HTMLElement) => {
          element.scrollIntoView({ block: "center", inline: "nearest" });
          await wait();
          assertFits(element, dialog, "model dialog control", true);
        };
        await click(button("Fetch provider model list"));
        if (String(input.value) !== "manual-id")
          throw Error("Loading silently rewrote the model");
        const combo = el('button[aria-label="' + t("Provider model list") + '"]');
        stage = "directory " + width;
        await reveal(combo);
        await click(combo);
        const menu = el(".zaichat-select-menu");
        assertFits(menu, probe, "catalog menu", true);
        const options = Array.from(
          menu.querySelectorAll('button[role="option"]'),
        ) as HTMLButtonElement[];
        if (
          options.length !== directory.length ||
          options.some(
            (item, i) =>
              item.value !== directory[i] ||
              item.scrollWidth > item.clientWidth + 2 ||
              item.scrollHeight > item.clientHeight + 2,
          )
        )
          throw Error("Directory labels or option bounds are wrong");
        if (width === 320 || width === 640)
          await captureUI(probe, "beta59-model-list-" + width);
        await click(options[0]);
        if (
          String(input.value) !== requestID ||
          !combo.textContent?.includes(catalogID)
        )
          throw Error("Raw and suggested model IDs are not separate");
        stage = "switch " + width;
        const alias = el(".zaichat-model-alias");
        await reveal(alias);
        checkAlias(alias, dialog);
        assertFits(input, dialog, "input");
        if (dialog.scrollWidth > dialog.clientWidth + 2)
          throw Error("Dialog overflows");
        if (width === 320 || width === 380 || width === 820)
          await captureUI(probe, "beta59-model-alias-" + width);
        await click(button("Use catalog ID"));
        if (String(input.value) !== catalogID)
          throw Error("Original ID is unavailable");
        let expected = catalogID;
        if (width !== 320) {
          await click(button("Use suggested ID"));
          expected = requestID;
        }
        if (width === 640) {
          expected = otherID;
          Object.getOwnPropertyDescriptor(
            win.HTMLInputElement.prototype,
            "value",
          )!.set!.call(input, otherID);
          input.dispatchEvent(new win.Event("input", { bubbles: true }));
          await wait();
          if (probe.querySelector(".zaichat-model-alias"))
            throw Error("Unrelated manual ID inherited alias controls");
        }
        stage = "save " + width;
        const save = button("Save and use");
        await reveal(save);
        const count = saved.length;
        await click(save);
        if (saved.length !== count + 1 || saved.at(-1)?.model !== expected)
          throw Error("The saved ID differs from the confirmed one");
      }
    } catch (error) {
      throw {
        message: "Model picker failed at " + stage,
        actual: String(error),
        expected: "Visible controls and separate IDs",
      };
    } finally {
      root.unmount();
      probe.remove();
    }
  });

  it("supports the same reversible alias in the preferences form with a local catalog stub", async function () {
    this.timeout(30000);
    const { win, probe, wait, click, el } = isolatedPanel();
    probe.id = "zaichat-preferences-root";
    probe.className = "zaichat-preferences-root";
    probe.style.overflow = "auto";
    const previous = getPref("modelProfiles");
    let stage = "render";
    let requests = 0;
    try {
      const current = profile();
      const stub = async (url: string, key: string) => {
        requests++;
        if (url !== current.baseURL || key) throw Error("Unexpected endpoint");
        return directory;
      };
      writeModelProfiles([current]);
      renderPreferences(win, current.id, { catalog: stub });
      const input = el<HTMLInputElement>("#zaichat-pref-model");
      const list = el<HTMLSelectElement>("#zaichat-pref-model-catalog");
      const alias = el(".zaichat-model-alias");
      const toggle = el(".zaichat-model-alias button");
      await click(el("#zaichat-pref-fetch-models"));
      if (requests !== 1 || list.hidden || String(input.value) !== current.model)
        throw Error("Preferences catalog failed or altered the request ID");
      const choose = async (id: string) => {
        list.value = id;
        list.dispatchEvent(new win.Event("change", { bubbles: true }));
        await wait();
      };
      await choose(catalogID);
      if (String(input.value) !== requestID || list.value !== catalogID)
        throw Error("Invalid model mapping");
      for (const [width, height] of windows) {
        stage = "settings " + width;
        probe.style.width = width + "px";
        probe.style.height = height + "px";
        await wait();
        alias.scrollIntoView({ block: "center", inline: "nearest" });
        await wait();
        const controls = el(".zaichat-model-controls");
        checkAlias(alias, controls);
        assertFits(controls, probe, "preferences");
        assertFits(input, controls, "request ID");
        assertFits(list, controls, "catalog");
        if (controls.scrollWidth > controls.clientWidth + 2)
          throw Error("Preferences row overflows");
        if (width === 320 || width === 640)
          await captureUI(probe, "beta59-model-settings-" + width);
      }
      stage = "fallback";
      await click(toggle);
      if (String(input.value) !== catalogID) throw Error("Cannot restore prefixed ID");
      await click(toggle);
      if (String(input.value) !== requestID)
        throw Error("Cannot restore the suggested ID");
      await choose(otherID);
      if (String(input.value) !== otherID || !alias.hidden || requests !== 1)
        throw Error("Unrelated model altered or an extra request occurred");
    } catch (error) {
      throw {
        message: "Model preferences failed at " + stage,
        actual: String(error),
        expected: "Explicit selection only and no overflow",
      };
    } finally {
      setPref("modelProfiles", previous);
      probe.remove();
    }
  });
});
