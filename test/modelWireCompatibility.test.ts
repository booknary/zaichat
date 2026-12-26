import { afterEach, expect, it, vi } from "vitest";
import { fitProviderMessages } from "../src/agent/agentRunner";
import { OpenAICompatibleProvider, parseJSONAction } from "../src/agent/modelProvider";
import type { ModelProfile } from "../src/core/types";

const profile: ModelProfile = {
  id: "mock",
  displayName: "Offline",
  model: "mock-model",
  baseURL: "https://service.invalid/v1",
  apiKey: "",
  protocol: "auto",
  streaming: true,
  reasoningEnabled: false,
  reasoningEffort: "medium",
  timeoutMs: 5000,
  contextBudgetChars: 100000,
  evidenceBudgetChars: 60000,
};
const tools = [
  { type: "function", function: { name: "echo", parameters: { type: "object" } } },
];
const call = {
  id: "x",
  type: "function",
  function: { name: "echo", arguments: '{"word":"你好"}' },
};
const action = {
  type: "tool_calls",
  tool_calls: [{ id: "a", name: "echo", arguments: { value: 7 } }],
};
const wire = (delta: any, finish_reason?: string) =>
  "data: " + JSON.stringify({ choices: [{ delta, finish_reason }] }) + "\r\n\r\n";
