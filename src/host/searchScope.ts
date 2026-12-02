import { ContextEnvelope, SearchScope, ZoteroObjectRef } from "../core/types";
import { selectedCollections } from "./collectionSelection";
import { isRegularItem } from "./itemTypes";

export const refKey = (ref: ZoteroObjectRef) => `${ref.libraryID}:${ref.itemKey}`;

export function captureSearchScope(
  kind: string,
  win: _ZoteroTypes.MainWindow,
): SearchScope | undefined {
  if (kind === "all") return undefined;
  const pane = win.ZoteroPane;
  if (kind === "collection") {
    const collections = selectedCollections(pane);
    if (
      collections.length !== 1 ||
      collections[0].libraryID !== Zotero.Libraries.userLibraryID
    )
      throw new Error("请先在我的文库中选中一个分类。");
    const c = collections[0];
    return { kind, collection: { libraryID: c.libraryID, key: c.key, name: c.name } };
  }
  if (kind !== "items") throw new Error("Unknown search scope");
  const items = new Map<string, ZoteroObjectRef>();
  for (let item of pane.getSelectedItems()) {
    if (item.parentItemID) item = Zotero.Items.get(item.parentItemID);
    if (
      !item ||
      item.deleted ||
      !isRegularItem(item) ||
      item.libraryID !== Zotero.Libraries.userLibraryID
    )
      continue;
    const ref = {
      libraryID: item.libraryID,
      itemKey: item.key,
      title: String(item.getField("title")),
    };
    items.set(refKey(ref), ref);
  }
  if (!items.size) throw new Error("请先在我的文库中选中文献，附件会归入所属文献。");
  return { kind, items: [...items.values()] };
}

export async function applySearchScope(
  context: ContextEnvelope,
): Promise<ContextEnvelope> {
  const scope = context.refs.searchScope;
  if (!scope) return context;
  let refs: ZoteroObjectRef[];
  if (scope.kind === "items") {
    refs = scope.items;
    for (const ref of refs) {
      const item = await Zotero.Items.getByLibraryAndKeyAsync(
        ref.libraryID,
        ref.itemKey,
      );
      if (
        !item ||
        item.deleted ||
        !isRegularItem(item) ||
        item.libraryID !== Zotero.Libraries.userLibraryID
      )
        throw new Error("范围内有文献已不可用，请重新选择检索范围。");
    }
    if (!refs.length) throw new Error("选中文献范围为空，请重新选择。");
  } else {
    const c = scope.collection;
    const collection = await Zotero.Collections.getByLibraryAndKeyAsync(
      c.libraryID,
      c.key,
    );
    if (
      c.libraryID !== Zotero.Libraries.userLibraryID ||
      !collection ||
      collection.deleted
    )
      throw new Error("检索分类已不可用，请重新选择范围。");
    const search = new Zotero.Search();
    (search as any).libraryID = c.libraryID;
    search.addCondition("collection", "is", c.key);
    search.addCondition("noChildren", "true");
    refs = [];
    for (const id of await search.search()) {
      const item = await Zotero.Items.getAsync(id);
      if (item && !item.deleted && isRegularItem(item))
        refs.push({ libraryID: item.libraryID, itemKey: item.key });
    }
  }
  const keys = refs.map(refKey);
  const allowed = new Set(keys);
  const filter = (values: ZoteroObjectRef[]) =>
    values.filter((ref) => scopeAllowsRef(ref, allowed));
  return {
    ...context,
    scopeItemKeys: keys,
    refs: {
      ...context.refs,
      items: scope.kind === "items" ? refs.slice(0, 20) : filter(context.refs.items),
      attachments: filter(context.refs.attachments),
      notes: filter(context.refs.notes),
      annotations: filter(context.refs.annotations),
      collections: scope.kind === "collection" ? [scope.collection] : [],
      hasEphemeralSelection: false,
    },
    ephemeralSelection: undefined,
  };
}

export function scopeAllowsRef(ref: ZoteroObjectRef, allowed?: Set<string>): boolean {
  if (!allowed) return true;
  let item = Zotero.Items.getByLibraryAndKey(ref.libraryID, ref.itemKey);
  if (!item || item.deleted) return false;
  while (item.parentItemID) {
    item = Zotero.Items.get(item.parentItemID);
    if (!item || item.deleted) return false;
  }
  return allowed.has(refKey({ libraryID: item.libraryID, itemKey: item.key }));
}

export async function filterScopeIDs(
  ids: number[],
  keys?: string[],
): Promise<number[]> {
  if (!keys) return ids;
  const allowed = new Set(keys);
  const filtered: number[] = [];
  for (const id of ids) {
    const item = await Zotero.Items.getAsync(id);
    if (!item) continue;
    if (item.parentItemID) await Zotero.Items.getAsync(item.parentItemID);
    if (scopeAllowsRef({ libraryID: item.libraryID, itemKey: item.key }, allowed))
      filtered.push(id);
  }
  return filtered;
}
