import { resolveAPIStyle, detectProvider } from "./providerPresets";
import { modelConnection } from "./modelEndpoint";
import {
  responsesRequest,
  readResponses,
  responsesAsChat,
  readEventStream,
} from "./responsesProtocol";
import { ModelProfile, ToolCall } from "../core/types";
import { parseTokenUsage, TokenUsage } from "./tokenUsage";
import {
  AgentStage,
  resolveProviderCapabilities,
  stageModelOptions,
} from "./providerCapabilities";

export type ProviderMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  reasoning_content?: string;
  tool_call_id?: string;
  tool_calls?: any[];
  protocolRequired?: boolean;
  responseItems?: any[];
};
export type ProviderResponse = {
  usage?: TokenUsage;
  text: string;
  reasoningContent: string;
  toolCalls: ToolCall[];
  assistantMessage: ProviderMessage;
  finishReason?: string;
  protocol: "native-tools" | "json-actions";
};

export interface ProviderRequestOptions {
  stage?: AgentStage;
  onReasoningDelta?: (text: string) => void;
  maxTokens?: number;
  onRequestStatus?: (status: { phase: string; attempt: number; stage: string }) => void;
}

export class ModelProviderError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "unsupported-tools"
      | "unsupported-stream"
      | "http"
      | "network"
      | "timeout"
      | "invalid-response",
    public readonly status?: number,
    public readonly responseStarted = false,
  ) {
    super(message);
  }
}

function protocolSignature(profile: ModelProfile) {
  return JSON.stringify([
    profile.baseURL,
    profile.model,
    profile.provider || "auto",
    profile.apiStyle || "auto",
    profile.streaming,
    profile.reasoningMode || "auto",
    profile.reasoningEnabled,
    profile.reasoningEffort,
  ]);
}

export class OpenAICompatibleProvider {
  private capability = new Map<
    string,
    { signature: string; protocol?: ProviderResponse["protocol"] }
  >();

  clearCapability(profileID: string): void {
    this.capability.delete(profileID);
  }

  getCachedProtocol(profile: ModelProfile): ProviderResponse["protocol"] | undefined {
    const slot = this.capability.get(profile.id);
    if (!slot || profile.protocol !== "auto") return undefined;
    try {
      return slot.signature ===
        protocolSignature({ ...profile, ...modelConnection(profile) })
        ? slot.protocol
        : undefined;
    } catch {
      // Settings may display an incomplete draft. Sending still validates the endpoint.
      return undefined;
    }
  }

  async complete(
    profile: ModelProfile,
    messages: ProviderMessage[],
    tools: any[],
    signal: AbortSignal,
    onDelta?: (text: string) => void,
    options: ProviderRequestOptions = {},
  ): Promise<ProviderResponse> {
    profile = { ...profile, ...modelConnection(profile) };
    const signature = protocolSignature(profile);
    let slot = this.capability.get(profile.id);
    if (profile.protocol === "auto" && slot?.signature !== signature) {
      // A late response must not repopulate a cleared or replaced profile.
      slot = { signature };
      this.capability.set(profile.id, slot);
    }
    const protocol =
      profile.protocol === "auto" ? slot?.protocol || "native-tools" : profile.protocol;
    try {
      const response = await this.requestWithRetry(
        profile,
        messages,
        tools,
        protocol,
        signal,
        onDelta,
        options,
      );
      if (profile.protocol === "auto" && slot && tools.length)
        slot.protocol = response.protocol;
      return response;
    } catch (error) {
      if (
        profile.protocol === "auto" &&
        tools.length &&
        protocol === "native-tools" &&
        error instanceof ModelProviderError &&
        error.code === "unsupported-tools"
      ) {
        const response = await this.requestWithRetry(
          profile,
          messages,
          tools,
          "json-actions",
          signal,
          onDelta,
          options,
        );
        if (slot) slot.protocol = response.protocol;
        return response;
      }
      throw error;
    }
  }

