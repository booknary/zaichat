import { afterEach, expect, it, vi } from "vitest";
import { ContextManager, reconcileContext } from "../src/core/contextManager";

afterEach(() => vi.unstubAllGlobals());

function readerFixture() {
  const pdf = { libraryID: 1, key: "PDF00001", getField: () => "Synthetic PDF" };
  let selection = "first excerpt";
  const reader = {
    itemID: 42,
    _iframeWindow: { document: { getSelection: () => selection } },
  };
  vi.stubGlobal("Zotero", {
    Reader: { getByTabID: () => reader },
    Items: { get: () => pdf },
  });
  const manager = new ContextManager({
    ref: () => ({ libraryID: pdf.libraryID, itemKey: pdf.key }),
  } as any);
  const available = () => manager.getAvailable({} as any);
  return {
    pdf,
    manager,
    available,
    select: (value: string) => (selection = value),
    current: () => available().find((entry) => entry.kind === "selection")!,
  };
}

it("requires renewed consent when an equal-length selection changes in one PDF", () => {
  const f = readerFixture();
  const first = f.current();
  expect(first.id).not.toContain(first.ephemeralText);
  expect(f.current().id).toBe(first.id);
  expect(reconcileContext([first], f.available())).toEqual([first]);
  f.select("other excerpt");
  const next = f.current();
  expect(next.label).toBe(first.label);
  expect(next.id).not.toBe(first.id);
  expect(reconcileContext([first], f.available())).toEqual([]);
  expect(reconcileContext([first], [{ ...next, id: first.id }])).toEqual([]);
  const context = f.manager.build([next]);
  expect(context.ephemeralSelection).toBe("other excerpt");
  expect(JSON.stringify(context.refs)).not.toContain("other excerpt");
  expect(context.refs.hasEphemeralSelection).toBe(true);
  f.select("");
  expect(reconcileContext([next], f.available())).toEqual([]);
});

it("distinguishes libraries even for the same PDF key and excerpt", () => {
  const f = readerFixture();
  const first = f.current();
  f.pdf.libraryID = 2;
  expect(f.current().id).not.toBe(first.id);
  expect(reconcileContext([first], f.available())).toEqual([]);
});

it("updates checked metadata without adding new entries or removing earlier papers", () => {
  const old = {
    kind: "item" as const,
    id: "item:1:KEY",
    label: "Previous title",
    ref: { libraryID: 1, itemKey: "KEY", title: "Previous title" },
  };
  const current = {
    ...old,
    label: "New title",
    ref: { ...old.ref, title: "New title" },
  };
  const earlier = { kind: "collection" as const, id: "other", label: "Another" };
  const result = reconcileContext(
    [old, earlier],
    [current, ...readerFixture().available()],
  );
  expect(result).toEqual([current, earlier]);
  expect(result[0]).toBe(current);
  expect(old.ref.title).toBe("Previous title");
});

it("retains the existing limit on the selected excerpt", () => {
  const f = readerFixture();
  f.select("x".repeat(10001));
  expect(f.manager.build([f.current()]).ephemeralSelection).toHaveLength(10000);
});
