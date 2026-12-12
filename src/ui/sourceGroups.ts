import { SourceReference } from "../core/types";

export { groupSources } from "../core/citations";

export function evidenceGroups(sources: SourceReference[]) {
  const groups: Array<{ source: SourceReference; ids: string[] }> = [];
  for (const source of sources) {
    if (!source.snippet?.trim()) continue;
    const duplicate = groups.find(
      (entry) =>
        entry.source.field === source.field &&
        entry.source.attachment?.libraryID === source.attachment?.libraryID &&
        entry.source.attachment?.itemKey === source.attachment?.itemKey &&
        entry.source.position?.start === source.position?.start &&
        entry.source.position?.end === source.position?.end &&
        entry.source.snippet === source.snippet,
    );
    if (duplicate) duplicate.ids.push(source.sourceID);
    else groups.push({ source, ids: [source.sourceID] });
  }
  return groups;
}