  private async requestWithRetry(
    profile: ModelProfile,
    messages: ProviderMessage[],
    tools: any[],
    protocol: "native-tools" | "json-actions",
    signal: AbortSignal,
    onDelta?: (text: string) => void,
    options: ProviderRequestOptions = {},
  ): Promise<ProviderResponse> {
    let lastError: unknown;
    let requestProfile = profile;
    let requestMessages = messages;
    let requestOnDelta = onDelta;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) throw signal.reason || new Error("Model request cancelled");
      options.onRequestStatus?.({
        phase: "started",
        attempt: attempt + 1,
        stage: options.stage || "tool-routing",
      });
      try {
        return await this.request(
          requestProfile,
          requestMessages,
          tools,
          protocol,
          signal,
          requestOnDelta,
          options,
        );
      } catch (error) {
        if (signal.aborted) throw signal.reason || error;
        lastError = error;
        if (
          attempt === 0 &&
          protocol === "native-tools" &&
          tools.length &&
          error instanceof ModelProviderError &&
          error.code === "invalid-response" &&
          error.message === "Invalid tool arguments"
        ) {
          requestProfile = { ...profile, streaming: false };
          requestOnDelta = undefined;
          requestMessages = [
            ...messages,
            {
              role: "system",
              content:
                "The previous streamed function.arguments value was not a complete JSON object. Retry the same decision once using exactly one native tool call with a complete, strictly valid JSON arguments object. Do not wrap it in Markdown or emit narrative text.",
            },
          ];
          continue;
        }
        const retriable =
          error instanceof ModelProviderError &&
          (error.code === "network" ||
            error.code === "timeout" ||
            (error.code === "http" &&
              (error.status === 429 || Boolean(error.status && error.status >= 500))));
        if (
          !retriable ||
          (error instanceof ModelProviderError && error.responseStarted)
        )
          throw error;
        if (attempt === 0)
          options.onRequestStatus?.({
            phase: "retrying",
            attempt: 2,
            stage: options.stage || "tool-routing",
          });
      }
    }
    throw lastError;
  }

  private async request(
    profile: ModelProfile,
    messages: ProviderMessage[],
    tools: any[],
    protocol: "native-tools" | "json-actions",
    signal: AbortSignal,
    onDelta?: (text: string) => void,
    options: ProviderRequestOptions = {},
  ): Promise<ProviderResponse> {
    const capabilities = resolveProviderCapabilities(profile);
    const stageOptions = stageModelOptions(profile, options.stage || "tool-routing");
    const preserveEmptyReasoning =
      capabilities.requiresReasoningContentForToolCalls && stageOptions.thinkingEnabled;
    const apiStyle = resolveAPIStyle(profile);
    const requestMessages =
      protocol === "json-actions" ? withJSONProtocol(messages, tools) : messages;
    const body: any = {
      model: profile.model,
      messages:
        apiStyle === "responses"
          ? []
          : wireMessages(
              requestMessages,
              capabilities,
              protocol === "native-tools" && stageOptions.thinkingEnabled,
            ),
      stream: profile.streaming,
    };
    if (options.maxTokens)
      body.max_tokens = Math.max(1, Math.min(2048, options.maxTokens));
    if (
      profile.streaming &&
      ["api.deepseek.com", "api.openai.com"].includes(new URL(profile.baseURL).hostname)
    )
      body.stream_options = { include_usage: true };
    if (protocol === "native-tools" && tools.length) {
      body.tools = tools;
      if (
        capabilities.supportsToolChoice &&
        (!stageOptions.thinkingEnabled || capabilities.supportsToolChoiceInThinking)
      )
        body.tool_choice = "auto";
    }
    if (capabilities.thinkingParameter === "enable-thinking") {
      body.enable_thinking = stageOptions.thinkingEnabled;
    } else if (capabilities.thinkingParameter === "thinking") {
      body.thinking = {
        type: stageOptions.thinkingEnabled ? "enabled" : "disabled",
      };
    }
    if (stageOptions.reasoningEffort)
      body.reasoning_effort = stageOptions.reasoningEffort;
    const requestBody =
      apiStyle === "responses"
        ? responsesRequest(profile, requestMessages, body, protocol)
        : body;
    if (apiStyle === "chat-completions" && detectProvider(profile) === "openai") {
      requestBody.store = false;
      if (body.max_tokens && capabilities.supportsThinking) {
        requestBody.max_completion_tokens = body.max_tokens;
        delete requestBody.max_tokens;
      }
    }
    const controller = new AbortController();
    const timing = requestTimeouts(profile, options.stage || "tool-routing");
    let responseStarted = false;
    let timeoutPhase = "waiting for response";
    let timeout = setTimeout(() => controller.abort("timeout"), timing.initialMs);
    const totalTimeout = setTimeout(() => {
      timeoutPhase = "total duration limit";
      controller.abort("timeout");
    }, timing.totalMs);
    const activity = () => {
      responseStarted = true;
      timeoutPhase = "stream stalled";
      clearTimeout(timeout);
      timeout = setTimeout(() => controller.abort("timeout"), timing.idleMs);
    };
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) abort();
    try {
      const response = await fetch(
        `${profile.baseURL}/${apiStyle === "responses" ? "responses" : "chat/completions"}`,
        {
          method: "POST",
          redirect: "error",
          credentials: "omit",
          headers: {
            "Content-Type": "application/json",
            ...(profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {}),
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const text = await response.text();
        if (
          protocol === "native-tools" &&
          tools.length &&
          isUnsupportedTools(response.status, text)
        )
          throw new ModelProviderError(
            "Endpoint does not support tools",
            "unsupported-tools",
            response.status,
          );
        if (profile.streaming && isUnsupportedStream(response.status, text))
          throw new ModelProviderError(
            "Endpoint does not support streaming",
            "unsupported-stream",
            response.status,
          );
        const detail = providerErrorDetail(text);
        throw new ModelProviderError(
          `Model request failed with HTTP ${response.status}${detail ? `: ${detail}` : ""}`,
          "http",
          response.status,
        );
      }
      // Some gateways accept stream=true but return a single JSON payload.
      const streaming =
        profile.streaming &&
        !/^(?:application|text)\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(
          response.headers?.get?.("content-type") || "",
        );
      if (apiStyle === "responses") {
        const payload = await readResponses(
          response,
          streaming,
          protocol === "native-tools" ? onDelta : undefined,
          activity,
        );
        const parsed = parseJSONResponse(responsesAsChat(payload), protocol, false);
        // Keep opaque reasoning items with their function calls; existing message budgeting counts them.
        if (protocol === "native-tools")
          parsed.assistantMessage.responseItems = payload.output;
        return parsed;
      }
      if (streaming && response.body)
        return await parseSSE(
          response,
          protocol,
          onDelta,
          options.onReasoningDelta,
          activity,
          preserveEmptyReasoning,
        );
      return parseJSONResponse(await response.json(), protocol, preserveEmptyReasoning);
    } catch (error) {
      if (controller.signal.aborted && !signal.aborted)
        throw new ModelProviderError(
          `Model request timed out (${timeoutPhase}; initial ${timing.initialMs / 1000}s, stream idle ${timing.idleMs / 1000}s, total ${timing.totalMs / 1000}s).`,
          "timeout",
          undefined,
          responseStarted,
        );
      if (signal.aborted) throw signal.reason || error;
      if (isNetworkTransportError(error))
        throw new ModelProviderError(
          "Could not reach the model endpoint after a network transport failure",
          "network",
          undefined,
          responseStarted,
        );
      if (error instanceof ModelProviderError) throw error;
      // A parser/transport exception may echo response data or a request header.
      throw new ModelProviderError(
        error instanceof SyntaxError
          ? "The model service returned invalid JSON"
          : "The model request failed. Check the API address, redirects and response format.",
        "invalid-response",
        undefined,
        responseStarted,
      );
    } finally {
      clearTimeout(timeout);
      clearTimeout(totalTimeout);
      signal.removeEventListener("abort", abort);
    }
  }
}

