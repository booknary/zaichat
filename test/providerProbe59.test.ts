import { afterEach, expect, it, vi } from "vitest";
import { probeProviderCapabilities } from "../src/agent/providerProbe";
import type { ModelProfile } from "../src/core/types";

const profile: ModelProfile = {
  id: "probe",
  displayName: "Offline probe",
  model: "mock-model",
  baseURL: "https://service.invalid/v1",
  apiKey: "",
  protocol: "auto",
  streaming: false,
  reasoningEnabled: true,
  reasoningMode: "enable-thinking",
  reasoningEffort: "medium",
  timeoutMs: 20_000,
  contextBudgetChars: 100000,
  evidenceBudgetChars: 60000,
};
const echo = { id: "round", name: "diagnostic_echo", arguments: { value: "probe" } };
const reply = (content: string, tool_calls?: unknown[]) =>
  new Response(JSON.stringify({ choices: [{ message: { content, tool_calls } }] }), {
    headers: { "Content-Type": "application/json" },
  });
const nativeCall = () =>
  reply("", [
    {
      id: echo.id,
      type: "function",
      function: { name: echo.name, arguments: JSON.stringify(echo.arguments) },
    },
  ]);

// A missing response stands for a request that can only complete by cancellation.
function mock(...sequence: (Response | undefined)[]) {
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    if (!sequence.length) throw new Error("Unexpected request");
    const response = sequence.shift();
    if (response) return response;
    return new Promise<Response>((_, reject) => {
      init.signal!.addEventListener(
        "abort",
        () => reject(new Error("private-detail")),
        { once: true },
      );
    });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("gives each check its own timeout and continues after a thinking timeout", async () => {
  vi.useFakeTimers();
  const fetcher = mock(reply("OK"), undefined, nativeCall(), reply("OK"));
  const steps: string[] = [];
  const pending = probeProviderCapabilities(profile, {
    onProgress: (name, completed) => steps.push(name + "-" + completed.length),
  });
  await vi.advanceTimersByTimeAsync(profile.timeoutMs - 1);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  const checks = await pending;
  expect(checks.map((c) => c.status)).toEqual(["PASS", "FAIL", "PASS", "PASS"]);
  expect(checks[1].detail).toMatch(/timed out/i);
  expect(steps).toEqual(["API-0", "Thinking-1", "Tool calls-2", "Tool round-trip-3"]);
  expect(JSON.stringify(checks)).not.toContain("private-detail");
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(vi.getTimerCount()).toBe(0);
});

it("cancels an in-flight probe without appending a failure or starting more calls", async () => {
  const controller = new AbortController();
  const fetcher = mock(reply("OK"), undefined);
  const pending = probeProviderCapabilities(profile, { signal: controller.signal });
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  controller.abort();
  expect(await pending).toEqual([{ name: "API", status: "PASS" }]);
  expect(fetcher.mock.calls[1][1].signal?.aborted).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("does not send a request if the caller cancels at the progress callback", async () => {
  const controller = new AbortController();
  const fetcher = mock();
  expect(
    await probeProviderCapabilities(profile, {
      signal: controller.signal,
      onProgress: () => controller.abort(),
    }),
  ).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
});

it("skips dependent checks on API failure without displaying server text", async () => {
  const fetcher = mock(
    new Response(
      JSON.stringify({ error: { message: "private-detail", code: "private-detail" } }),
      { status: 400 },
    ),
  );
  const checks = await probeProviderCapabilities(profile);
  expect(checks.map((c) => c.status)).toEqual(["FAIL", "SKIP", "SKIP", "SKIP"]);
  expect(checks[0].detail).toContain("400");
  expect(JSON.stringify(checks)).not.toContain("private-detail");
  expect(fetcher).toHaveBeenCalledOnce();
});

it("skips an unreported reasoning trace and verifies the native call round-trip", async () => {
  const fetcher = mock(reply("OK"), reply("OK"), nativeCall(), reply("OK"));
  const checks = await probeProviderCapabilities(profile);
  expect(checks.map((c) => c.status)).toEqual(["PASS", "SKIP", "PASS", "PASS"]);
  const requests = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  expect(requests[0].enable_thinking).toBe(false);
  expect(requests[1].enable_thinking).toBe(true);
  expect(requests[3].messages.at(-1)).toMatchObject({
    role: "tool",
    tool_call_id: echo.id,
    content: JSON.stringify({ echoed: "probe" }),
  });
});

it("uses explicit JSON actions and returns the diagnostic output to the model", async () => {
  const action = { type: "tool_calls", tool_calls: [echo] };
  const fetcher = mock(
    reply("OK"),
    reply(JSON.stringify(action)),
    reply(JSON.stringify({ type: "assistant", content: "OK" })),
  );
  const checks = await probeProviderCapabilities({
    ...profile,
    reasoningEnabled: false,
    protocol: "json-actions",
  });
  expect(checks).toEqual([
    { name: "API", status: "PASS" },
    { name: "JSON actions", status: "PASS" },
    { name: "Tool round-trip", status: "PASS" },
  ]);
  const requests = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  expect(requests).toHaveLength(3);
  for (const request of requests) expect(request.tools).toBeUndefined();
  const [call, output] = requests[2].messages.slice(-2);
  expect(call.role).toBe("assistant");
  expect(JSON.parse(call.content)).toEqual(action);
  expect(output.role).toBe("user");
  expect(output.content).toContain(echo.id);
  expect(output.content).toContain(JSON.stringify({ echoed: "probe" }));
});

it("does not auto-downgrade or attempt a round-trip when native tools are unsupported", async () => {
  const fetcher = mock(
    reply("OK"),
    new Response(JSON.stringify({ error: { message: "tools are not supported" } }), {
      status: 400,
    }),
  );
  const checks = await probeProviderCapabilities({
    ...profile,
    reasoningEnabled: false,
  });
  expect(checks.map((c) => c.status)).toEqual(["PASS", "FAIL", "SKIP"]);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
