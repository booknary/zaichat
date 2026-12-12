import type { ChatConversation, QuickTaskID, StoredMessage } from "./types";

export const quickTasks = [
  {
    id: "find",
    label: "Find papers",
    hint: "Enter a topic, title or acronym…",
    prompt: "请在当前检索范围内按以下线索查找文献，说明匹配理由并附可核对的来源。",
    legacy:
      "请在当前检索范围内查找与【填写主题或线索】相关的文献，说明匹配理由，并附可核对的来源。",
  },
  {
    id: "summarize",
    label: "Summarize papers",
    hint: "Which papers or findings should I summarize?",
    prompt: "请总结指定文献的研究问题、方法、主要发现和局限，区分摘要与全文证据。",
    legacy:
      "请总结当前选定文献的研究问题、方法、主要发现和局限。区分摘要与全文证据；没有读到的内容请标明。",
  },
  {
    id: "compare",
    label: "Compare papers",
    hint: "Which papers or aspects should I compare?",
    prompt:
      "请比较指定文献的研究问题、材料、方法、主要结论和局限，以表格展示并标注来源，证据不足处写明未知。",
    legacy:
      "请比较当前选定文献在研究问题、材料、方法、主要结论和局限上的异同，以表格展示并标注来源；证据不足处写明未知。",
  },
  {
    id: "methods",
    label: "Check methods",
    hint: "Which method should I check?",
    prompt: "请核对下列问题或方法，提供支持结论的原文片段和来源，并说明实际读取范围。",
    legacy:
      "请核对当前选定文献如何研究【填写问题或方法】，提供支持结论的原文片段和来源，并说明实际读取范围。",
  },
] as const;

export function taskText(text: string, id?: QuickTaskID): string {
  const task = quickTasks.find((t) => t.id === id);
  return task ? task.prompt + "\n" + text : text;
}

// Only recognize whole template lines added by older clients.
export function userView(message: StoredMessage): StoredMessage {
  if (message.role !== "user" || message.quickTask) return message;
  const lines = message.displayText.split(/\r?\n/);
  const task = quickTasks.find((t) => lines.some((line) => line.trim() === t.legacy));
  if (!task) return message;
  const text = lines
    .filter((line) => line.trim() !== task.legacy)
    .join("\n")
    .trim();
  return text ? { ...message, quickTask: task.id, displayText: text } : message;
}

export function displayTitle(chat: ChatConversation) {
  const first = chat.messages[0];
  if (!first || first.role !== "user" || chat.title !== first.displayText.slice(0, 60))
    return chat.title;
  return userView(first).displayText.slice(0, 60);
}
