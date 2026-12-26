import type { KeyboardEvent } from "react";

// Do not include controls hidden by a closed details element or a collapsed section.
function controlsIn(dialog: HTMLElement) {
  return [
    ...dialog.querySelectorAll<HTMLElement>(
      "button,input,select,textarea,summary,a[href],[tabindex]",
    ),
  ].filter(
    (node) =>
      node.tabIndex >= 0 &&
      !node.matches(":disabled") &&
      node.getClientRects().length > 0,
  );
}

export function handleDialogKey(event: KeyboardEvent<HTMLElement>, close: () => void) {
  if (
    event.defaultPrevented ||
    event.nativeEvent.isComposing ||
    event.keyCode === 229 ||
    !event.currentTarget.contains(event.target as Node)
  )
    return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close();
    return;
  }
  if (event.key !== "Tab") return;
  const controls = controlsIn(event.currentTarget);
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) return;
  if (event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

// A portalled option list is outside its dialog in the DOM. Tab must advance
// from the trigger in dialog order, not jump into the Zotero window behind it.
export function tabFromPopup(event: KeyboardEvent, trigger: HTMLElement) {
  const dialog = trigger.closest('[role="dialog"]') as HTMLElement | null;
  if (!dialog) return;
  const controls = controlsIn(dialog);
  const index = controls.indexOf(trigger);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  controls[
    (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length
  ].focus();
}
