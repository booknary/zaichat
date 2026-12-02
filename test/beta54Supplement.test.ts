import { expect, it } from "vitest";
import { ToolRegistry } from "../src/agent/toolRegistry";

it("requires an attachment inventory for a bare SI question even with a main-text citation", async () => {
  const paper = { libraryID: 1, itemKey: "PAPER001" };
  const source = {
    sourceID: "src-main",
    item: paper,
    label: "Synthetic calibration",
    attachment: { libraryID: 1, itemKey: "MAIN0001" },
    field: "fulltext",
    snippet: "We calibrated measurements with a standard.",
  };
  const registry = new ToolRegistry({
    listAttachments: async () => ({
      items: [],
      totalAvailable: 0,
      nextOffset: null,
      offset: 0,
    }),
  } as any);
  (registry as any).sourceWhitelist.set(source.sourceID, source);
  const run = (name: string, args: object) =>
    registry.execute({ id: "call", name, arguments: args }, {
      userQuery: "这篇文章的SI里没有吗",
      context: { refs: { items: [paper], attachments: [] } },
      evidenceBudget: { remainingChars: 60000 },
    } as any);
  const answer = (text: string) =>
    run("finish_answer", {
      answer: text + " [src-main]",
      sourceIDs: ["src-main"],
      evidenceInsufficient: false,
    });
  const unsupported = "校准步骤写在正文，不在 SI 里。";
  const initial = await answer(unsupported);
  expect(initial.ok).toBe(false);
  expect((initial.content as any).missingInventories).toContainEqual(paper);
  expect((await run("list_attachments", { ref: paper })).ok).toBe(true);
  expect((await answer(unsupported)).ok).toBe(false);
  expect((await answer("SI 里放的是结果表。")).ok).toBe(false);
  expect((await answer("正文记录了校准。补充材料是否也有描述，尚未核实。")).ok).toBe(
    true,
  );
});
