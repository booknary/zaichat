import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolRegistry } from "../src/agent/toolRegistry";
import { ZoteroRetriever } from "../src/host/zoteroRetriever";

afterEach(() => vi.unstubAllGlobals());

const ref = { libraryID: 1, itemKey: "PAPER001" };
const highlight = {
  libraryID: 1,
  key: "MARK0001",
  annotationText: "First highlight",
  annotationComment: "Comment",
};

function library(children: object[]) {
  const attachments = children.map((child, index) => ({
    id: index + 1,
    key: `CHILD00${index}`,
    libraryID: 1,
    itemType: "attachment",
    getField: () => "Attachment",
    ...child,
  }));
  const paper = {
    id: 99,
    key: ref.itemKey,
    libraryID: 1,
    getField: (field: string) => (field === "title" ? "Example paper" : ""),
    getAttachments: () => attachments.map((entry) => entry.id),
  };
  const get = (id: number) => attachments.find((entry) => entry.id === id);
  const logError = vi.fn();
  const loadDataTypes = vi.fn(async () => {});
  vi.stubGlobal("Zotero", {
    Items: {
      getByLibraryAndKey: (_lib: number, key: string) =>
        [paper, ...attachments].find((entry) => entry.key === key),
      get,
      getAsync: async (id: number) => get(id),
      loadDataTypes,
    },
    ItemTypes: { getName: () => "annotation" },
    logError,
  });
  return { retriever: new ZoteroRetriever(), logError, loadDataTypes };
}

function read(retriever: ZoteroRetriever, remainingChars = 12000) {
  return new ToolRegistry(retriever).execute(
    { id: "read", name: "list_item_annotations", arguments: { ref } },
    {
      conversationID: "test",
      context: {
        refs: {
          items: [ref],
          notes: [],
          attachments: [],
          annotations: [],
          collections: [],
        },
      },
      maxAttachments: 20,
      evidenceBudget: { remainingChars },
    },
  );
}

describe("annotation isolation", () => {
  it("skips non-reader attachments without suppressing or mislabeling readable ones", async () => {
    const unsupported = vi.fn(() => {
      throw new Error("Unexpected annotation read");
    });
    const { retriever, logError, loadDataTypes } = library([
      { isFileAttachment: () => false, getAnnotations: unsupported },
      { attachmentReaderType: undefined, getAnnotations: unsupported },
      { attachmentReaderType: "pdf", getAnnotations: () => [highlight] },
      {
        attachmentReaderType: "epub",
        getAnnotations: () => [{ key: "MARK0002", annotationComment: "Note" }],
      },
      {
        attachmentReaderType: "snapshot",
        getAnnotations: () => [{ key: "MARK0003", annotationText: "Snapshot" }],
      },
    ]);
    const items = await retriever.listAnnotations(ref);
    expect(items.map((item) => item.text)).toEqual([
      "First highlight — Comment",
      "Note",
      "Snapshot",
    ]);
    expect(loadDataTypes).toHaveBeenCalledWith([highlight], ["annotation"]);
    const found = await retriever.getItems([ref]);
    expect(found.items[0].readWarnings).toEqual([]);
    expect(found.items[0].attachmentRefs).toHaveLength(5);
    expect(await retriever.listAnnotations({ ...ref, itemKey: "CHILD000" })).toEqual(
      [],
    );
    expect(unsupported).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("retains healthy siblings and marks a degraded field once per document", async () => {
    const fail = () => {
      throw new Error("Synthetic private content");
    };
    const { retriever, logError } = library([
      { getAnnotations: fail },
      {
        getAnnotations: () => [
          {
            key: "BROKEN",
            get annotationText() {
              return fail();
            },
          },
          highlight,
        ],
      },
      { getAnnotations: fail },
    ]);
    const found = await retriever.getItems([ref]);
    expect(found.items[0].readWarnings).toEqual(["annotations"]);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0].message).toMatch(/2 attachment.*1 annotation/);
    expect(logError.mock.calls[0][0].message).not.toContain("private");
    const result = await read(retriever);
    expect(result.content).toMatchObject({
      readWarnings: ["annotations"],
      items: [{ text: "First highlight — Comment" }],
      evidenceDelivery: "delivered",
    });
    expect(result.resultCount).toBe(1);
    const capped = await read(retriever, 5);
    expect(capped.content).toMatchObject({
      readWarnings: ["annotations"],
      items: [],
      evidenceDelivery: "budget-truncated",
    });
    expect(capped.evidenceCharsUsed).toBe(5);
  });

  it("distinguishes unavailable annotations from a successful empty read", async () => {
    const empty = await read(library([{ getAnnotations: () => [] }]).retriever);
    expect(empty.content).toMatchObject({ evidenceDelivery: "no-matches" });
    const broken = await read(library([{ getAnnotations: () => [false] }]).retriever);
    expect(broken.content).toMatchObject({
      evidenceDelivery: "read-incomplete",
      readWarnings: ["annotations"],
      items: [],
    });
  });
});
