// Also matches the addresses of library proxies, e.g. www-sciencedirect-com.proxy.example.org
const SCIENCE_DIRECT = /(^|[.-])science-?direct[.-]com([.-]|$)/i;

/**
 * ScienceDirect provides the number of an article as its page. Moves it to the issue, which is
 * exported as `number`, unless the article has one. The pages are then those of the PDF, or missing
 * if the PDF is not available.
 *
 * @param {(item: object) => Promise<number>} countPages returns the number of pages of the PDF
 */
export async function separateArticleNumbers(items, pageUrl, countPages) {
  if (!SCIENCE_DIRECT.test(new URL(pageUrl).hostname)) return;
  for (const item of items) {
    const articleNumber = String(item.pages ?? "").trim();
    if (item.itemType !== "journalArticle" || item.issue || !/^\d+$/.test(articleNumber)) continue;

    item.issue = articleNumber;
    delete item.pages;
    try {
      item.pages = `1-${await countPages(item)}`;
    } catch (error) {
      console.warn("JabRef: Could not count the pages of the PDF", error);
    }
  }
}