export function requestTimeouts(profile: ModelProfile, stage: AgentStage) {
  const idleMs = Math.max(5000, Math.min(600000, profile.timeoutMs || 45000));
  const thinking =
    profile.reasoningEnabled || stageModelOptions(profile, stage).thinkingEnabled;
  return {
    idleMs,
    initialMs: thinking ? Math.max(180000, idleMs) : idleMs,
    totalMs: Math.max(600000, idleMs * 2),
  };
}

export function describeModelProviderError(error: unknown): string {
  if (!(error instanceof ModelProviderError))
    return error instanceof Error ? error.message : String(error);
  if (error.status === 401)
    return "Authentication failed (HTTP 401). The API key is invalid, expired, truncated, or does not belong to this endpoint.";
  if (error.status === 403)
    return "Access denied (HTTP 403). Check the API key permissions, account access, and selected model.";
  if (error.status === 402)
    return "The model account has insufficient balance or billing access (HTTP 402).";
  if (error.status === 429)
    return "The model service rate limit or quota was exceeded (HTTP 429). Please retry later.";
  if (error.code === "network")
    return "Could not reach the model endpoint after one automatic retry. Check the network, proxy, firewall, or provider status, then retry the message.";
  return error.message;
}

function isNetworkTransportError(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /networkerror|failed to fetch|fetch failed|network request failed/i.test(
      error.message,
    )
  );
}

