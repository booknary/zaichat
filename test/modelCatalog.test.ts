import { afterEach, expect, it, vi } from "vitest";
import {
  catalogAlternative,
  catalogRequestID,
  fetchModelCatalog,
} from "../src/agent/modelCatalog";
import { OpenAICompatibleProvider } from "../src/agent/modelProvider";
import { probeProviderCapabilities } from "../src/agent/providerProbe";
import {
  normalizeModelProfile,
  readModelProfiles,
  writeModelProfiles,
} from "../src/utils/prefs";

const bailian = { baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1" };
const prefixed = "vanchin/example-model-1";
const bare = "example-model-1";

afterEach(() => vi.unstubAllGlobals());

it("keeps distinct raw IDs in the provider catalog, even for matching aliases", async () => {
  const ids = [prefixed, bare, prefixed, "owner/" + bare];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: ids.map((id) => ({ id })),
          }),
        ),
    ),
  );
  const models = await fetchModelCatalog(bailian.baseURL, "");
  expect(models).toEqual([bare, "owner/" + bare, prefixed]);
  expect(catalogRequestID(bailian, prefixed)).toBe(bare);
  expect(catalogAlternative(bailian, prefixed, bare)).toEqual({
    id: prefixed,
    label: "Use catalog ID",
  });
  expect(catalogAlternative(bailian, prefixed, prefixed)).toEqual({
    id: bare,
    label: "Use suggested ID",
  });
  expect(catalogAlternative(bailian, prefixed, "other")).toBeUndefined();
  expect(catalogAlternative(bailian, bare, bare)).toBeUndefined();
});

it("limits suggestions to Bailian's exact single-prefix catalog format", () => {
  const other = { baseURL: "https://other.example/v1" };
  for (const id of [
    "owner/example-model-1",
    "vanchin/",
    "vanchin/owner/name",
    "name/vanchin/test",
    "vanchin/ bad",
    "Vanchin/token",
  ]) {
    expect(catalogRequestID(bailian, id)).toBe(id);
  }
  expect(catalogRequestID(other, prefixed)).toBe(prefixed);
  expect(catalogRequestID({ ...bailian, provider: "custom" }, prefixed)).toBe(prefixed);
  expect(catalogRequestID({ ...other, provider: "bailian" }, prefixed)).toBe(bare);
  expect(
    catalogRequestID(
      { baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1" },
      prefixed,
    ),
  ).toBe(bare);
  expect(
    catalogRequestID(
      { baseURL: "https://dashscope.aliyuncs.com.other.example" },
      prefixed,
    ),
  ).toBe(prefixed);
});

it.each([catalogRequestID(bailian, prefixed), prefixed, "custom/deployment"])(
  "saves and sends the confirmed ID %s unchanged in probes and chat",
  async (model) => {
    const entries = new Map<string, unknown>();
    vi.stubGlobal("Zotero", {
      Prefs: {
        get: (key: string) => entries.get(key),
        set: (key: string, value: unknown) => entries.set(key, value),
      },
    });
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        sent.push(body.model);
        const message =
          body.tools?.length &&
          !body.messages.some((m: { role: string }) => m.role === "tool")
            ? {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "echo-1",
                    type: "function",
                    function: {
                      name: "diagnostic_echo",
                      arguments: JSON.stringify({ value: "probe" }),
                    },
                  },
                ],
              }
            : { role: "assistant", content: "OK" };
        return new Response(
          JSON.stringify({
            choices: [
              { message, finish_reason: message.tool_calls ? "tool_calls" : "stop" },
            ],
          }),
        );
      }),
    );
    const selected = normalizeModelProfile({
      ...bailian,
      id: "catalog",
      model,
      protocol: "native-tools",
      streaming: false,
    })!;
    writeModelProfiles([selected]);
    const saved = readModelProfiles()[0];
    expect(saved.model).toBe(model);
    const checks = await probeProviderCapabilities(saved);
    expect(checks.some((c) => c.status === "PASS")).toBe(true);
    expect(checks.some((c) => c.status === "FAIL")).toBe(false);
    const probeCount = sent.length;
    expect(probeCount).toBeGreaterThan(1);
    await new OpenAICompatibleProvider().complete(
      saved,
      [{ role: "user", content: "Hello" }],
      [],
      new AbortController().signal,
    );
    expect(sent).toEqual(Array(probeCount + 1).fill(model));
  },
);

it("never retries a rejected model with an unconfirmed alias", async () => {
  const fetcher = vi.fn(
    async () =>
      new Response(JSON.stringify({ error: { code: "model_not_found" } }), {
        status: 404,
      }),
  );
  vi.stubGlobal("fetch", fetcher);
  const saved = normalizeModelProfile({
    ...bailian,
    id: "manual",
    model: prefixed,
    streaming: false,
  })!;
  await expect(
    new OpenAICompatibleProvider().complete(
      saved,
      [],
      [],
      new AbortController().signal,
    ),
  ).rejects.toThrow("404");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
