import { config } from "../../package.json";
import { ModelProfile } from "../core/types";
import { modelConnection, parseModelEndpoint } from "../agent/modelEndpoint";
import {
  isOfficialDeepSeekV4Profile,
  resolveProviderCapabilities,
} from "../agent/providerCapabilities";

type PluginPrefsMap = _ZoteroTypes.Prefs["PluginPrefsMap"];

export function getPref<K extends keyof PluginPrefsMap>(key: K): PluginPrefsMap[K] {
  return Zotero.Prefs.get(`${config.prefsPrefix}.${key}`, true) as PluginPrefsMap[K];
}

export function setPref<K extends keyof PluginPrefsMap>(
  key: K,
  value: PluginPrefsMap[K],
): void {
  Zotero.Prefs.set(`${config.prefsPrefix}.${key}`, value, true);
}

function storedProfiles(): unknown[] {
  try {
    const parsed = JSON.parse(String(getPref("modelProfiles") || "[]"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function readModelProfiles(): ModelProfile[] {
  return storedProfiles().map(normalizeModelProfile).filter(Boolean) as ModelProfile[];
}

export function readEditableModelProfiles(): ModelProfile[] {
  return storedProfiles().flatMap((value) => profileFields(value, true) || []);
}

export function readDefaultModelProfile(): ModelProfile | undefined {
  const id = getPref("defaultModelProfileID");
  const profiles = readModelProfiles();
  // Never reroute a blocked default profile's conversations to a different host.
  return id ? profiles.find((profile) => profile.id === id) : profiles[0];
}

export function writeModelProfiles(profiles: ModelProfile[]): void {
  const previous = readModelProfiles();
  const normalized = profiles.map(normalizeModelProfile);
  if (normalized.some((entry) => !entry))
    throw new Error(
      "模型配置未保存：请检查模型名称和 API 地址（远程地址必须使用 HTTPS）。",
    );
  // Keep blocked legacy profiles intact until explicitly repaired in settings.
  const blocked = storedProfiles().filter((value) => {
    if (normalizeModelProfile(value)) return false;
    const editable = profileFields(value, true);
    return editable && !normalized.some((entry) => entry?.id === editable.id);
  });
  const serialized = JSON.stringify([...normalized, ...blocked]);
  setPref("modelProfiles", serialized);
  if (String(getPref("modelProfiles")) !== serialized)
    throw new Error("模型配置保存校验失败，请重试。");
  const manager = (Zotero as any).ZaiChat?.data?.manager;
  for (const old of previous) {
    const saved = normalized.find((item) => item?.id === old.id);
    // The in-memory protocol signature intentionally contains no credentials.
    if (!saved || saved.apiKey !== old.apiKey || saved.protocol !== old.protocol)
      manager?.clearCapability?.(old.id);
  }
  manager?.settingsChanged(normalized);
}

export function normalizeModelProfile(value: any): ModelProfile | undefined {
  return profileFields(value, false);
}

function profileFields(value: any, editable: boolean): ModelProfile | undefined {
  if (!value || typeof value !== "object") return undefined;
  const model = String(value.model || "").trim();
  const id = String(value.id || "").trim();
  if (!id || !model) return undefined;
  let connection;
  try {
    connection = modelConnection({
      baseURL: String(value.baseURL || ""),
      apiKey: String(value.apiKey || ""),
      apiKeyOrigin: value.apiKeyOrigin,
    });
  } catch {
    if (!editable) return undefined;
    connection = { baseURL: "", apiKey: "" };
  }
  const protocol = ["auto", "native-tools", "json-actions"].includes(value.protocol)
    ? value.protocol
    : "auto";
  const reasoningMode = [
    "auto",
    "default",
    "thinking",
    "enable-thinking",
    "reasoning-effort",
  ].includes(value.reasoningMode)
    ? value.reasoningMode
    : "auto";
  const provider = ["auto", "custom", "deepseek", "bailian", "ark", "openai"].includes(
    value.provider,
  )
    ? value.provider
    : "auto";
  const apiStyle = ["auto", "chat-completions", "responses"].includes(value.apiStyle)
    ? value.apiStyle
    : "auto";
  const capabilities = resolveProviderCapabilities({
    baseURL: connection.baseURL,
    model,
    reasoningMode,
    provider,
  });
  // Preserve the saved choice when no effort parameter is being sent.
  const allowedEfforts = capabilities.reasoningEffortValues.length
    ? capabilities.reasoningEffortValues
    : ["low", "medium", "high", "max"];
  const requestedEffort = String(value.reasoningEffort || "medium");
  const reasoningEffort = allowedEfforts.includes(requestedEffort as any)
    ? (requestedEffort as ModelProfile["reasoningEffort"])
    : capabilities.reasoningEffortValues.includes("high")
      ? "high"
      : capabilities.reasoningEffortValues[0] || "medium";
  return {
    id,
    displayName: String(value.displayName || model).trim() || model,
    ...connection,
    provider,
    apiStyle,
    model,
    protocol,
    streaming: value.streaming !== false,
    reasoningMode,
    reasoningEnabled: Boolean(value.reasoningEnabled),
    reasoningEffort,
    timeoutMs: clampNumber(value.timeoutMs, 5000, 600000, 45000),
    contextBudgetChars: clampNumber(value.contextBudgetChars, 10000, 500000, 100000),
    evidenceBudgetChars: clampNumber(value.evidenceBudgetChars, 5000, 300000, 60000),
  };
}

export function isDeepSeekProfile(value: {
  baseURL?: string;
  model?: string;
}): boolean {
  return isOfficialDeepSeekV4Profile(value);
}

export function isAllowedBaseURL(value: string): boolean {
  return Boolean(parseModelEndpoint(value));
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.max(min, Math.min(max, Math.round(number)))
    : fallback;
}
