import { modelConnection } from "./modelEndpoint";
import { detectProvider } from "./providerPresets";
import type { ModelProfile } from "../core/types";

type CatalogProvider = Pick<ModelProfile, "baseURL" | "provider">;

// This is a suggestion for an explicit catalog selection only. Stored IDs and
// manually entered deployment names go to the provider exactly as confirmed.
export function catalogRequestID(provider: CatalogProvider, catalogID: string): string {
  const alias = /^vanchin\/([^/\s]+)$/.exec(catalogID);
  return alias && detectProvider(provider) === "bailian" ? alias[1] : catalogID;
}

export function catalogAlternative(
  provider: CatalogProvider,
  catalogID: string,
  requestID: string,
) {
  const suggested = catalogRequestID(provider, catalogID);
  if (suggested === catalogID) return;
  if (requestID === catalogID) return { id: suggested, label: "Use suggested ID" };
  if (requestID === suggested) return { id: catalogID, label: "Use catalog ID" };
}

/** No credentials or provider error bodies are retained in the catalog. */
export async function fetchModelCatalog(
  baseURL: string,
  apiKey: string,
  apiKeyOrigin?: string,
): Promise<string[]> {
  const connection = modelConnection({ baseURL, apiKey, apiKeyOrigin });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(`${connection.baseURL}/models`, {
      headers: connection.apiKey
        ? { Authorization: `Bearer ${connection.apiKey}` }
        : {},
      redirect: "error",
      credentials: "omit",
      signal: controller.signal,
    });
    if (!response.ok)
      throw new CatalogError(
        `获取模型列表失败（HTTP ${response.status}），可继续手动填写。`,
      );
    const json: any = await response.json();
    if (!Array.isArray(json?.data))
      throw new CatalogError("提供商未返回兼容的模型列表，可手动填写。");
    return [
      ...new Set<string>(
        json.data.flatMap((entry: any) =>
          typeof entry?.id === "string" && entry.id.trim() && entry.id.length <= 256
            ? [entry.id.trim()]
            : [],
        ),
      ),
    ]
      .sort()
      .slice(0, 2000);
  } catch (error) {
    if (controller.signal.aborted) throw new Error("获取模型列表超时，请重试。");
    if (error instanceof CatalogError) throw error;
    throw new Error("无法获取模型列表，请检查地址、网络及密钥；仍可手动填写。");
  } finally {
    clearTimeout(timer);
  }
}

class CatalogError extends Error {}
