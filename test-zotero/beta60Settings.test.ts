import { createMenuTranslator } from "../src/ui/menuLocale";
import { renderPreferences } from "../src/ui/preferences";
import { captureUI } from "./uiCapture";

declare function describe(name: string, suite: () => void): void;
declare function it(
  name: string,
  run: (this: { timeout(ms: number): void }) => Promise<void>,
): void;

describe("Beta 60 settings layout", function () {
  it("keeps profile editing, collapsible sections and actions within the settings pane", async function () {
    this.timeout(40000);
    const host = Zotero as typeof Zotero & { Profile: { dir: string } };
    if (!String(host.Profile.dir).includes(".scaffold"))
      throw Error("Settings layout tests require an isolated profile");
    const win = Zotero.getMainWindow();
    const doc = win.document;
    const panel = doc.createElementNS(
      "http://www.w3.org/1999/xhtml",
      "div",
    ) as HTMLDivElement;
    panel.id = "zaichat-preferences-root";
    panel.className = "zaichat-preferences-root";
    panel.style.cssText =
      "position:fixed;right:8px;top:12px;height:630px;z-index:99999;overflow:auto;background:Canvas;color:CanvasText";
    doc.documentElement!.append(panel);
    const wait = () => Zotero.Promise.delay(50);
    const luminance = (value: string) => {
      const rgb = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/);
      if (!rgb) throw Error("Expected an opaque RGB control color, got " + value);
      const [r, g, b] = rgb.slice(1).map((channel) => {
        const c = Number(channel) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const get = <T extends HTMLElement = HTMLElement>(selector: string) => {
      const field = panel.querySelector<T>(selector);
      if (!field) throw Error("Missing control " + selector);
      return field;
    };
    const fits = (control: HTMLElement, visible = false) => {
      const bounds = panel.getBoundingClientRect();
      const box = control.getBoundingClientRect();
      if (
        !box.width ||
        !box.height ||
        box.left < bounds.left - 1 ||
        box.right > bounds.right + 1 ||
        (visible && (box.bottom > bounds.bottom + 1 || box.top < bounds.top - 1))
      )
        throw Error(
          "Control outside settings panel " +
            (control.id || control.className || control.tagName),
        );
    };
    let stage = "setup";
    let attempts = 0;
    const rejectNetwork = () => {
      attempts++;
      throw Error("Connection tasks must be explicit");
    };
    try {
      for (const [width, locale] of [
        [320, "en-US"],
        [380, "zh-CN"],
        [480, "en-US"],
        [640, "zh-CN"],
        [820, "en-US"],
      ] as const) {
        stage = locale + " " + width;
        panel.style.width = width + "px";
        panel.style.colorScheme = width === 480 || width === 820 ? "dark" : "light";
        panel.style.fontSize = width === 480 ? "16px" : "14px";
        const t = createMenuTranslator(locale);
        renderPreferences(win, "new", {
          translate: t,
          catalog: rejectNetwork,
          probe: rejectNetwork,
        });
        const model = get<HTMLInputElement>("#zaichat-pref-model");
        const key = get<HTMLInputElement>("#zaichat-pref-key");
        const save = get<HTMLButtonElement>("#zaichat-pref-save");
        const test = get<HTMLButtonElement>("#zaichat-pref-test");
        for (const control of [
          test,
          model,
          key,
          get("#zaichat-pref-add-profile"),
          get("#zaichat-pref-fetch-models"),
        ]) {
          const style = win.getComputedStyle(control);
          if (!style) throw Error("Missing computed style on " + control.id);
          const fg = luminance(style.color),
            bg = luminance(style.backgroundColor);
          if ((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05) < 4.5)
            throw Error("Insufficient contrast on " + control.id);
        }
        // Never capture filesystem paths from the live local index status.
        const semantic = get(".zaichat-semantic-settings");
        semantic.style.visibility = "hidden";
        const sections = Array.from(
          panel.querySelectorAll(".zaichat-pref-sections details"),
        ) as HTMLDetailsElement[];
        if (
          sections.length !== 3 ||
          sections.some((s) => s.open) ||
          key.value ||
          key.type !== "password"
        )
          throw Error("Unexpected initial section or credential state");
        if (
          !get('label[for="zaichat-pref-model"]').textContent?.includes(
            t("Request model ID"),
          )
        )
          throw Error("The model label is not bound to the editable ID");
        model.value = "demo-" + "LongModelName".repeat(8);
        model.dispatchEvent(new win.Event("input", { bubbles: true }));
        if (get(".zaichat-save-notice").textContent !== t("Unsaved changes"))
          throw Error("Edit feedback is missing");
        panel.scrollTop = 0;
        await wait();
        for (const field of panel.querySelectorAll<HTMLElement>(
          ".zaichat-profile-actions > *, .zaichat-preferences-root > .zaichat-pref-grid > *, .zaichat-pref-sections summary",
        ))
          fits(field);
        if (width !== 480)
          await captureUI(panel, "beta60-settings-" + locale + "-" + width);
        for (const section of sections) {
          stage = locale + " " + width + " " + section.id;
          const summary = section.querySelector("summary")!;
          summary.click();
          await wait();
          if (!section.open) throw Error("Section did not open");
          for (const field of section.querySelectorAll<HTMLElement>(
            "label,input,select,textarea",
          ))
            fits(field);
          if (panel.scrollWidth > panel.clientWidth + 2)
            throw Error("Open section introduced horizontal overflow");
          if (section === sections[0] && (width === 380 || width === 820)) {
            section.scrollIntoView({ block: "center", inline: "nearest" });
            await wait();
            await captureUI(panel, "beta60-settings-protocol-" + locale + "-" + width);
          }
          summary.click();
          if (section.open) throw Error("Section did not close");
        }
        stage = locale + " " + width + " actions";
        if (save.disabled || test.disabled || !model.value.endsWith("LongModelName"))
          throw Error("Controls or edited values changed on collapse");
        for (const button of [save, test]) {
          button.focus();
          button.scrollIntoView({ block: "center", inline: "nearest" });
          await wait();
          fits(button, true);
          if (doc.activeElement !== button)
            throw Error("Action is not keyboard accessible");
        }
        const a = save.getBoundingClientRect(),
          b = test.getBoundingClientRect();
        if (
          Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
          Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1
        )
          throw Error("Save and test buttons overlap");
        if (panel.scrollWidth > panel.clientWidth + 2)
          throw Error("Collapsed form overflows");
        semantic.style.visibility = "";
        const deployment = get<HTMLDetailsElement>("#zaichat-pref-section-deployment");
        deployment.querySelector("summary")!.click();
        await wait();
        fits(get("#zaichat-semantic-model"));
        fits(get("#zaichat-semantic-install"));
        if (panel.scrollWidth > panel.clientWidth + 2)
          throw Error("Local model section overflows");
      }
      if (attempts) throw Error("Rendering preferences triggered a remote operation");
    } catch (error) {
      throw {
        message: "Settings layout failed at " + stage,
        expected: "Reachable responsive controls",
        actual: String(error),
      };
    } finally {
      panel.remove();
    }
  });
});
