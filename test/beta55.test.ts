import { it, expect } from "vitest";
import { quickTasks, userView, displayTitle, taskText } from "../src/core/quickTasks";
import {
  candidateCoverageText,
  answerView,
  answerMarkdown,
  answerNoteHTML,
} from "../src/core/answerExport";
import { buildProviderMessages } from "../src/agent/agentRunner";
import { shortIdentifier, identifierMatch } from "../src/agent/identifier";
import { finalRunStatus } from "../src/core/chatManager";
import { ToolRegistry } from "../src/agent/toolRegistry";
import type { StoredMessage, AgentRun, ChatConversation } from "../src/core/types";

it("separates editable questions, task instructions and legacy auto titles", () => {
  for (const task of quickTasks) {
    for (const displayText of [
      task.legacy + "\nAn actual question",
      "An actual question\n\n" + task.legacy,
    ]) {
      const msg: StoredMessage = {
        id: "1",
        role: "user",
        createdAt: "now",
        displayText,
      };
      const chat = {
        title: displayText.slice(0, 60),
        messages: [msg],
      } as ChatConversation;
      const shown = userView(msg);
      expect(shown).toMatchObject({
        displayText: "An actual question",
        quickTask: task.id,
      });
      expect(displayTitle(chat)).toBe("An actual question");
      expect(displayTitle({ ...chat, title: "Manual" })).toBe("Manual");
      expect(msg.displayText).toBe(displayText);
      const request = buildProviderMessages(
        [shown],
        {
          refs: {
            items: [],
            collections: [],
            attachments: [],
            annotations: [],
            notes: [],
          },
        } as any,
        "system",
      ).at(-1)!;
      expect(request.content).toContain(taskText("An actual question", task.id));
      expect(request.content).not.toContain("【填写");
    }
  }
});
it("keeps counts per answer, strips only valid historical footers and supports opt-in export", () => {
  const counts = { previewed: 9, total: 30, turnUnique: 15 };
  const footer = candidateCoverageText(counts);
  const original: StoredMessage = {
    id: "a",
    role: "assistant",
    createdAt: "now",
    displayText: "Result\n\n" + footer,
  };
  const clean = answerView(original);
  expect(clean).toMatchObject({ displayText: "Result", candidateCoverage: counts });
  expect(answerMarkdown(original)).toBe("Result");
  expect(answerMarkdown(clean, true)).toBe(original.displayText);
  expect(answerNoteHTML(original)).not.toContain("检索记录");
  expect(answerNoteHTML(clean, true)).toContain(footer);
  const other = { ...original, displayText: original.displayText + " More" };
  expect(answerView(other)).toBe(other);
});
it("classifies identifiers without mistaking a variant or a substring for the literal", () => {
  expect(shortIdentifier("请查找 ABC-D2 相关文献")).toBe("ABC-D2");
  expect(shortIdentifier("MyTool")).toBe("MyTool");
  expect(shortIdentifier("How do I compare ABC with DEF?")).toBeUndefined();
  expect(shortIdentifier("2024")).toBeUndefined();
  expect(identifierMatch("ABC-D2", "abc-d2.")).toBe("literal");
  for (const sep of ["–", "‑", " ", "−", "  "])
    expect(identifierMatch("ABC-D2", "ABC" + sep + "D2")).toBe("separator-variant");
  expect(identifierMatch("ABC-D2", "XABC-D2 ABC-D22 ABC")).toBe("none");
});
it("requires a full first answer, classifies a successful resubmission and preserves real failures", async () => {
  const registry = new ToolRegistry({} as any);
  const result = await registry.execute(
    {
      name: "finish_answer",
      id: "a",
      arguments: { sourceIDs: [], evidenceInsufficient: true, evidenceFacts: [] },
    },
    {} as any,
  );
  expect(result.ok).toBe(false);
  expect(result.content).toMatchObject({
    draftRetained: false,
    recovery: { kind: "repair-parameters" },
  });
  expect(result.summary).toBe("First answer requires nonempty text");
  const run = {
    status: "completed",
    events: [{ type: "error", name: "finish_answer", summary: result.summary }],
  } as AgentRun;
  expect(finalRunStatus(run)).toBe("Completed with tool errors");
  run.events.push({
    type: "tool-result",
    name: "finish_answer",
    status: "completed",
    summary: "Answer completed",
    id: "2",
    createdAt: "now",
  });
  expect(finalRunStatus(run)).toBe("Completed after answer repair");
  run.partialEvidence = true;
  expect(finalRunStatus(run)).toBe("Partial evidence");
  run.events.push({ ...run.events[0], name: "read_abstracts" });
  expect(finalRunStatus(run)).toBe("Completed with tool errors");
});
