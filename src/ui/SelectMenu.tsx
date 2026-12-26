import React, { useLayoutEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { tabFromPopup } from "./dialogKeyboard";
import { useMenuText } from "./menuLocale";

type Choice = { value: string; label: string; disabled?: boolean };

// HTML selects in an adopted Zotero chrome root can paint duplicated native popups.
// Keep options in the same document as the trigger, including the detached chat.
export function SelectMenu({
  label,
  value,
  options,
  onChange,
  disabled,
  searchable = false,
  searchLabel = label,
  placeholder,
  tooltip,
}: {
  label: string;
  value: string;
  options: Choice[];
  onChange: (value: string) => void;
  disabled?: boolean;
  searchable?: boolean;
  searchLabel?: string;
  placeholder?: string;
  tooltip?: string;
}) {
  const id = useId();
  const t = useMenuText();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(value);
  const [position, setPosition] = useState<React.CSSProperties>({
    position: "absolute",
  });
  const term = query.trim().toLocaleLowerCase();
  const filtered =
    open && term
      ? options.filter((option) => option.label.toLocaleLowerCase().includes(term))
      : options;
  const index = filtered.findIndex(
    (option) => !option.disabled && option.value === active,
  );
  const highlighted =
    index >= 0 ? index : filtered.findIndex((option) => !option.disabled);
  const activeID = highlighted < 0 ? undefined : id + "-" + highlighted;
  const selected = options.find((option) => option.value === value);
  const close = (restore = false) => {
    setOpen(false);
    if (restore) trigger.current?.focus();
  };
  const choose = (option: Choice) => {
    if (option.disabled) return;
    // Task selection may deliberately move focus to the composer.
    close(true);
    onChange(option.value);
  };
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const button = trigger.current;
    const doc = button.ownerDocument!;
    const win = doc.defaultView!;
    const shell = button.closest(".zaichat-shell")!;
    const body = button.closest(".zaichat-model-body");
    const place = (event?: Event) => {
      if (event?.type === "scroll" && menu.current?.contains(event.target as Node))
        return;
      const bounds = shell.getBoundingClientRect();
      const rect = button.getBoundingClientRect();
      const visible = body?.getBoundingClientRect() || bounds;
      if (body && event?.type === "scroll") {
        if (rect.bottom < visible.top || rect.top > visible.bottom) {
          close();
          return;
        }
      }
      const width = Math.min(Math.max(rect.width, 230), shell.clientWidth - 16);
      const below = visible.bottom - rect.bottom - 8;
      const above = rect.top - visible.top - 8;
      const down = below >= Math.min(240, above);
      // Use the middle of a short dialog for the list, keeping both action bars visible.
      const cover = body && Math.max(below, above) < (searchable ? 168 : 100);
      const height = cover
        ? Math.max(0, visible.height - 8)
        : Math.max(50, Math.min(320, down ? below : above));
      setPosition({
        position: "absolute",
        width,
        maxHeight: height,
        left: Math.max(
          8,
          Math.min(
            rect.left - bounds.left - shell.clientLeft,
            shell.clientWidth - width - 8,
          ),
        ),
        top: cover
          ? visible.top - bounds.top + 4
          : down
            ? rect.bottom - bounds.top + 4
            : undefined,
        bottom: cover || down ? undefined : bounds.bottom - rect.top + 4,
      });
    };
    const outside = (event: Event) => {
      if (
        !button.contains(event.target as Node) &&
        !menu.current?.contains(event.target as Node)
      )
        close();
    };
    place();
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("focusin", outside, true);
    const observer = new win.ResizeObserver(() => place());
    observer.observe(button);
    observer.observe(shell);
    if (body) observer.observe(body);
    win.addEventListener("resize", place);
    doc.addEventListener("scroll", place, true);
    (
      menu.current?.querySelector(
        searchable ? "input" : '[role="listbox"]',
      ) as HTMLElement | null
    )?.focus({ preventScroll: true });
    return () => {
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("focusin", outside, true);
      observer.disconnect();
      win.removeEventListener("resize", place);
      doc.removeEventListener("scroll", place, true);
    };
  }, [open, searchable]);
  useLayoutEffect(() => {
    if (!open || !position.maxHeight) return;
    const list = menu.current?.querySelector<HTMLElement>('[role="listbox"]');
    const row = list?.querySelector<HTMLElement>('[data-active="true"]');
    if (!list || !row) return;
    const viewport = list.getBoundingClientRect();
    const option = row.getBoundingClientRect();
    if (option.top < viewport.top) list.scrollTop += option.top - viewport.top;
    else if (option.bottom > viewport.bottom)
      list.scrollTop += option.bottom - viewport.bottom;
  }, [activeID, open, position.maxHeight, query]);
  const keyboard = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key === "Tab") {
      close(true);
      if (trigger.current) tabFromPopup(event, trigger.current);
      return;
    }
    const enabled = filtered.filter((option) => !option.disabled);
    if (!enabled.length) return;
    const index = enabled.findIndex(
      (option) => option.value === filtered[highlighted]?.value,
    );
    let next: Choice | undefined;
    if (event.key === "ArrowDown") next = enabled[(index + 1) % enabled.length];
    if (event.key === "ArrowUp")
      next =
        enabled[
          (index < 0 ? enabled.length - 1 : index - 1 + enabled.length) % enabled.length
        ];
    if (!searchable && event.key === "Home") next = enabled[0];
    if (!searchable && event.key === "End") next = enabled[enabled.length - 1];
    if (next) {
      event.preventDefault();
      setActive(next.value);
    }
    if (
      event.key === "Enter" ||
      (event.key === " " &&
        (event.target as HTMLElement).getAttribute("role") === "listbox")
    ) {
      event.preventDefault();
      const option = enabled.find((entry) => entry.value === active) || enabled[0];
      choose(option);
    }
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        value={value}
        className="zaichat-select-trigger"
        role="combobox"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        title={tooltip || selected?.label || value}
        onClick={() => {
          setQuery("");
          setActive(value);
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            setQuery("");
            setActive(
              selected?.value ??
                (event.key === "ArrowUp"
                  ? options.filter((entry) => !entry.disabled).at(-1)?.value
                  : undefined) ??
                value,
            );
            setOpen(true);
          }
        }}
      >
        <span>{selected?.label || value || placeholder || label}</span>
        <span aria-hidden="true">⌄</span>
      </button>
      {open &&
        trigger.current &&
        createPortal(
          <div
            className="zaichat-select-menu"
            ref={menu}
            tabIndex={-1}
            role="presentation"
            style={position}
            onKeyDown={keyboard}
          >
            {searchable && (
              <input
                role="combobox"
                aria-expanded="true"
                aria-controls={id}
                aria-activedescendant={activeID}
                aria-label={searchLabel}
                placeholder={searchLabel}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive("");
                }}
              />
            )}
            <div
              id={id}
              role="listbox"
              tabIndex={-1}
              aria-label={label}
              aria-activedescendant={activeID}
            >
              {filtered.map((option, optionIndex) => (
                <button
                  type="button"
                  value={option.value}
                  role="option"
                  id={id + "-" + optionIndex}
                  key={option.value}
                  aria-selected={option.value === value}
                  disabled={option.disabled}
                  tabIndex={-1}
                  data-active={optionIndex === highlighted}
                  title={option.label}
                  onMouseMove={() => {
                    if (!option.disabled && active !== option.value)
                      setActive(option.value);
                  }}
                  onClick={() => choose(option)}
                >
                  <span>{option.label}</span>
                  <span aria-hidden="true">{option.value === value ? "✓" : ""}</span>
                </button>
              ))}
            </div>
            {!filtered.length && <div role="status">{t("No matching options")}</div>}
          </div>,
          trigger.current.closest(".zaichat-shell")!,
        )}
    </>
  );
}
