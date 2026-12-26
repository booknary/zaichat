import { ContextEnvelope, SearchScope, ZoteroObjectRef } from "../core/types";
import { selectedCollections } from "./collectionSelection";
import { isRegularItem } from "./itemTypes";
import { hostMenuText } from "./uiLocale";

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
  const t = hostMenuText();
  if (context.refs.hasEphemeralSelection || context.ephemeralSelection)
    throw new Error(
      t("Reader selection requires My Library scope. Remove it or change the scope."),
    );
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
  const attached = context.refs;
  const directItems = scope.kind === "items" ? refs.slice(0, 20) : attached.items;
  const excluded: string[] = [];
  const check = (label: string, count: number) => {
    if (count) excluded.push(`${t(label)} × ${count}`);
  };
  const outside = (ref: ZoteroObjectRef) => !scopeAllowsRef(ref, allowed);
  check(
    "Item",
    attached.items.filter(
      (ref) =>
        !allowed.has(refKey(ref)) || (scope.kind === "collection" && outside(ref)),
    ).length,
  );
  check("Attachment", attached.attachments.filter(outside).length);
  check("Note", attached.notes.filter(outside).length);
  check("Annotation", attached.annotations.filter(outside).length);
  check(
    "Collection",
    attached.collections.filter(
      (c) =>
        scope.kind !== "collection" ||
        c.libraryID !== scope.collection.libraryID ||
        c.key !== scope.collection.key,
    ).length,
  );
  if (excluded.length)
    throw new Error(
      t(
        "Some checked context cannot be attached in this scope ({details}). Uncheck it or change the scope.",
        { details: excluded.join(", ") },
      ),
    );
  if (scope.kind === "items") {
    const directKeys = new Set(directItems.map(refKey));
    if (attached.items.some((ref) => !directKeys.has(refKey(ref))))
      throw new Error(
        t(
          "Only the first 20 selected papers can be attached directly. Uncheck later papers or narrow the scope.",
        ),
      );
  }
  return {
    ...context,
    scopeItemKeys: keys,
    refs: {
      ...attached,
      items: directItems,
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
