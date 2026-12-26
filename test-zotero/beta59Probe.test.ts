import type {
  probeProviderCapabilities,
  ProviderProbeCheck,
} from "../src/agent/providerProbe";
import { hostMenuText } from "../src/host/uiLocale";
import { renderPreferences } from "../src/ui/preferences";
import { captureUI } from "./uiCapture";

declare function describe(name: string, suite: () => void): void;
declare function it(
  name: string,
  run: (this: { timeout(ms: number): void }) => Promise<void>,
): void;

describe("Beta 59 connection test UI", function () {
  it("shows independent progress and results, cancels on demand and ignores stale replies", async function () {
    this.timeout(30000);
    const host = Zotero as typeof Zotero & { Profile: { dir: string } };
    if (!String(host.Profile.dir).includes(".scaffold"))
      throw Error("Connection test UI requires an isolated profile");
    const win = Zotero.getMainWindow();
    const panel = win.document.createElementNS(
      "http://www.w3.org/1999/xhtml",
      "div",
    ) as HTMLDivElement;
    panel.id = "zaichat-preferences-root";
    panel.className = "zaichat-preferences-root";
    panel.style.cssText =
      "position:fixed;right:10px;top:15px;width:320px;height:600px;z-index:99999;overflow:auto;background:Canvas";
    win.document.documentElement!.append(panel);
    const local = "http://127.0.0.1:9999/v1";
    const modelID = "demo-" + "LongLocalIdentifier".repeat(5);
    const detail = "SyntheticToolError" + "MissingArgument".repeat(8);
    const finished: ProviderProbeCheck[] = [
      { name: "API", status: "PASS" },
      { name: "Tool calls", status: "FAIL", detail },
      { name: "Tool round-trip", status: "SKIP", detail: "Initial tool call failed" },
    ];
    const calls: {
      signal?: AbortSignal;
      model: string;
      resolve: (checks: ProviderProbeCheck[]) => void;
    }[] = [];
    const fakeProbe: typeof probeProviderCapabilities = (profile, options = {}) => {
      if (profile.apiKey || profile.baseURL !== local)
        throw Error("Unexpected service configuration");
      options.onProgress?.("Tool calls", [finished[0]]);
      return new Promise((resolve) =>
        calls.push({ signal: options.signal, model: profile.model, resolve }),
      );
    };
    let attempted = false;
    const blockFetch = () => {
      attempted = true;
      throw Error("Unexpected network request");
    };
    const wait = () => Zotero.Promise.delay(65);
    const t = hostMenuText();
    let stage = "setup";
    try {
      renderPreferences(win, "new", { probe: fakeProbe, catalog: blockFetch });
      const input = (id: string, value: string) => {
        const control = panel.querySelector("#zaichat-pref-" + id) as HTMLInputElement;
        control.value = value;
        control.dispatchEvent(new win.Event("input", { bubbles: true }));
      };
      input("base-url", local);
      input("model", modelID);
      const status = panel.querySelector(".zaichat-pref-test-status") as HTMLElement;
      const button = panel.querySelector("#zaichat-pref-test") as HTMLButtonElement;
      const text = () => status.textContent || "";
      const click = async () => {
        button.click();
        await wait();
      };
      const layout = async (width: number, phase: string) => {
        stage = phase + " at " + width;
        panel.style.width = width + "px";
        await wait();
        status.scrollIntoView({ block: "center", inline: "nearest" });
        await wait();
        const outer = panel.getBoundingClientRect();
        const card = status.getBoundingClientRect();
        if (card.top < outer.top - 1 || card.bottom > outer.bottom + 1)
          throw Error("The results are not fully visible in the screenshot");
        const rows = Array.from(
          status.querySelectorAll(".zaichat-probe-row"),
        ) as HTMLElement[];
        for (const row of [status, button, ...rows]) {
          const box = row.getBoundingClientRect();
          if (
            !box.width ||
            !box.height ||
            box.left < outer.left - 1 ||
            box.right > outer.right + 1 ||
            row.scrollWidth > row.clientWidth + 2
          )
            throw Error(
              "Overflow in " +
                row.className +
                " " +
                row.scrollWidth +
                "/" +
                row.clientWidth,
            );
          const badge = row.querySelector("strong[data-status]");
          const content = row.querySelector("span");
          if (row.classList.contains("zaichat-probe-row") && badge && content) {
            const a = badge.getBoundingClientRect(),
              b = content.getBoundingClientRect();
            if (
              Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1
            )
              throw Error("Test status overlaps the details");
          }
        }
        if (width === 320 || width === 640 || width === 820)
          await captureUI(panel, "beta59-model-probe-" + phase + "-" + width);
      };
      stage = "progress";
      await click();
      if (
        calls[0]?.model !== modelID ||
        !text().includes(t("Testing…")) ||
        !text().includes(t("Tool calls")) ||
        button.textContent !== t("Cancel test") ||
        button.disabled
      )
        throw Error("Live step, cancel button or local model missing");
      await layout(320, "progress");
      calls[0].resolve(finished);
      await wait();
      stage = "results";
      const labels = Array.from(
        status.querySelectorAll("strong[data-status]"),
      ) as HTMLElement[];
      const badges = labels.map((el) => el.getAttribute("data-status")?.toUpperCase());
      if (badges.join(",") !== "PASS,FAIL,SKIP" || !text().includes(detail))
        throw Error("Unexpected probe outcomes " + badges.join(","));
      for (const width of [320, 380, 480, 640, 820]) await layout(width, "results");
      stage = "invalidate displayed results";
      input("model", "replacement");
      if (text().includes(detail) || status.querySelector(".zaichat-probe-row"))
        throw Error("Old results remain after editing the model");
      stage = "cancel";
      await click();
      await click();
      if (!calls[1]?.signal?.aborted)
        throw Error("Second click did not cancel the probe");
      calls[1].resolve(finished);
      await wait();
      if (
        !text().includes(t("Test cancelled.")) ||
        text().includes(detail) ||
        button.disabled
      )
        throw Error("Late reply replaced cancellation");
      stage = "invalidate running test";
      await click();
      if (calls[2]?.model !== "replacement") throw Error("Latest model was not used");
      input("model", "changed-during-test");
      calls[2].resolve(finished);
      await wait();
      if (
        text().includes(detail) ||
        status.querySelector(".zaichat-probe-row") ||
        button.disabled
      )
        throw Error("Obsolete reply reached the new model settings");
      if (attempted || calls.length !== 3) throw Error("Unexpected probe request");
    } catch (error) {
      throw {
        message: "Connection test UI failed at " + stage,
        expected: "Responsive local progress, results and cancellation",
        actual: String(error),
      };
    } finally {
      panel.remove();
    }
  });
});
