import { afterEach, expect, it, vi } from "vitest";
import { normalizeQuery } from "../src/retrieval/ranking";
import { ZoteroRetriever } from "../src/host/zoteroRetriever";

afterEach(() => vi.unstubAllGlobals());

function fixture() {
  const items = Array.from({ length: 80 }, (_, i) => ({
    id: i + 1,
    key: "P" + (i + 1),
    libraryID: 1,
    deleted: false,
    isRegularItem: () => true,
    getField: (field: string) =>
      field === "title"
        ? "Coastal variation in alpine waters " + (i + 1)
        : field === "abstractNote"
          ? i % 3
            ? "Seasonal coastal habitat"
            : "Temperature variation"
          : "",
    getAttachments: () => [],
  }));
  const files = items.slice(0, 3).map((p) => ({
    id: 100 + p.id,
    key: "A" + p.id,
    libraryID: 1,
    parentItemID: p.id,
    isAttachment: () => true,
    getField: () => "Supplement",
  }));
  const all = [...items, ...files];
  const calls: string[] = [];
  const get = (id: number) => all.find((i) => i.id === id);
  const getAsync = vi.fn(async (id: number) => get(id));
  const failures = new Set<string>();
  vi.stubGlobal("Zotero", {
    Libraries: { userLibraryID: 1 },
    ItemTypes: { getName: () => "journalArticle" },
    Items: {
      get,
      getAsync,
      getByLibraryAndKey: (library: number, key: string) =>
        all.find((i) => i.libraryID === library && i.key === key),
    },
    logError: vi.fn(),
    Search: class {
      field = "";
      op = "";
      term = "";
      addCondition(field: string, op: string, term: string) {
        if (field !== "noChildren") Object.assign(this, { field, op, term });
      }
      async search() {
        const key = [this.field, this.op, this.term].join(":");
        calls.push(key);
        if (failures.delete(key)) throw new Error("Transient failure");
        if (this.field === "title") return this.op === "is" ? [] : [3, 2];
        if (this.field === "fulltextContent") return files.map((f) => f.id);
        return items.map((item) => item.id);
      }
    },
  });
  const semantic = {
    searchPapers: vi.fn(async () =>
      [1, 3, 6].map((id) => ({
        libraryID: 1,
        itemKey: "P" + id,
        score: 1 - id / 10,
        sourceFields: ["abstract" as const],
      })),
    ),
  };
  const query = {
    ...normalizeQuery({
      required: [["coastal", "variation", "temperature", "seasonal"]],
      exactTitles: [
        "Coastal variation in alpine waters",
        "Seasonal variation in alpine waters",
      ],
      limit: 50,
    }),
    scopeItemKeys: items.filter((p) => p.id % 2).map((p) => "1:" + p.key),
  };
  return {
    items,
    query,
    calls,
    getAsync,
    failures,
    semantic,
    retriever: new ZoteroRetriever(semantic),
  };
}

it("checks membership once per unique metadata hit without losing route provenance", async () => {
  const f = fixture();
  const found = await (f.retriever as any).recallRegularItems(1, f.query);
  expect(f.calls.length).toBeGreaterThan(3);
  expect(found.ids.map((id: number) => "1:P" + id)).toEqual(f.query.scopeItemKeys);
  expect([...found.provenanceByID.get(1)]).toEqual(["metadata", "abstract", "tag"]);
  expect(found.provenanceByID.has(2)).toBe(false);
  console.log(
    "Scoped metadata: " +
      f.calls.length +
      " field queries, " +
      f.getAsync.mock.calls.length +
      " host loads for " +
      f.items.length +
      " distinct hits",
  );
  expect(f.getAsync).toHaveBeenCalledTimes(f.items.length);
});

it("reuses exact title and fulltext searches on expansion and revision without reusing stale ranks or sources", async () => {
  const f = fixture();
  const initial = await f.retriever.searchLibrary(f.query, "", { deferFulltext: true });
  const priorRoutes = f.semantic.searchPapers.mock.calls.length;
  const expanded = await f.retriever.searchLibrary(f.query);
  const revised = await f.retriever.searchLibrary({ ...f.query, yearMin: 2000 });
  const byField = (field: string) => f.calls.filter((c) => c.startsWith(field + ":"));
  const title = byField("title");
  const fulltext = byField("fulltextContent");
  console.log(
    "Three staged calls: title=" + title.length + ", fulltext=" + fulltext.length,
  );
  expect(title.length).toBeGreaterThan(0);
  expect(fulltext.length).toBeGreaterThan(0);
  expect(title.length).toBe(new Set(title).size);
  expect(fulltext.length).toBe(new Set(fulltext).size);
  expect(f.semantic.searchPapers).toHaveBeenCalledTimes(priorRoutes);
  expect(initial.items.some((i) => i.provenance?.includes("fulltext"))).toBe(false);
  expect(expanded.items.some((i) => i.provenance?.includes("fulltext"))).toBe(true);
  expect(expanded.items).toHaveLength(40);
  expect(revised.items).toHaveLength(0);
  const cold = await new ZoteroRetriever(f.semantic).searchLibrary(f.query);
  const candidates = (r: typeof cold) =>
    r.items.map((i) => ({ ...i, sourceID: undefined }));
  expect(candidates(expanded)).toEqual(candidates(cold));
  expect(expanded.trace).toEqual(cold.trace);
  expect(expanded.routeTrace).toEqual(cold.routeTrace);
  expect(expanded.sources[0].sourceID).not.toEqual(cold.sources[0].sourceID);
  const other = await f.retriever.searchLibrary({
    ...f.query,
    scopeItemKeys: ["1:P2"],
  });
  expect(other.items.map((i) => i.item.itemKey)).toEqual(["P2"]);
  expect(other.items[0].provenance).toContain("fulltext");
  f.retriever.resetEvidenceSession();
  f.calls.length = 0;
  f.items[0].deleted = true;
  const refreshed = await f.retriever.searchLibrary(f.query);
  expect(refreshed.items.some((i) => i.item.itemKey === "P1")).toBe(false);
  expect(byField("title")).toEqual(title);
  expect(byField("fulltextContent")).toEqual(fulltext);
});

it("discards failed title requests instead of caching the rejection", async () => {
  const f = fixture();
  const path = "title:is:" + f.query.exactTitles![0];
  f.failures.add(path);
  await f.retriever.searchLibrary(f.query, "", { deferFulltext: true });
  await f.retriever.searchLibrary(f.query);
  expect(f.calls.filter((c) => c === path)).toHaveLength(2);
});