async function parseSSE(
  response: Response,
  protocol: "native-tools" | "json-actions",
  onDelta?: (text: string) => void,
  onReasoningDelta?: (text: string) => void,
  onActivity?: () => void,
  preserveEmptyReasoning = false,
): Promise<ProviderResponse> {
  let text = "";
  let reasoningContent = "";
  let usage: TokenUsage | undefined;
  let finishReason: string | undefined;
  const toolParts = new Map<
    number,
    { id: string; type: "function"; function: { name: string; arguments: string } }
  >();
  const done = await readEventStream(
    response,
    (chunk) => {
      usage = parseTokenUsage(chunk.usage) || usage;
      const choice = chunk.choices?.[0];
      if (!choice) return;
      const delta = choice.delta || choice.message || {};
      if (delta.function_call) throw invalidCall();
      if (finishReason && (delta.content || delta.tool_calls?.length))
        throw new ModelProviderError(
          "Unexpected data after the final model choice",
          "invalid-response",
        );
      if (typeof delta.content === "string") {
        text += delta.content;
        if (protocol === "native-tools") onDelta?.(delta.content);
      }
      if (typeof delta.reasoning_content === "string") {
        reasoningContent += delta.reasoning_content;
        onReasoningDelta?.(delta.reasoning_content);
      }
      const parts = delta.tool_calls || [];
      if (!Array.isArray(parts)) throw invalidCall();
      for (const part of parts) {
        // Some services omit the index for a single call. Never guess among parallel calls.
        const index =
          part?.index ?? (parts.length === 1 && toolParts.size <= 1 ? 0 : -1);
        if (
          !Number.isSafeInteger(index) ||
          index < 0 ||
          !part ||
          (part.type != null && part.type !== "function")
        )
          throw invalidCall();
        const current = toolParts.get(index) || {
          id: "",
          type: "function" as const,
          function: { name: "", arguments: "" },
        };
        if (part.id) {
          if (current.id && current.id !== part.id) throw invalidCall();
          current.id = part.id;
        }
        const name = part.function?.name;
        if (name) {
          if (typeof name !== "string") throw invalidCall();
          if (name !== current.function.name) current.function.name += name;
        }
        const args = part.function?.arguments;
        if (args != null) {
          if (typeof args === "string") current.function.arguments += args;
          else if (
            typeof args === "object" &&
            !Array.isArray(args) &&
            !current.function.arguments
          )
            current.function.arguments = JSON.stringify(args);
          else throw invalidCall();
        }
        toolParts.set(index, current);
      }
      if (choice.finish_reason) {
        validateFinish(choice.finish_reason);
        finishReason = choice.finish_reason;
      }
    },
    onActivity,
  );
  if (!done && !finishReason && (toolParts.size || protocol === "json-actions"))
    throw new ModelProviderError(
      "Tool stream ended before completion. No action was executed.",
      "invalid-response",
      undefined,
      true,
    );
  const calls = [...toolParts]
    .sort(([a], [b]) => a - b)
    .map(([index, call], position) => {
      if (index !== position) throw invalidCall();
      return call;
    });
  if (!text && !calls.length && !reasoningContent)
    throw new ModelProviderError("Missing model message", "invalid-response");
  return {
    ...parseJSONResponse(
      {
        choices: [
          {
            message: {
              content: text,
              reasoning_content: reasoningContent,
              tool_calls: calls,
            },
            finish_reason: finishReason,
          },
        ],
      },
      protocol,
      preserveEmptyReasoning,
    ),
    usage,
  };
}