const end = "data: [DONE]\r\n\r\n";
const json = (message: any, finish_reason?: string) =>
  new Response(JSON.stringify({ choices: [{ message, finish_reason }] }), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
const failed = (message: string) =>
  new Response(JSON.stringify({ error: { message } }), { status: 400 });
const ask = (p = profile, provider = new OpenAICompatibleProvider()) =>
  provider.complete(p, [], tools, new AbortController().signal);
const mock = (...responses: Response[]) => {
  const fetcher = vi.fn(async (_url, _init) => {
    const next = responses.shift();
    if (!next) throw new Error("Unexpected request");
    return next;
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};
afterEach(() => vi.unstubAllGlobals());

it("joins split UTF-8, IDs and argument deltas, consumes usage and closes on DONE", async () => {
  const bytes = new TextEncoder().encode(
    ": ping\r\n\r\n" +
      wire({
        tool_calls: [
          { index: 1, id: "b", function: { name: "echo", arguments: "{" } },
          { index: 0, id: "a", function: { name: "ec", arguments: '{"word":"你' } },
        ],
      }) +
      wire(
        {
          tool_calls: [
            { index: 0, function: { name: "ho", arguments: '好"}' } },
            { index: 1, function: { arguments: "}" } },
          ],
        },
        "tool_calls",
      ) +
      'data: {"choices":[],\r\ndata: "usage":{"total_tokens":4,"prompt_tokens":2,"completion_tokens":2}}\r\n\r\n' +
      end +
      "data: invalid ignored trailer\n\n",
  );
  const cancel = vi.fn();
  mock(
    new Response(
      new ReadableStream({
        start(c) {
          for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
        },
        cancel,
      }),
    ),
  );
  const result = await ask();
  expect(result.toolCalls).toEqual([
    { id: "a", name: "echo", arguments: { word: "你好" } },
    { id: "b", name: "echo", arguments: {} },
  ]);
  expect(result.assistantMessage.tool_calls?.map((c) => c.id)).toEqual(["a", "b"]);
  expect(result.usage?.totalTokens).toBe(4);
  expect(cancel).toHaveBeenCalledOnce();
});

it.each(["tool_calls", "stop"])(
  "accepts an explicit %s without a trailing separator",
  async (reason) => {
    mock(new Response(wire({ tool_calls: [call] }, reason).trim()));
    expect((await ask()).toolCalls[0].arguments).toEqual({ word: "你好" });
  },
);

it.each([
  wire({ tool_calls: [call] }),
  wire({ tool_calls: [call] }, "length") + end,
  wire({ tool_calls: [call] }) +
    'event: error\ndata: {"message":"private-detail"}\n\n' +
    end,
  wire({ tool_calls: [call] }, "content_filter") + end,
  wire({ tool_calls: [call], function_call: call.function }) + end,
  wire({ tool_calls: [call] }) +
    'data: {"error":{"message":"private-detail"}}\n\n' +
    end,
  wire({ tool_calls: [call] }) + 'data: {"broken":"private-detail"\n\n' + end,
  wire({ tool_calls: [call] }) + wire({ tool_calls: [{ ...call, id: "new" }] }) + end,
  wire({ tool_calls: [{ ...call, index: 2 }] }) + end,
  wire({ tool_calls: [{ id: "x", function: { name: "echo" } }] }) + end,
  wire({ tool_calls: [{ function: call.function }] }) + end,
  wire({
    tool_calls: [
      { ...call, index: 0 },
      { ...call, index: 1 },
    ],
  }) + end,
  end,
])("does not accept or retry damaged tool stream %#", async (payload) => {
  const provider = new OpenAICompatibleProvider();
  const fetcher = mock(new Response(payload));
  const error = await ask(profile, provider).catch((e) => e);
  expect(error.code).toBe("invalid-response");
  expect(error.message).not.toContain("private-detail");
  expect(fetcher).toHaveBeenCalledOnce();
  expect(provider.getCachedProtocol(profile)).toBeUndefined();
});

it("accepts complete JSON from a gateway that ignores stream and normalizes object arguments for replay", async () => {
  mock(
    json({
      tool_calls: [{ id: "x", function: { name: "echo", arguments: { ok: true } } }],
    }),
  );
  const result = await ask();
  expect(result.toolCalls[0].arguments).toEqual({ ok: true });
  expect(result.assistantMessage.tool_calls?.[0].function.arguments).toBe(
    '{"ok":true}',
  );
});

it.each(["[]", "null", "7", '""', ""])(
  "never executes a non-object argument %s",
  async (argumentsText) => {
    mock(
      json({
        tool_calls: [{ id: "x", function: { name: "echo", arguments: argumentsText } }],
      }),
    );
    await expect(ask()).rejects.toMatchObject({ code: "invalid-response" });
  },
);

it("rejects incomplete Responses items even in a completed envelope", async () => {
  mock(
    new Response(
      JSON.stringify({
        status: "completed",
        output: [
          {
            type: "function_call",
            status: "incomplete",
            call_id: "call",
            name: "echo",
            arguments: "{}",
          },
        ],
      }),
    ),
  );
  await expect(
    ask({ ...profile, streaming: false, apiStyle: "responses" }),
  ).rejects.toThrow("function call");
});

it.each(["chat-completions", "responses"] as const)(
  "retains JSON action/result history in %s without raw protocol deltas",
  async (apiStyle) => {
    const frame = (content: string) =>
      apiStyle === "responses"
        ? "data: " +
          JSON.stringify({ type: "response.output_text.delta", delta: content }) +
          "\n\n" +
          "data: " +
          JSON.stringify({
            type: "response.completed",
            response: {
              status: "completed",
              output: [
                { type: "message", content: [{ type: "output_text", text: content }] },
              ],
            },
          }) +
          "\n\n"
        : wire({ content }) + end;
    const fetcher = mock(
      new Response(frame(JSON.stringify(action))),
      new Response(frame(JSON.stringify({ type: "assistant", content: "OK" }))),
    );
    const provider = new OpenAICompatibleProvider();
    const p = { ...profile, apiStyle, protocol: "json-actions" as const };
    const deltas = vi.fn();
    const signal = new AbortController().signal;
    const first = await provider.complete(p, [], tools, signal, deltas);
    expect(deltas).not.toHaveBeenCalled();
    const history = fitProviderMessages(
      [
        { role: "user", content: "Echo" },
        first.assistantMessage,
        { role: "tool", tool_call_id: first.toolCalls[0].id, content: "result" },
      ],
      20000,
    );
    const last = await provider.complete(p, history, tools, signal, deltas);
    const body = JSON.parse(fetcher.mock.calls[1][1].body);
    const messages = body.input || body.messages;
    expect(JSON.parse(messages.at(-2).content)).toEqual(action);
    expect(messages.at(-1)).toEqual({ role: "user", content: "Tool result a: result" });
    expect(body.tools).toBeUndefined();
    expect(last.text).toBe("OK");
  },
);

it("rejects a complete-looking JSON action on interrupted streaming or a malformed batch", async () => {
  mock(new Response(wire({ content: JSON.stringify(action) })));
  await expect(ask({ ...profile, protocol: "json-actions" })).rejects.toThrow(
    "before completion",
  );
  expect(() =>
    parseJSONAction(
      JSON.stringify({
        type: "tool_calls",
        tool_calls: [...action.tool_calls, { id: "b", name: "echo" }],
      }),
    ),
  ).toThrow();
});

it.each([
  "Unsupported parameter: tool_choice",
  "Unknown tool name",
  "Unsupported tools[0].function.parameters",
  "Invalid tool history: unsupported reasoning_effort",
  "Unsupported tools schema",
])("keeps native mode for a request error: %s", async (error) => {
  const fetcher = mock(failed(error));
  await expect(ask()).rejects.toMatchObject({ code: "http" });
  expect(fetcher).toHaveBeenCalledOnce();
});

it("only caches successful protocol fallback for the matching configuration", async () => {
  const provider = new OpenAICompatibleProvider();
  const fetcher = mock(
    failed("This model does not support function calling"),
    json({ content: JSON.stringify(action) }),
    json({ content: JSON.stringify(action) }),
    json({ tool_calls: [call] }),
  );
  expect((await ask(profile, provider)).protocol).toBe("json-actions");
  expect(provider.getCachedProtocol(profile)).toBe("json-actions");
  expect(provider.getCachedProtocol({ ...profile, baseURL: "" })).toBeUndefined();
  expect(provider.getCachedProtocol({ ...profile, model: "other" })).toBeUndefined();
  expect(provider.getCachedProtocol({ ...profile, streaming: false })).toBeUndefined();
  expect(
    provider.getCachedProtocol({ ...profile, baseURL: "https://other.invalid" }),
  ).toBeUndefined();
  expect((await ask(profile, provider)).protocol).toBe("json-actions");
  provider.clearCapability(profile.id);
  expect(provider.getCachedProtocol(profile)).toBeUndefined();
  expect((await ask(profile, provider)).protocol).toBe("native-tools");
  expect(fetcher.mock.calls.map((c) => Boolean(JSON.parse(c[1].body).tools))).toEqual([
    true,
    false,
    false,
    true,
  ]);
});

it("never repopulates a cleared configuration from an older response", async () => {
  const provider = new OpenAICompatibleProvider();
  mock(json({ tool_calls: [call] }));
  const inflight = ask(profile, provider);
  provider.clearCapability(profile.id);
  await inflight;
  expect(provider.getCachedProtocol(profile)).toBeUndefined();
});
