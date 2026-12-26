import { ModelProfile } from "../core/types";
import {
  OpenAICompatibleProvider,
  ProviderMessage,
  describeModelProviderError,
} from "./modelProvider";
import { resolveProviderCapabilities } from "./providerCapabilities";

export interface ProviderProbeCheck {
  name: string;
  status: "PASS" | "FAIL" | "SKIP";
  detail?: string;
}

export interface ProbeOptions {
  signal?: AbortSignal;
  onProgress?: (
    step: ProviderProbeCheck["name"],
    completed: ProviderProbeCheck[],
  ) => void;
}

export async function probeProviderCapabilities(
  profile: ModelProfile,
  options: ProbeOptions = {},
): Promise<ProviderProbeCheck[]> {
  const provider = new OpenAICompatibleProvider();
  const capabilities = resolveProviderCapabilities(profile);
  const checks: ProviderProbeCheck[] = [];
  const check = async (
    name: string,
    action: (signal: AbortSignal) => Promise<void>,
  ) => {
    if (options.signal?.aborted) return;
    options.onProgress?.(name, checks.slice());
    if (options.signal?.aborted) return;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timeout = setTimeout(
      cancel,
      Math.min(90_000, Math.max(15_000, profile.timeoutMs)),
    );
    options.signal?.addEventListener("abort", cancel, { once: true });
    try {
      await action(controller.signal);
      if (!options.signal?.aborted) checks.push({ name, status: "PASS" });
    } catch (error) {
      if (!options.signal?.aborted)
        checks.push({
          name,
          status: error instanceof UnreportedReasoning ? "SKIP" : "FAIL",
          detail: controller.signal.aborted
            ? "This step timed out."
            : describeModelProviderError(error),
        });
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", cancel);
    }
  };
  // Exercise native tools without auto-fallback, unless JSON actions were explicitly selected.
  const toolProfile = {
    ...profile,
    protocol:
      profile.protocol === "json-actions"
        ? ("json-actions" as const)
        : ("native-tools" as const),
  };
  const textProfile = { ...profile, protocol: "native-tools" as const };
  const basicProfile = { ...textProfile, reasoningEnabled: false };
  const thinking = capabilities.supportsThinking && profile.reasoningEnabled;
  const maxTokens = capabilities.supportsThinking ? 2048 : 128;
  await check("API", async (signal) => {
    const response = await provider.complete(
      basicProfile,
      [{ role: "user", content: "Reply with exactly OK." }],
      [],
      signal,
      undefined,
      { stage: "final-synthesis", maxTokens },
    );
    if (!response.text.trim()) throw new Error("Empty completion");
  });
  if (options.signal?.aborted) return checks;
  const toolName =
    toolProfile.protocol === "json-actions" ? "JSON actions" : "Tool calls";
  if (checks[0]?.status !== "PASS") {
    for (const name of [...(thinking ? ["Thinking"] : []), toolName, "Tool round-trip"])
      checks.push({ name, status: "SKIP", detail: "API check failed." });
    return checks;
  }
  if (thinking) {
    await check("Thinking", async (signal) => {
      const response = await provider.complete(
        textProfile,
        [{ role: "user", content: "Think briefly, then reply with exactly OK." }],
        [],
        signal,
        undefined,
        { stage: "final-synthesis", maxTokens },
      );
      if (!response.text.trim()) throw new Error("Empty completion");
      if (
        capabilities.thinkingParameter !== "reasoning-effort" &&
        !response.reasoningContent
      )
        throw new UnreportedReasoning("The service did not expose reasoning text.");
    });
  }
  const dummyTools = [
    {
      type: "function",
      function: {
        name: "diagnostic_echo",
        description:
          "Harmless capability-test tool. Call it once with the supplied value.",
        parameters: {
          type: "object",
          properties: { value: { type: "string" } },
          required: ["value"],
          additionalProperties: false,
        },
      },
    },
  ];
  let toolMessages: ProviderMessage[] | undefined;
  await check(toolName, async (signal) => {
    const initial: ProviderMessage[] = [
      {
        role: "system",
        content:
          "This is a harmless provider capability test. Call diagnostic_echo exactly once with value=probe, then use its result. After receiving the tool result, reply with OK without calling another tool.",
      },
      { role: "user", content: "Run the diagnostic tool now." },
    ];
    const response = await provider.complete(
      toolProfile,
      initial,
      dummyTools,
      signal,
      undefined,
      { stage: "tool-routing", maxTokens },
    );
    const tool = response.toolCalls[0];
    if (
      response.toolCalls.length !== 1 ||
      tool?.name !== "diagnostic_echo" ||
      !tool.arguments ||
      typeof tool.arguments !== "object" ||
      !("value" in tool.arguments) ||
      tool.arguments.value !== "probe"
    )
      throw new Error("Expected exactly one diagnostic_echo call with value=probe");
    if (
      thinking &&
      toolProfile.protocol === "native-tools" &&
      capabilities.requiresReasoningContentForToolCalls &&
      typeof response.assistantMessage.reasoning_content !== "string"
    )
      throw new Error("Tool history is missing reasoning_content");
    toolMessages = [
      ...initial,
      { ...response.assistantMessage, protocolRequired: true },
      {
        role: "tool",
        tool_call_id: tool.id,
        content: JSON.stringify({ echoed: "probe" }),
        protocolRequired: true,
      },
    ];
  });
  if (options.signal?.aborted) return checks;
  if (toolMessages) {
    await check("Tool round-trip", async (signal) => {
      const response = await provider.complete(
        toolProfile,
        toolMessages!,
        dummyTools,
        signal,
        undefined,
        { stage: "final-synthesis", maxTokens },
      );
      if (response.toolCalls.length)
        throw new Error("Model repeated the diagnostic tool instead of completing");
      if (!response.text.trim()) throw new Error("Empty post-tool response");
    });
  } else {
    checks.push({
      name: "Tool round-trip",
      status: "SKIP",
      detail: "Initial tool call failed",
    });
  }
  return checks;
}

class UnreportedReasoning extends Error {}