function validateFinish(reason?: string) {
  if (reason != null && !["stop", "tool_calls", "function_call"].includes(reason))
    throw new ModelProviderError(
      "Model output was interrupted or limited. No action was executed.",
      "invalid-response",
    );
}

function invalidCall() {
  return new ModelProviderError("Invalid tool call", "invalid-response");
}

function parseJSONResponse(
  json: any,
  protocol: "native-tools" | "json-actions",
  preserveEmptyReasoning = false,
): ProviderResponse {
  const choice = json?.choices?.[0];
  const message = choice?.message;
  if (json?.error || !message)
    throw new ModelProviderError("Missing model message", "invalid-response");
  validateFinish(choice.finish_reason);
  const text = typeof message.content === "string" ? message.content : "";
  const reasoningContent =
    typeof message.reasoning_content === "string" ? message.reasoning_content : "";
  const usage = parseTokenUsage(json.usage);
  const raw = message.tool_calls ?? [];
  if (
    !Array.isArray(raw) ||
    message.function_call ||
    (["tool_calls", "function_call"].includes(choice.finish_reason) && !raw.length)
  )
    throw invalidCall();
  if (protocol === "json-actions") {
    if (raw.length) throw invalidCall();
    return { ...parseJSONAction(text), reasoningContent, usage };
  }
  const calls = raw.map(parseNativeToolCall);
  return {
    usage,
    text,
    reasoningContent,
    toolCalls: calls,
    assistantMessage: {
      role: "assistant",
      content: text,
      ...(reasoningContent || preserveEmptyReasoning
        ? { reasoning_content: reasoningContent }
        : {}),
      ...(calls.length ? { tool_calls: pairedCalls(calls, raw) } : {}),
    },
    finishReason: choice.finish_reason,
    protocol,
  };
}

function parseNativeToolCall(value: any): ToolCall {
  if (
    typeof value?.id !== "string" ||
    !value.id.trim() ||
    typeof value.function?.name !== "string" ||
    !value.function.name.trim() ||
    (value.type != null && value.type !== "function")
  )
    throw invalidCall();
  let args = value.function.arguments;
  if (typeof args === "string") {
    if (!args.trim()) throw invalidCall();
    try {
      args = JSON.parse(args);
    } catch {
      throw new ModelProviderError("Invalid tool arguments", "invalid-response");
    }
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) throw invalidCall();
  return { id: value.id, name: value.function.name, arguments: args };
}

function pairedCalls(calls: ToolCall[], raw?: any[]) {
  if (new Set(calls.map((call) => call.id)).size !== calls.length) throw invalidCall();
  return calls.map((call, index) => ({
    id: call.id,
    type: "function",
    function: {
      name: call.name,
      arguments:
        typeof raw?.[index]?.function?.arguments === "string"
          ? raw[index].function.arguments
          : JSON.stringify(call.arguments),
    },
  }));
}

export function parseJSONAction(text: string): ProviderResponse {
  let parsed: any;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    throw new ModelProviderError(
      "JSON action response was not strict JSON",
      "invalid-response",
    );
  }
  if (parsed?.type === "assistant" && typeof parsed.content === "string")
    return {
      text: parsed.content,
      reasoningContent: "",
      toolCalls: [],
      assistantMessage: { role: "assistant", content: parsed.content },
      protocol: "json-actions",
    };
  if (
    parsed?.type === "tool_calls" &&
    Array.isArray(parsed.tool_calls) &&
    parsed.tool_calls.length
  ) {
    const calls = parsed.tool_calls.map((call: any) =>
      parseNativeToolCall({ id: call?.id ?? `tool-${Math.random()}`, function: call }),
    );
    // The context fitter keeps a tool result only when paired with its assistant call.
    return {
      text: "",
      reasoningContent: "",
      toolCalls: calls,
      assistantMessage: {
        role: "assistant",
        content: "",
        tool_calls: pairedCalls(calls),
      },
      protocol: "json-actions",
    };
  }
  throw new ModelProviderError("Invalid JSON action shape", "invalid-response");
}

