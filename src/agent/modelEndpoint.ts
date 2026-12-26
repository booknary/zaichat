import type { ModelProfile } from "../core/types";

export const endpointError =
  "Use HTTPS or local HTTP without credentials, query parameters or fragments.";
export const originError =
  "The API address changed. Re-enter the key for this service.";

export function parseModelEndpoint(value: string): URL | undefined {
  const input = value.trim();
  // URL silently removes empty credentials and normalizes backslashes and tabs.
  if (
    !/^https?:\/\/[^/]/i.test(input) ||
    /^https?:\/\/[^/]*@/i.test(input) ||
    /[\\?#\s]/.test(input)
  )
    return undefined;
  try {
    const url = new URL(input);
    if (url.username || url.password || url.search || url.hash) return undefined;
    if (url.protocol === "https:" || (url.protocol === "http:" && isLocalURL(url)))
      return url;
  } catch {
    // Do not pass URL parser errors containing user input to the UI.
  }
  return undefined;
}

export function isLocalURL(url: URL): boolean {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
}

type ModelConnection = Pick<ModelProfile, "baseURL" | "apiKey" | "apiKeyOrigin">;

export function modelConnection(value: ModelConnection): ModelConnection {
  const url = parseModelEndpoint(value.baseURL);
  if (!url) throw new Error(endpointError);
  const apiKey = String(value.apiKey || "").trim();
  if (apiKey && value.apiKeyOrigin !== undefined && value.apiKeyOrigin !== url.origin)
    throw new Error(originError);
  return {
    baseURL: url.href.replace(/\/+$/, ""),
    apiKey,
    // Existing profiles predate origin binding. Bind them on the next save.
    apiKeyOrigin: apiKey ? url.origin : undefined,
  };
}
