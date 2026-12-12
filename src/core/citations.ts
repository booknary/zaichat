import type { SourceReference } from "./types";

export function paperKey(source: SourceReference) {
  return source.item.libraryID + ":" + source.item.itemKey;
}

export function groupSources(sources: SourceReference[]) {
  const groups = new Map<string, SourceReference[]>();
  for (const source of sources) {
    const key = paperKey(source);
    const group = groups.get(key) || [];
    group.push(source);
    groups.set(key, group);
  }
  return [...groups.values()];
}

// Match the persisted citation spellings, excluding code examples.
export function mapCitations(
  text: string,
  replace: (id: string, original: string) => string,
) {
  let fence = "";
  return text
    .split("\n")
    .map((line) => {
      const mark = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (
          mark &&
          mark[1][0] === fence[0] &&
          mark[1].length >= fence.length &&
          !mark[2].trim()
        )
          fence = "";
        return line;
      }
      if (mark) {
        fence = mark[1];
        return line;
      }
      return line.replace(
        /\x60[^\x60\n]+\x60|\[sourceID:\s*\[?(src-[a-zA-Z0-9_-]+)\]?\]|\[(src-[a-zA-Z0-9_-]+)\]|\b(src-[a-zA-Z0-9_-]+)/g,
        (original, a, b, c) =>
          a || b || c ? replace(a || b || c, original) : original,
      );
    })
    .join("\n");
}

// Numbers belong to papers. Each source ID still targets its exact passage.
export function citationIndex(text: string, sources: SourceReference[]) {
  const lookup = new Map(sources.map((s) => [s.sourceID, s]));
  const order = new Map<string, number>();
  const remember = (source: SourceReference) => {
    const key = paperKey(source);
    if (!order.has(key)) order.set(key, order.size + 1);
  };
  mapCitations(text, (id, token) => {
    const source = lookup.get(id);
    if (source) remember(source);
    return token;
  });
  const byID = new Map<string, { source: SourceReference; number: number }>();
  for (const source of lookup.values()) {
    remember(source);
    byID.set(source.sourceID, { source, number: order.get(paperKey(source))! });
  }
  const groups = groupSources([...lookup.values()]).sort(
    (a, b) => order.get(paperKey(a[0]))! - order.get(paperKey(b[0]))!,
  );
  return { groups, byID };
}
