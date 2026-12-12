import { quickTasks } from "../core/quickTasks";
import type { QuickTaskID } from "../core/types";
export { quickTasks };
export function taskLabel(id: QuickTaskID) {
  return quickTasks.find((task) => task.id === id)?.label || "Quick tasks";
}
