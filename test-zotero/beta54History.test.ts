import { missedSearchReport } from "../src/agent/conversationEvidence";
import { candidateCoverageText } from "../src/core/chatManager";
import { needsAttachmentAudit } from "../src/agent/toolRegistry";
import { methodScopeProblems } from "../src/agent/methodScope";

describe("Beta 54 search history and supplementary evidence", function () {
  it("keeps unknown ranks unknown and distinguishes current-plan previews in Zotero", function () {
    const report = missedSearchReport(
      [
        {
          id: "m",
          role: "assistant",
          createdAt: "2026-01-01",
          displayText: "Synthetic paper",
          sourceRefs: [
            {
              sourceID: "src-record",
              item: { libraryID: 1, itemKey: "SYNTH054" },
              label: "Synthetic calibration study",
            },
          ],
          agentEvents: [
            {
              id: "p",
              createdAt: "2026-01-01",
              type: "tool-result",
              name: "plan_search",
              summary: "Search completed",
            },
          ],
        },
      ],
      "为什么之前没有找到呢",
    );
    if (!report?.includes("无法判断漏检原因") || report.includes("综合排名第"))
      throw Error("Invented historical rank");
    const coverage = candidateCoverageText({ previewed: 7, total: 20, turnUnique: 11 });
    if (
      !coverage.includes("7/20") ||
      !coverage.includes("13 篇") ||
      !coverage.includes("11 篇")
    )
      throw Error("Mixed candidate denominators");
    if (
      !needsAttachmentAudit("这篇的SI里没有吗") ||
      !methodScopeProblems("正文有描述，不在 SI 里。", [], []).length
    )
      throw Error("Skipped SI evidence check");
  });
});
