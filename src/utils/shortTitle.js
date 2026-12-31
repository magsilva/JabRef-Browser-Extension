/**
 * Stops Zotero from deriving a short title from the title, i.e. the part before the first colon or
 * up to the first question mark. Short titles provided by the website are kept.
 *
 * Zotero only derives it if the field is undefined, and drops empty fields afterwards.
 */
export function disableDerivedShortTitles(sandbox) {
  const itemDone = sandbox._itemDone;
  sandbox._itemDone = function (translate, item) {
    item.shortTitle ??= "";
    return itemDone.call(this, translate, item);
  };
}
