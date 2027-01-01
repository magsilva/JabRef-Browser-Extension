/**
 * Returns the item without its copyright statement or license, which Zotero exports as `copyright`
 * (BibTeX) or `rights` (BibLaTeX). Items without one are returned as they are.
 */
export function withoutCopyright(item) {
  if (!("rights" in item)) return item;

  const { rights: _, ...result } = item;
  return result;
}
