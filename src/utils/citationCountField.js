// Separate from citationCounts.js, because the translate engine uses this file: importing
// duplicates.js there would be circular, which breaks the initialization of Zotero.

/**
 * Adds the citation counts of the items to their exported entries, using the field of JabRef.
 *
 * @param {string} bibtex the entries of the items, in the same order
 */
export function writeCitationCounts(bibtex, items) {
  let index = 0;
  return bibtex.replace(/^@\w+\{[^,\s]*(?=,)/gm, (start) => {
    const count = items[index++]?.citationCount;
    return Number.isInteger(count) ? `${start},\n\tcitationcount = {${count}}` : start;
  });
}
