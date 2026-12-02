export const quickTasks = [
  {
    id: "find",
    label: "Find papers",
    prompt:
      "请在当前检索范围内查找与【填写主题或线索】相关的文献，说明匹配理由，并附可核对的来源。",
  },
  {
    id: "summarize",
    label: "Summarize papers",
    prompt:
      "请总结当前选定文献的研究问题、方法、主要发现和局限。区分摘要与全文证据；没有读到的内容请标明。",
  },
  {
    id: "compare",
    label: "Compare papers",
    prompt:
      "请比较当前选定文献在研究问题、材料、方法、主要结论和局限上的异同，以表格展示并标注来源；证据不足处写明未知。",
  },
  {
    id: "methods",
    label: "Check methods",
    prompt:
      "请核对当前选定文献如何研究【填写问题或方法】，提供支持结论的原文片段和来源，并说明实际读取范围。",
  },
] as const;

export function appendQuickTask(draft: string, prompt: string): string {
  return draft.trim() ? `${draft}\n\n${prompt}` : prompt;
}
