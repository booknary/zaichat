import { expect, it, vi } from "vitest";
import { ChatManager } from "../src/core/chatManager";
import {
  ConversationRepository,
  ConversationFileStore,
} from "../src/core/conversationRepository";
import { ContextManager } from "../src/core/contextManager";
import type { AgentRun, ModelProfile } from "../src/core/types";

class MemoryStore implements ConversationFileStore {
  files = new Map<string, string>();
  async read(path: string) {
    const value = this.files.get(path);
    if (value === undefined) throw new Error("missing");
    return value;
  }
  async write(path: string, content: string) {
    this.files.set(path, content);
  }
  async exists(path: string) {
    return this.files.has(path);
  }
  async move(from: string, to: string) {
    const value = await this.read(from);
    this.files.set(to, value);
    this.files.delete(from);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
  async mkdir() {}
  join(...parts: string[]) {
    return parts.join("/");
  }
}
const profile: ModelProfile = {
  id: "unit",
  displayName: "Unit",
  model: "unit-model",
  baseURL: "https://example.test/v1",
  apiKey: "synthetic-private-value",
  protocol: "native-tools",
  streaming: true,
  reasoningEnabled: true,
  reasoningEffort: "high",
  timeoutMs: 5000,
  contextBudgetChars: 100000,
  evidenceBudgetChars: 60000,
};
const limits = { maxToolCalls: 80, maxAttachments: 20 };

async function fixture(store = new MemoryStore()) {
  const repository = new ConversationRepository(store, "root");
  const calls: any[] = [],
    steers: any[] = [];
  const runner = {
    run: vi.fn(
      (
        conversationID,
        messages,
        context,
        selectedProfile,
        _prompt,
        _limits,
        callbacks,
      ) => {
        const run: AgentRun = {
          id: `run-${calls.length}`,
          conversationID,
          startedAt: new Date().toISOString(),
          status: "running",
          toolCallCount: 0,
          events: [],
        };
        callbacks.onRun(run);
        return new Promise((resolve) =>
          calls.push({ run, messages, context, callbacks, selectedProfile, resolve }),
        );
      },
    ),
    steer: vi.fn((input) => {
      steers.push(input);
    }),
    cancel: vi.fn(() => {
      const call = calls.at(-1);
      call?.resolve({
        run: { ...call.run, status: "cancelled" },
        answer: "Cancelled",
        sources: [],
      });
    }),
  };
  const manager = new ChatManager(
    repository,
    new ContextManager({} as any),
    runner as any,
    {
      reject: vi.fn(),
      execute: vi.fn(async (batch) => ({
        id: "write-test",
        batchID: batch.id,
        status: "executed",
        changes: [],
      })),
    } as any,
    { flush: async () => undefined } as any,
  );
  await manager.initialize();
  const send = (text: string) => manager.send(text, [], profile, "System", limits);
  const submit = (text: string, mode: "steer" | "queue" = "steer") =>
    manager.submit(text, [], profile, "System", limits, mode);
  const finish = (index: number, status = "completed") => {
    const call = calls[index];
    call.resolve({ run: { ...call.run, status }, answer: "Completed", sources: [] });
  };
  return { manager, repository, store, calls, steers, runner, send, submit, finish };
}

it("persists multiple guidance messages once and synchronizes subscribers", async () => {
  const f = await fixture(),
    left = vi.fn(),
    right = vi.fn();
  f.manager.subscribe(left);
  f.manager.subscribe(right);
  const running = f.send("Find a paper");
  await f.submit("It may use an abbreviation");
  await f.submit("Only the first author");
  expect(f.calls).toHaveLength(1);
  expect(
    f.manager
      .getSnapshot()
      .active?.messages.filter((entry) => entry.delivery === "pending"),
  ).toHaveLength(2);
  f.calls[0].callbacks.onSteeringApplied(f.steers.map((entry) => entry.id));
  f.calls[0].callbacks.onRun({ ...f.calls[0].run, toolCallCount: 2 });
  f.finish(0);
  await running;
  const messages = f.manager.getSnapshot().active!.messages;
  expect(messages.map((entry) => entry.displayText)).toEqual([
    "Find a paper",
    "It may use an abbreviation",
    "Only the first author",
    "Completed",
  ]);
  expect(messages.filter((entry) => entry.delivery === "applied")).toHaveLength(2);
  expect(left).toHaveBeenCalled();
  expect(right).toHaveBeenCalledTimes(left.mock.calls.length);
});

it("snapshots message attachments instead of aliasing the mutable run context", async () => {
  const f = await fixture();
  const running = f.send("Find a paper");
  f.calls[0].context.refs.items.push({ libraryID: 1, itemKey: "LATER001" });
  expect(f.manager.getSnapshot().active!.messages[0].contextRefs?.items).toEqual([]);
  await f.submit("Use this additional clue");
  f.steers[0].context.refs.items.push({ libraryID: 1, itemKey: "LATER002" });
  expect(f.manager.getSnapshot().active!.messages[1].contextRefs?.items).toEqual([]);
  f.finish(0);
  await running;
});

it("runs queued messages FIFO only after the current task finishes", async () => {
  const f = await fixture();
  const running = f.send("First");
  await f.submit("Second", "queue");
  await f.submit("Third", "queue");
  expect(f.calls).toHaveLength(1);
  const second = f.manager.getSnapshot().queuedMessages[0];
  f.manager.editQueued(second.id, "Edited second");
  f.finish(0);
  await vi.waitFor(() => expect(f.calls).toHaveLength(2));
  expect(f.calls[1].messages.at(-1).displayText).toBe("Edited second");
  f.finish(1);
  await vi.waitFor(() => expect(f.calls).toHaveLength(3));
  expect(f.calls[2].messages.at(-1).displayText).toBe("Third");
  f.finish(2);
  await running;
  expect(f.manager.getSnapshot().queuedMessages).toEqual([]);
});

it("holds queued work after Stop until the user explicitly resumes", async () => {
  const f = await fixture();
  const running = f.send("First");
  await f.submit("Next", "queue");
  f.manager.stop();
  await running;
  expect(f.calls).toHaveLength(1);
  expect(f.manager.getSnapshot().queuePaused).toBe(true);
  const resumed = f.manager.resumeQueued(profile, "System", limits);
  await vi.waitFor(() => expect(f.calls).toHaveLength(2));
  f.finish(1);
  await resumed;
});

it("holds queues after failure rather than starting another automatic run", async () => {
  const f = await fixture();
  const running = f.send("First");
  await f.submit("Next", "queue");
  f.finish(0, "failed");
  await running;
  expect(f.calls).toHaveLength(1);
  expect(f.manager.getSnapshot().queuedMessages).toHaveLength(1);
  expect(f.manager.getSnapshot().queuePaused).toBe(true);
});

it("keeps running results and queued messages attached to their own conversation", async () => {
  const f = await fixture();
  const original = f.manager.getSnapshot().active!.id;
  const running = f.send("Conversation A");
  f.manager.newConversation();
  const next = f.manager.getSnapshot().active!.id;
  await f.submit("Conversation B");
  f.calls[0].callbacks.onAssistantDelta("A progress");
  expect(f.manager.getSnapshot().streamingText).toBe("");
  expect(f.manager.getSnapshot().runningConversationID).toBe(original);
  f.finish(0);
  await vi.waitFor(() => expect(f.calls).toHaveLength(2));
  expect(f.calls[1].run.conversationID).toBe(next);
  expect(f.repository.get(original)?.messages.at(-1)?.displayText).toBe("Completed");
  f.finish(1);
  await running;
  expect(f.repository.get(next)?.messages.at(0)?.displayText).toBe("Conversation B");
});

it("restores queued text held for review, not keys or transient reader selection", async () => {
  const f = await fixture();
  const running = f.send("First");
  await f.manager.submit(
    "Queued",
    [
      {
        id: "selection",
        kind: "selection",
        label: "Selection",
        ephemeralText: "private ephemeral passage",
      },
    ],
    profile,
    "System",
    limits,
    "queue",
  );
  await f.submit("Pending guidance");
  await f.repository.flush();
  const saved = [...f.store.files.values()].join("\n");
  expect(saved).not.toContain(profile.apiKey);
  expect(saved).not.toContain("private ephemeral passage");
  const restored = await fixture(f.store);
  expect(restored.calls).toHaveLength(0);
  expect(restored.manager.getSnapshot().active?.lastRun?.status).toBe("interrupted");
  expect(restored.manager.getSnapshot().queuedMessages[0].needsReview).toBe(true);
  expect(
    restored.manager.getSnapshot().active?.messages.find((entry) => entry.followUp)
      ?.delivery,
  ).toBe("not-applied");
  await expect(
    restored.manager.resumeQueued(profile, "System", limits),
  ).rejects.toThrow("Reader selection");
  f.manager.stop();
  await running;
});

it("removes a queued message without sending it or losing the current run", async () => {
  const f = await fixture();
  const running = f.send("First");
  await f.submit("Remove", "queue");
  f.manager.removeQueued(f.manager.getSnapshot().queuedMessages[0].id);
  f.finish(0);
  await running;
  expect(f.calls).toHaveLength(1);
  expect(f.manager.getSnapshot().queuedMessages).toEqual([]);
});

it("prevents deletion of a running conversation and safely waits before editing/rerunning", async () => {
  const f = await fixture();
  const running = f.send("First");
  const conversation = f.manager.getSnapshot().active!;
  await expect(f.manager.deleteConversation(conversation.id)).rejects.toThrow("Stop");
  const rerun = f.manager.editAndRerun(
    conversation.messages[0].id,
    "Edited",
    [],
    profile,
    "System",
    limits,
  );
  await vi.waitFor(() => expect(f.calls).toHaveLength(2));
  f.finish(1);
  await Promise.all([running, rerun]);
  expect(f.manager.getSnapshot().active?.messages[0].displayText).toBe("Edited");
});

it("creates a separate persisted branch, even when the edited run fails", async () => {
  const f = await fixture();
  for (const [idx, text] of ["First", "Second", "Third"].entries()) {
    const running = f.send(text);
    f.finish(idx);
    await running;
  }
  const source = f.manager.getSnapshot().active!;
  const edited = source.messages[2];
  const fork = f.manager.editAndRerun(
    edited.id,
    "Revised",
    [],
    profile,
    "System",
    limits,
  );
  const branch = f.manager.getSnapshot().active!;
  expect(branch.id).not.toBe(source.id);
  expect(branch.branchOf).toEqual({ conversationID: source.id, messageID: edited.id });
  expect(f.calls[3].messages.map((m: any) => m.displayText)).toEqual([
    "First",
    "Completed",
    "Revised",
  ]);
  expect(branch.messages[0].id).not.toBe(source.messages[0].id);
  f.finish(3, "failed");
  await fork;
  expect(f.repository.get(source.id)).toEqual(source);
  await f.manager.flush();
  const restored = await fixture(f.store);
  expect(restored.repository.get(source.id)).toEqual(source);
  expect(restored.repository.get(branch.id)?.branchOf).toEqual(branch.branchOf);
  expect(restored.repository.get(branch.id)?.messages.at(-1)?.error).toBe(true);
});

it("revalidates the original scope before creating a branch and never inherits a later one", async () => {
  const f = await fixture();
  const paper = {
    libraryID: 1,
    key: "PAPER001",
    isRegularItem: () => true,
    deleted: false,
    getField: () => "Example",
  };
  vi.stubGlobal("Zotero", {
    Libraries: { userLibraryID: 1 },
    Items: {
      getByLibraryAndKeyAsync: async () => paper,
      getByLibraryAndKey: () => paper,
    },
  });
  try {
    f.manager.setSearchScope("items", {
      ZoteroPane: { getSelectedItems: () => [paper] },
    } as any);
    const run = f.send("First");
    await vi.waitFor(() => expect(f.calls).toHaveLength(1));
    f.finish(0);
    await run;
    f.manager.setSearchScope("all", {} as any);
    const original = f.manager.getSnapshot().active!;
    paper.deleted = true;
    await expect(f.manager.regenerate([], profile, "System", limits)).rejects.toThrow(
      "范围",
    );
    expect(f.manager.getSnapshot().active).toEqual(original);
    expect(f.repository.list()).toHaveLength(1);
    paper.deleted = false;
    const fork = f.manager.regenerate([], profile, "System", limits);
    await vi.waitFor(() => expect(f.calls).toHaveLength(2));
    expect(f.calls[1].context.scopeItemKeys).toEqual(["1:PAPER001"]);
    expect(f.manager.getSnapshot().active?.searchScope?.kind).toBe("items");
    f.finish(1);
    await fork;
  } finally {
    vi.unstubAllGlobals();
  }
});

async function propose(f: Awaited<ReturnType<typeof fixture>>, id: string) {
  const conversationID = f.manager.getSnapshot().active!.id;
  const running = f.send(id);
  const call = f.calls.at(-1);
  call.run.pendingBatchID = id;
  call.callbacks.onApproval({
    id,
    conversationID,
    status: "pending",
    proposals: [{ id: id + "-1" }],
  });
  f.finish(f.calls.length - 1, "waiting-approval");
  await running;
  return conversationID;
}

it("isolates concurrent approvals, refusal, queue pauses and undo from other chats", async () => {
  const f = await fixture();
  const writer = (f.manager as any).writeExecutor;
  writer.undo = vi.fn(async (record) => {
    record.status = "undone";
  });
  const a = await propose(f, "one");
  await expect(f.send("Do not discard")).rejects.toThrow("approval");
  await expect(f.manager.deleteConversation(a)).rejects.toThrow("approval");
  f.manager.newConversation();
  expect(f.manager.getSnapshot()).toMatchObject({
    queuePaused: false,
    status: "Ready",
    operations: [],
  });
  expect(f.manager.getSnapshot().pendingBatch).toBeUndefined();
  const b = await propose(f, "two");
  expect(f.manager.getSnapshot().pendingConversationIDs).toEqual([a, b]);
  expect(() => f.manager.reject("one")).toThrow();
  await expect(f.manager.approve(["one-1"], "one")).rejects.toThrow();
  expect(writer.execute).not.toHaveBeenCalled();
  expect(writer.reject).not.toHaveBeenCalled();
  const approving = f.manager.approve(["two-1"], "two");
  const duplicate = f.manager.approve(["two-1"], "two");
  expect(() => f.manager.reject("two")).toThrow();
  f.manager.selectConversation(a);
  await expect(duplicate).rejects.toThrow();
  await approving;
  expect(writer.execute).toHaveBeenCalledTimes(1);
  expect(f.manager.getSnapshot().pendingBatch?.id).toBe("one");
  expect(f.manager.getSnapshot().operations).toHaveLength(0);
  f.manager.reject("one");
  expect(writer.reject).toHaveBeenCalledTimes(1);
  await expect(f.manager.undo("write-test")).rejects.toThrow();
  expect(writer.undo).not.toHaveBeenCalled();
  f.manager.selectConversation(b);
  expect(f.manager.getSnapshot().operations[0].batchID).toBe("two");
  expect(f.manager.getSnapshot().active?.lastRun?.pendingBatchID).toBeUndefined();
  await f.manager.undo("write-test");
  expect(writer.undo).toHaveBeenCalledOnce();
  expect(f.manager.getSnapshot().operations[0].status).toBe("undone");
});

it("leaves failed writes open for an explicit retry and protects later batches", async () => {
  const f = await fixture();
  const writer = (f.manager as any).writeExecutor;
  await propose(f, "first");
  writer.execute.mockRejectedValueOnce(new Error("Transaction failed"));
  await expect(f.manager.approve(undefined, "first")).rejects.toThrow(
    "Transaction failed",
  );
  expect(f.manager.getSnapshot().pendingBatch?.id).toBe("first");
  f.manager.reject("first");
  await propose(f, "second");
  expect(() => f.manager.reject("first")).toThrow();
  expect(f.manager.getSnapshot().pendingBatch?.id).toBe("second");
});

it("consumes only accepted attachments, once per direct send, steering message and queue entry", async () => {
  const f = await fixture();
  const accepted = vi.fn();
  const chosen = [
    {
      kind: "selection" as const,
      id: "passage",
      label: "Text",
      ephemeralText: "Temporary",
    },
  ];
  const submit = (text: string, mode: "queue" | "steer") =>
    f.manager.submit(
      text,
      chosen,
      profile,
      "System",
      limits,
      mode,
      undefined,
      accepted,
    );
  const first = submit("Start", "steer");
  expect(accepted).toHaveBeenCalledTimes(1);
  await submit("Select", "steer");
  await submit("Later", "queue");
  await expect(submit("a".repeat(6001), "queue")).rejects.toThrow("6000");
  expect(accepted).toHaveBeenCalledTimes(3);
  f.finish(0);
  await vi.waitFor(() => expect(f.calls).toHaveLength(2));
  expect(f.calls[1].context.ephemeralSelection).toEqual("Temporary");
  f.finish(1);
  await first;
  expect(accepted).toHaveBeenCalledTimes(3);
});

it("does not submit sensitive content to a preset after removing its key", async () => {
  const f = await fixture();
  const missing = { ...profile, baseURL: "https://api.openai.com/v1", apiKey: "" };
  const accepted = vi.fn();
  await expect(
    f.manager.submit(
      "Question",
      [],
      missing,
      "System",
      limits,
      "steer",
      undefined,
      accepted,
    ),
  ).rejects.toThrow("API key");
  expect(accepted).not.toHaveBeenCalled();
  expect(f.calls).toHaveLength(0);
  expect(f.manager.getSnapshot().active?.messages).toHaveLength(0);
  const local = f.manager.submit(
    "Local",
    [],
    { ...missing, baseURL: "http://127.0.0.1:11434/v1" },
    "System",
    limits,
  );
  f.finish(0);
  await local;
});

it("pauses a queue when its configured key changes until an explicit resume", async () => {
  const f = await fixture();
  const run = f.send("First");
  await f.submit("Queued", "queue");
  const revised = { ...profile, apiKey: "" };
  f.manager.settingsChanged([revised]);
  f.finish(0);
  await run;
  expect(f.calls).toHaveLength(1);
  expect(f.manager.getSnapshot().queuePaused).toBe(true);
  const resume = f.manager.resumeQueued(revised, "System", limits);
  await vi.waitFor(() => expect(f.calls.length).toBe(2));
  expect(f.calls[1].selectedProfile.apiKey).toBe("");
  f.finish(1);
  await resume;
});

it("never revives a queued message removed during asynchronous scope validation", async () => {
  const f = await fixture();
  const running = f.send("First");
  await f.submit("Next", "queue");
  f.manager.stop();
  await running;
  const id = f.manager.getSnapshot().queuedMessages[0].id;
  const resume = f.manager.resumeQueued(profile, "System", limits);
  f.manager.removeQueued(id);
  await expect(resume).rejects.toThrow("Queue changed");
  expect(f.calls).toHaveLength(1);
  expect(f.manager.getSnapshot().queuedMessages).toEqual([]);
});

it("does not turn stale guidance into a fresh model request or retry a discarded steer", async () => {
  const f = await fixture();
  const run = f.send("Original");
  await f.submit("Discarded");
  const build = vi.spyOn(f.manager as any, "buildContext");
  let resolve!: (context: unknown) => void;
  build.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const guide = f.submit("Too late");
  f.finish(0);
  await run;
  resolve({ refs: {} });
  await expect(guide).rejects.toThrow("task changed");
  expect(f.calls).toHaveLength(1);
  const fork = f.manager.regenerate([], profile, "System", limits);
  expect(f.calls[1].messages.at(-1).displayText).toBe("Original");
  f.finish(1);
  await fork;
});

it("cancels a send when credentials change while resolving the scope", async () => {
  const f = await fixture();
  vi.spyOn(f.manager as any, "buildContext").mockResolvedValueOnce({ refs: {} });
  const accepted = vi.fn();
  const sending = f.manager.submit(
    "Question",
    [],
    profile,
    "System",
    limits,
    "steer",
    undefined,
    accepted,
  );
  f.manager.settingsChanged([{ ...profile, apiKey: "" }]);
  await expect(sending).rejects.toThrow("Model settings changed");
  expect(accepted).not.toHaveBeenCalled();
  expect(f.calls).toHaveLength(0);
  expect(f.manager.getSnapshot().active?.messages).toHaveLength(0);
});

it("saves only the explicitly selected answer and records an undoable write", async () => {
  const f = await fixture();
  const running = f.send("Find a paper");
  f.finish(0);
  await running;
  const message = f.manager.getSnapshot().active!.messages.at(-1)!;
  const writer = (f.manager as any).writeExecutor;
  expect(writer.execute).not.toHaveBeenCalled();
  await f.manager.saveAnswerNote(message.id, { libraryID: 1, itemKey: "PAPER001" });
  const batch = writer.execute.mock.calls[0][0];
  expect(batch.proposals).toHaveLength(1);
  expect(batch.proposals[0].target.itemKey).toBe("PAPER001");
  expect(batch.proposals[0].html).toContain("Completed");
  expect(batch.proposals[0].html).not.toContain("Find a paper");
  expect(f.manager.getSnapshot().operations[0].status).toBe("executed");
  await expect(
    f.manager.saveAnswerNote("missing", { libraryID: 1, itemKey: "PAPER001" }),
  ).rejects.toThrow("不可用");
  expect(writer.execute).toHaveBeenCalledTimes(1);
});

it("persists a selected scope with queued work and restores it on restart", async () => {
  const paper = {
    id: 1,
    key: "PAPER001",
    libraryID: 1,
    isRegularItem: () => true,
    getField: () => "Synthetic scope",
  };
  vi.stubGlobal("Zotero", {
    Libraries: { userLibraryID: 1 },
    Items: {
      getByLibraryAndKeyAsync: async () => paper,
      getByLibraryAndKey: () => paper,
    },
  });
  try {
    const f = await fixture();
    f.manager.setSearchScope("items", {
      ZoteroPane: { getSelectedItems: () => [paper] },
    } as any);
    const running = f.send("Scoped task");
    await vi.waitFor(() => expect(f.calls).toHaveLength(1));
    await f.submit("Queued scope", "queue");
    expect(
      f.manager.getSnapshot().queuedMessages[0].contextRefs.searchScope?.kind,
    ).toBe("items");
    f.finish(0, "cancelled");
    await running;
    await f.manager.flush();
    const restored = await fixture(f.store);
    expect(restored.manager.getSnapshot().active?.searchScope?.kind).toBe("items");
    const resumed = restored.manager.resumeQueued(profile, "System", limits);
    await vi.waitFor(() => expect(restored.calls).toHaveLength(1));
    expect(restored.calls[0].context.scopeItemKeys).toEqual(["1:PAPER001"]);
    restored.finish(0);
    await resumed;
    restored.manager.newConversation();
    expect(restored.manager.getSnapshot().active?.searchScope).toBeUndefined();
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps tasks and coverage with their own turns through queue and retry", async () => {
  const f = await fixture();
  const running = f.manager.submit(
    "Topic",
    [],
    profile,
    "System",
    limits,
    "steer",
    "find",
  );
  expect(f.calls[0].messages[0]).toMatchObject({
    displayText: "Topic",
    quickTask: "find",
  });
  expect(f.manager.getSnapshot().active?.title).toBe("Topic");
  const counts = { previewed: 9, total: 30, turnUnique: 15 };
  f.calls[0].run.candidateCoverage = counts;
  await f.manager.submit(
    "Check protocols",
    [],
    profile,
    "System",
    limits,
    "queue",
    "methods",
  );
  f.finish(0);
  await vi.waitFor(() => expect(f.calls).toHaveLength(2));
  expect(f.calls[1].messages.at(-1)).toMatchObject({
    displayText: "Check protocols",
    quickTask: "methods",
  });
  expect(f.calls[1].messages[1]).toMatchObject({
    displayText: "Completed",
    candidateCoverage: counts,
  });
  f.finish(1);
  await running;
  const retry = f.manager.regenerate([], profile, "System", limits);
  await vi.waitFor(() => expect(f.calls).toHaveLength(3));
  expect(f.calls[2].messages.at(-1)).toMatchObject({
    displayText: "Check protocols",
    quickTask: "methods",
  });
  f.finish(2);
  await retry;
});

it("restricts a follow-up to referenced personal-library papers without sending on selection", async () => {
  const f = await fixture();
  const items = ["ITEMA", "ITEMB", "ITEMC"].map((key) => ({
    libraryID: 1,
    key,
    deleted: false,
    isRegularItem: () => true,
    getField: () => key,
  }));
  const resolve = (library: number, key: string) =>
    items.find((p) => p.libraryID === library && p.key === key);
  vi.stubGlobal("Zotero", {
    Libraries: { userLibraryID: 1 },
    Items: {
      getByLibraryAndKey: resolve,
      getByLibraryAndKeyAsync: async (library: number, key: string) =>
        resolve(library, key),
    },
  });
  try {
    const previous = f.send("Find");
    f.calls[0].resolve({
      run: { ...f.calls[0].run, status: "completed" },
      answer: "Results",
      sources: ["ITEMA", "ITEMB", "ITEMC", "ITEMA", "OTHER"].map((itemKey, i) => ({
        sourceID: "src-" + i,
        item: { libraryID: i === 4 ? 2 : 1, itemKey },
        label: itemKey,
      })),
    });
    await previous;
    const id = f.manager.getSnapshot().active!.messages.at(-1)!.id;
    for (const ids of [[], ["src-4"], ["src-1", "forged"]])
      expect(() => f.manager.useAnswerPapers(id, ids)).toThrow();
    expect(() => f.manager.useAnswerPapers("other", ["src-1"])).toThrow();
    expect(f.manager.getSnapshot().active?.searchScope).toBeUndefined();
    f.manager.useAnswerPapers(id, ["src-0", "src-3", "src-2"]);
    expect(f.calls).toHaveLength(1);
    const before = f.manager.getSnapshot().active?.searchScope;
    items[1].deleted = true;
    expect(() => f.manager.useAnswerPapers(id, ["src-0", "src-1"])).toThrow();
    expect(f.manager.getSnapshot().active?.searchScope).toEqual(before);
    const running = f.send("Compare");
    await vi.waitFor(() => expect(f.calls).toHaveLength(2));
    expect(f.calls[1].context.scopeItemKeys).toEqual(["1:ITEMA", "1:ITEMC"]);
    expect(f.calls[1].context.refs.items.map((item: any) => item.itemKey)).toEqual([
      "ITEMA",
      "ITEMC",
    ]);
    expect(() => f.manager.useAnswerPapers(id, ["src-0"])).toThrow();
    f.finish(1);
    await running;
    items[0].deleted = true;
    await expect(f.send("Again")).rejects.toThrow("不可用");
    expect(f.calls).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps the active chat and edits intact when managing other history entries", async () => {
  const f = await fixture();
  const first = f.manager.getSnapshot().active!.id;
  f.manager.newConversation();
  const second = f.manager.getSnapshot().active!.id;
  f.manager.renameConversation(first, "Named first");
  f.manager.pinConversation(first, true);
  expect(f.manager.exportMarkdown(first)).toContain("Named first");
  expect(f.manager.getSnapshot().active!.id).toBe(second);
  expect(
    f.manager.getSnapshot().conversations.find((e) => e.id === first)?.pinned,
  ).toBe(true);
  const pending = f.send("Test");
  f.manager.renameConversation(second, "In progress");
  f.finish(0);
  await pending;
  expect(f.manager.getSnapshot().active!.title).toBe("In progress");
  await f.manager.deleteConversation(first);
  expect(() => f.manager.exportMarkdown(first)).toThrow();
});