function wireMessages(
  messages: ProviderMessage[],
  capabilities: ReturnType<typeof resolveProviderCapabilities>,
  thinkingEnabled: boolean,
): Array<Record<string, unknown>> {
  return messages.map((message) => {
    const wire: Record<string, unknown> = {
      role: message.role,
      content: message.content,
    };
    if (message.tool_call_id) wire.tool_call_id = message.tool_call_id;
    if (message.tool_calls?.length) {
      wire.tool_calls = message.tool_calls;
      if (capabilities.requiresAssistantContentForToolCalls && wire.content == null)
        wire.content = "";
      if (
        thinkingEnabled &&
        capabilities.requiresReasoningContentForToolCalls &&
        typeof message.reasoning_content !== "string"
      )
        throw new ModelProviderError(
          "Thinking tool-call history is missing reasoning_content",
          "invalid-response",
        );
    }
    if (typeof message.reasoning_content === "string")
      wire.reasoning_content = message.reasoning_content;
    return wire;
  });
}
function withJSONProtocol(
  messages: ProviderMessage[],
  tools: any[],
): ProviderMessage[] {
  return [
    {
      role: "system",
      content: `Return exactly one JSON object, with no markdown or extra text. Either {"type":"assistant","content":"..."} or {"type":"tool_calls","tool_calls":[{"id":"...","name":"...","arguments":{}}]}. Available tools: ${JSON.stringify(tools.map((tool) => tool.function))}`,
    },
    ...messages.map((message): ProviderMessage => {
      if (message.role === "tool")
        return {
          role: "user",
          content: "Tool result " + message.tool_call_id + ": " + message.content,
        };
      if (message.role === "assistant" && message.tool_calls?.length)
        return {
          role: "assistant",
          content: JSON.stringify({
            type: "tool_calls",
            tool_calls: message.tool_calls.map(parseNativeToolCall),
          }),
        };
      return { role: message.role, content: message.content };
    }),
  ];
}
function isUnsupportedTools(status: number, text: string): boolean {
  if (![400, 404, 422].includes(status)) return false;
  // Never downgrade on invalid arguments, function schemas or tool history.
  let message = text;
  try {
    const payload = JSON.parse(text);
    const error = payload?.error ?? payload;
    if (typeof error?.param === "string" && !/^tools?$/i.test(error.param))
      return false;
    if (
      /^tools?$/i.test(error?.param) &&
      /^(?:unknown|unsupported)_parameter$/i.test(error?.code)
    )
      return true;
    message = typeof error === "string" ? error : String(error?.message || "");
  } catch {
    // Some compatible APIs return plain-text errors.
  }
  if (
    /\btools?\s+(?:name|schema|arguments?|parameters?|history|results?|id)\b|\btool_call_id\b/i.test(
      message,
    )
  )
    return false;
  return (
    /\b(?:tools?|tool calling|tool calls|function[ _-]call(?:ing|s)?)\b['"`]?\s+(?:(?:is|are)\s+)?(?:not supported|unsupported|not allowed)\b/i.test(
      message,
    ) ||
    /\b(?:unsupported|unknown|unrecognized|not support(?:ed)?|doesn't support)\s+(?:(?:parameter|field|argument)\s*:?\s*)?["'`]?(?:tools|tool calling|tool calls|function[ _-]call(?:ing|s)?)\b(?!\[|\.\w)/i.test(
      message,
    )
  );
}
function isUnsupportedStream(status: number, text: string): boolean {
  return (
    [400, 404, 422].includes(status) &&
    /stream|sse/i.test(text) &&
    /not support|unsupported|unknown|not allowed|unrecognized/i.test(text)
  );
}

function providerErrorDetail(text: string): string {
  // Keep useful diagnostics without copying an untrusted error body to chat history.
  if (
    /context_length_exceeded|maximum context length|context window exceeded/i.test(text)
  )
    return "Model context limit exceeded";
  if (/model_not_found|model.*(?:does not exist|not found)/i.test(text))
    return "Model not found or unavailable";
  const parameter = [
    "reasoning_effort",
    "reasoning_content",
    "enable_thinking",
    "thinking",
    "max_completion_tokens",
    "max_output_tokens",
    "max_tokens",
    "tool_choice",
    "stream_options",
    "response_format",
  ].find((name) => text.includes(name));
  return parameter ? "Check parameter " + parameter : "";
}
