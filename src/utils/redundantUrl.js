const DOI = /\b10\.\d{4,}\S*\/\S/;
// Importers store the DOI in the extra field if the type of the item has no field for it
const DOI_IN_EXTRA = /^\s*DOI\s*:.*\b10\.\d{4,}\S*\/\S/m;

/**
 * Returns the item without its URL and access date if it has a DOI, which already identifies and
 * links the publication. Other items are returned as they are.
 */
export function withoutRedundantUrl(item) {
  if (!DOI.test(item.DOI ?? "") && !DOI_IN_EXTRA.test(item.extra ?? "")) return item;

  const result = { ...item };
  delete result.url;
  delete result.accessDate;
  return result;
}
