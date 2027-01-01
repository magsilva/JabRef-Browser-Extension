// Also matches the addresses of library proxies, e.g. www-sciencedirect-com.proxy.example.org
const SCIENCE_DIRECT = /(^|[.-])science-?direct[.-]com([.-]|$)/i;
// A single number such as 3, e0112255 or 045301R, but no range or list of pages
const SINGLE_NUMBER = /^(?=.*\d)[a-z\d.]+$/i;

/**
 * Many journals and proceedings number their papers instead of their pages. Websites then provide
 * the number of the paper as its page. Completes it with the pages of the paper, e.g. 3:1-20.
 *
 * Papers of ScienceDirect without issue are an exception: the number is moved to the issue, which
 * is exported as `number`, and the pages are e.g. 1-20, or missing if the length is unknown.
 *
 * @param {(item: object) => Promise<number>} countPages returns the number of pages of the PDF
 */
export async function completePages(items, pageUrl, countPages) {
  const isScienceDirect = SCIENCE_DIRECT.test(new URL(pageUrl).hostname);
  for (const item of items) {
    if (!["journalArticle", "conferencePaper"].includes(item.itemType)) continue;
    const paperNumber = String(item.pages ?? "").trim();
    if (!SINGLE_NUMBER.test(paperNumber)) continue;

    const length = await getLength(item, countPages);
    if (
      isScienceDirect &&
      item.itemType === "journalArticle" &&
      !item.issue &&
      /^\d+$/.test(paperNumber)
    ) {
      item.issue = paperNumber;
      if (length) item.pages = `1-${length}`;
      else delete item.pages;
    } else if (length > 1) {
      // The number of a paper with a single page may as well be its actual page
      item.pages = `${paperNumber}:1-${length}`;
    }
  }
}

/** Returns the number of pages of the paper, or undefined if it cannot be determined. */
async function getLength(item, countPages) {
  const provided = String(item.numPages ?? "").trim();
  if (/^[1-9]\d*$/.test(provided)) return Number(provided);
  try {
    return await countPages(item);
  } catch (error) {
    console.warn("JabRef: Could not count the pages of the PDF", error);
  }
}
