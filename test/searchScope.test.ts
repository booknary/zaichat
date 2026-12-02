import { afterEach, expect, it, vi } from "vitest";
import {
  applySearchScope,
  captureSearchScope,
  filterScopeIDs,
} from "../src/host/searchScope";
import { DirectReader } from "../src/host/directReader";
import { ZoteroRetriever } from "../src/host/zoteroRetriever";
import { ToolRegistry } from "../src/agent/toolRegistry";
import { answerMarkdown, answerNoteHTML } from "../src/core/answerExport";
import type { StoredMessage } from "../src/core/types";

afterEach(() => vi.unstubAllGlobals());
function fixture() {
  const items = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    libraryID: 1,
    key: `PAPER${i + 1}`,
    parentItemID: 0,
    isRegularItem: () => true,
    getField: (name: string) => (name === "title" ? `Synthetic paper ${i + 1}` : ""),
    getCreators: () => [{ firstName: "Sam", lastName: "Example", creatorTypeID: 1 }],
  }));
  items.push({
    ...items[0],
    id: 31,
    key: "PDF",
    parentItemID: 30,
    isRegularItem: () => false,
  });
  const conditions: unknown[][] = [];
  const collection = {
    libraryID: 1,
    key: "COLLECT1",
    name: "Synthetic collection",
    deleted: false,
  };
  const host = {
    Libraries: { userLibraryID: 1 },
    CreatorTypes: { getID: () => 1 },
    Items: {
      get: (id: number) => items.find((item) => item.id === id),
      getAsync: async (id: number) => items.find((item) => item.id === id),
      getByLibraryAndKey: (library: number, key: string) =>
        items.find((item) => item.key === key && item.libraryID === library),
      getByLibraryAndKeyAsync: async (library: number, key: string) =>
        items.find((item) => item.key === key && item.libraryID === library),
      loadDataTypes: vi.fn(),
    },
    Collections: { getByLibraryAndKeyAsync: async () => collection },
    Search: class {
      local: string[] = [];
      addCondition(...args: string[]) {
        conditions.push(args);
        this.local.push(args[0]);
      }
      async search() {
        return this.local.includes("collection")
          ? [30]
          : items.slice(0, 30).map((item) => item.id);
      }
    },
    logError: vi.fn(),
  };
  vi.stubGlobal("Zotero", host);
  const refs = {
    items: [],
    attachments: [],
    notes: [],
    annotations: [],
    collections: [],
  };
  return { host, items, collection, conditions, refs };
}

it("captures parents and keeps the scope stable when host selection changes", async () => {
  const f = fixture();
  let selected = [f.items[30], f.items[29]];
  const win = { ZoteroPane: { getSelectedItems: () => selected } } as any;
  const scope = captureSearchScope("items", win)!;
  selected = [f.items[0]];
  const context = await applySearchScope({ refs: { ...f.refs, searchScope: scope } });
  expect(context.scopeItemKeys).toEqual(["1:PAPER30"]);
  expect(await filterScopeIDs([1, 30, 31], context.scopeItemKeys)).toEqual([30, 31]);
  expect(await filterScopeIDs([1, 30], [])).toEqual([]);
  expect(await filterScopeIDs([1, 30])).toEqual([1, 30]);
});

it("resolves exact collection membership and rejects removed collections", async () => {
  const f = fixture();
  const refs = {
    ...f.refs,
    searchScope: { kind: "collection" as const, collection: f.collection },
  };
  expect((await applySearchScope({ refs })).scopeItemKeys).toEqual(["1:PAPER30"]);
  expect(f.conditions).toContainEqual(["collection", "is", "COLLECT1"]);
  expect(f.conditions.some((c) => c[0] === "recursive")).toBe(false);
  f.collection.deleted = true;
  await expect(applySearchScope({ refs })).rejects.toThrow("不可用");
});

it("filters author matches before pagination and leaves unrestricted reads unchanged", async () => {
  fixture();
  const reader = new DirectReader();
  expect((await reader.authors(["Example"], "any", 0)).total).toBe(30);
  const scoped = await reader.authors(["Example"], "any", 0, ["1:PAPER30"]);
  expect(scoped.total).toBe(1);
  expect(scoped.records[0].item.itemKey).toBe("PAPER30");
});

it("filters metadata before candidate limits, including an empty scope", async () => {
  fixture();
  const retriever = new ZoteroRetriever() as any;
  const query = {
    required: [],
    optional: [],
    excluded: [],
    limit: 18,
    scopeItemKeys: ["1:PAPER30"],
  };
  const found = await retriever.recallRegularItems(1, query);
  expect(found.ids).toEqual([30]);
  expect(
    (await retriever.recallRegularItems(1, { ...query, scopeItemKeys: [] })).ids,
  ).toEqual([]);
});

it("blocks out-of-scope tool reads and cannot escape through earlier context", async () => {
  fixture();
  const getItems = vi.fn(async () => ({ items: [], sources: [] }));
  const registry = new ToolRegistry({ getItems } as any);
  const context: any = {
    conversationID: "scope",
    userQuery: "follow up",
    maxAttachments: 20,
    evidenceBudget: { remainingChars: 60000 },
    context: { scopeItemKeys: ["1:PAPER30"], refs: { items: [], attachments: [] } },
    previousItems: [{ libraryID: 1, itemKey: "PAPER1" }],
  };
  const blocked = await registry.execute(
    {
      id: "blocked",
      name: "get_items",
      arguments: { refs: [{ libraryID: 1, itemKey: "PAPER1" }] },
    },
    context,
  );
  expect(blocked.ok).toBe(false);
  expect(getItems).not.toHaveBeenCalled();
  const read = await registry.execute(
    {
      id: "previous",
      name: "get_current_context",
      arguments: { includePrevious: true },
    },
    context,
  );
  expect(read.ok).toBe(true);
  expect(getItems).not.toHaveBeenCalled();
});

it("copies only one answer with citation mapping and escapes note HTML", () => {
  const message: StoredMessage = {
    id: "m",
    role: "assistant",
    createdAt: "now",
    displayText: 'P<0.01 and effect>1 [S1] <img src=x onerror="bad()">',
    sourceRefs: [
      {
        sourceID: "S1",
        item: { libraryID: 1, itemKey: "PAPER30" },
        label: '<img src=x onerror="bad()">Synthetic',
        snippet: "Observed result",
        field: "fulltext",
        position: { start: 10, end: 30 },
      },
    ],
  };
  const text = answerMarkdown(message),
    html = answerNoteHTML(message);
  expect(text).toContain("[S1]");
  expect(text).toContain("zotero://select/library/items/PAPER30");
  expect(text).toContain("Observed result");
  expect(text).toContain("chars 10–30");
  expect(html).not.toContain("<img");
  expect(html).toContain("P&lt;0.01 and effect&gt;1");
  expect(html).toContain('<a href="zotero://select/library/items/PAPER30">');
});
