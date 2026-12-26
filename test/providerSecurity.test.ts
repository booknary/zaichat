import { afterEach, expect, it, vi } from "vitest";
import { fetchModelCatalog } from "../src/agent/modelCatalog";
import { endpointError, originError } from "../src/agent/modelEndpoint";
import { OpenAICompatibleProvider } from "../src/agent/modelProvider";
import { probeProviderCapabilities } from "../src/agent/providerProbe";
import {
  normalizeModelProfile,
  readModelProfiles,
  readEditableModelProfiles,
  readDefaultModelProfile,
  writeModelProfiles,
  setPref,
} from "../src/utils/prefs";

const legacy = {
  id: "first",
  baseURL: "https://first.example/v1",
  model: "demo",
  apiKey: "synthetic-test-value",
  streaming: false,
};
const profile = normalizeModelProfile(legacy)!;
const complete = (value = profile) =>
  new OpenAICompatibleProvider().complete(value, [], [], new AbortController().signal);

afterEach(() => vi.unstubAllGlobals());

it.each([
  "http://remote.example/v1",
  "https://user:pass@first.example/v1",
  "https://@first.example/v1",
  "https://first.example/v1?param=value",
  "https://first.example/v1#part",
  "https://first.example/v1?",
  "https://first.example/v1#",
  "http://localhost.example/v1",
  "https://first.example\\@other.example",
  "https://first.example\n.invalid",
])("blocks unsafe endpoints before all model operations (%s)", async (baseURL) => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const invalid = { ...profile, baseURL };
  expect(normalizeModelProfile(invalid)).toBeUndefined();
  await expect(fetchModelCatalog(baseURL, profile.apiKey)).rejects.toThrow(
    endpointError,
  );
  await expect(complete(invalid)).rejects.toThrow(endpointError);
  const checks = await probeProviderCapabilities(invalid);
  expect(checks[0]).toMatchObject({ status: "FAIL", detail: endpointError });
  expect(fetcher).not.toHaveBeenCalled();
});

it("binds existing credentials to the origin, including scheme and port", async () => {
  expect(profile.apiKeyOrigin).toBe("https://first.example");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const local = normalizeModelProfile({ ...legacy, baseURL: "https://localhost" })!;
  for (const baseURL of [
    "https://localhost:4567",
    "http://localhost",
    "https://other.example",
  ]) {
    const moved = { ...local, baseURL };
    expect(normalizeModelProfile(moved)).toBeUndefined();
    await expect(complete(moved)).rejects.toThrow(originError);
    await expect(
      fetchModelCatalog(baseURL, moved.apiKey, moved.apiKeyOrigin),
    ).rejects.toThrow(originError);
  }
  expect(fetcher).not.toHaveBeenCalled();
  const next = normalizeModelProfile({
    ...profile,
    baseURL: "https://FIRST.example:443/v2/",
  });
  expect(next?.baseURL).toBe("https://first.example/v2");
  expect(next?.apiKey).toBe(profile.apiKey);
});

it("preserves blocked profiles for repair without sending to a different default", () => {
  const data = new Map<string, unknown>();
  vi.stubGlobal("Zotero", {
    Prefs: {
      get: (k: string) => data.get(k),
      set: (k: string, v: unknown) => data.set(k, v),
    },
  });
  const moved = { ...profile, baseURL: "https://other.example" };
  const other = { ...legacy, id: "second", baseURL: "https://second.example" };
  setPref("modelProfiles", JSON.stringify([moved, other]));
  setPref("defaultModelProfileID", moved.id);
  expect(readDefaultModelProfile()).toBeUndefined();
  expect(readModelProfiles().map((p) => p.id)).toEqual([other.id]);
  const editable = readEditableModelProfiles()[0];
  expect(editable).toMatchObject({
    id: moved.id,
    model: moved.model,
    apiKey: "",
    baseURL: "",
  });
  writeModelProfiles(readModelProfiles());
  expect(readEditableModelProfiles()).toHaveLength(2);
  expect(readDefaultModelProfile()).toBeUndefined();
  writeModelProfiles([...readModelProfiles(), { ...editable, baseURL: moved.baseURL }]);
  expect(readModelProfiles()).toHaveLength(2);
  expect(readDefaultModelProfile()).toMatchObject({ id: moved.id, apiKey: "" });
  expect(() => writeModelProfiles([moved])).toThrow("未保存");
});

it("forgets protocol decisions for a changed credential without resetting unrelated profiles", () => {
  const data = new Map<string, unknown>();
  const clearCapability = vi.fn();
  vi.stubGlobal("Zotero", {
    Prefs: {
      get: (k: string) => data.get(k),
      set: (k: string, v: unknown) => data.set(k, v),
    },
    ZaiChat: { data: { manager: { clearCapability, settingsChanged: vi.fn() } } },
  });
  const other = { ...profile, id: "unchanged" };
  writeModelProfiles([profile, other]);
  writeModelProfiles([{ ...profile, displayName: "renamed" }, other]);
  expect(clearCapability).not.toHaveBeenCalled();
  writeModelProfiles([{ ...profile, apiKey: "" }, other]);
  expect(clearCapability.mock.calls).toEqual([[profile.id]]);
});

it("disables redirects and ambient cookies on all requests, allowing local keyless HTTP", async () => {
  const local = normalizeModelProfile({
    ...legacy,
    baseURL: "http://[::1]:11434/v1",
    apiKey: "",
  })!;
  const fetcher = vi.fn(async () => new Response("{}", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(fetchModelCatalog(local.baseURL, local.apiKey)).rejects.toThrow("403");
  await expect(complete({ ...local, apiStyle: "responses" })).rejects.toThrow("403");
  await expect(complete(local)).rejects.toThrow("403");
  expect(fetcher).toHaveBeenCalledTimes(3);
  for (const call of vi.mocked(fetch).mock.calls) {
    expect(call[1]).toMatchObject({ redirect: "error", credentials: "omit" });
    expect(call[1]?.headers).not.toHaveProperty("Authorization");
  }
});

it("does not copy echoed keys, response bodies or parser exceptions into errors", async () => {
  const echo = "reasoning_effort " + profile.apiKey + " private-data";
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: echo } }), { status: 400 }),
      )
      .mockResolvedValueOnce(new Response(echo))
      .mockRejectedValueOnce(new Error(echo))
      .mockRejectedValueOnce(new Error("获取模型列表失败" + echo)),
  );
  const messages: string[] = [];
  for (const operation of [
    complete,
    complete,
    complete,
    () => fetchModelCatalog(profile.baseURL, profile.apiKey),
  ]) {
    try {
      await operation();
    } catch (error) {
      messages.push((error as Error).message);
    }
  }
  expect(messages).toHaveLength(4);
  expect(messages[0]).toContain("reasoning_effort");
  expect(messages.join(" ")).not.toContain(profile.apiKey);
  expect(messages.join(" ")).not.toContain("private-data");
});
