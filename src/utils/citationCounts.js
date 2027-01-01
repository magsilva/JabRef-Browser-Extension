/**
 * Retrieves how often the imported papers have been cited, according to Crossref or OpenAlex.
 */

import { doiOf } from "./duplicates.js";

const TIMEOUT_MS = 10000;
// Keeps the address of the request reasonably short
const BATCH_SIZE = 40;
// Crossref answers one list per second, and both also count requests of others in the same network
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 1100;

const encodePath = (doi) => doi.split("/").map(encodeURIComponent).join("/");

/**
 * For each source:
 * - `special`: characters with a meaning in filters, for which there is no way to escape them
 * - `single` and `list`: the addresses to look up one or several DOIs
 * - `read`: extracts the DOIs and counts from an answer to either of them
 */
const SOURCES = {
  crossref: {
    special: /,/,
    single: (doi) => `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
    list: (dois) =>
      `https://api.crossref.org/works?${new URLSearchParams({
        filter: dois.map((doi) => `doi:${doi}`).join(","),
        select: "DOI,is-referenced-by-count",
        rows: dois.length,
      })}`,
    read: ({ message }) =>
      (message.items ?? [message]).map((work) => [work.DOI, work["is-referenced-by-count"]]),
  },
  // See https://help.openalex.org/api/authentication/ for what is possible without a key
  openalex: {
    special: /[,|+]/,
    single: (doi) =>
      `https://api.openalex.org/works/doi:${encodePath(doi)}?select=doi,cited_by_count`,
    list: (dois) =>
      `https://api.openalex.org/works?${new URLSearchParams({
        filter: `doi:${dois.join("|")}`,
        select: "doi,cited_by_count",
        // Several works may have the same DOI
        per_page: 100,
      })}`,
    read: (answer) =>
      (answer.results ?? [answer]).map((work) => [
        work.doi?.replace(/^https?:\/\/doi\.org\//i, ""),
        work.cited_by_count,
      ]),
  },
};

async function fetchJson(url, signal) {
  let response;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    response = await fetch(url, { credentials: "omit", signal });
    if (response.status !== 429) break;
    if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
  // The source does not know the DOI, e.g. those of arXiv at Crossref
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${new URL(url).host} answered with ${response.status}`);
  return response.json();
}

/**
 * Sets `citationCount` of all items whose DOI is known to the source.
 *
 * Problems during the lookup never prevent the import; the items then have no citation count.
 *
 * @param {"crossref" | "openalex"} sourceName
 */
export async function addCitationCounts(items, sourceName) {
  const source = SOURCES[sourceName] ?? SOURCES.crossref;
  const dois = [...new Set(items.map(doiOf).filter(Boolean))];
  // Both sources allow more requests for single papers than for lists
  const isSingle = (doi) => dois.length === 1 || source.special.test(doi);
  const batchable = dois.filter((doi) => !isSingle(doi));
  const urls = [];
  for (let i = 0; i < batchable.length; i += BATCH_SIZE) {
    urls.push(source.list(batchable.slice(i, i + BATCH_SIZE)));
  }
  urls.push(...dois.filter(isSingle).map(source.single));

  const counts = new Map();
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  // One after the other, since Crossref does not allow concurrent requests
  for (const url of urls) {
    try {
      const answer = await fetchJson(url, signal);
      for (const [doi, count] of answer ? source.read(answer) : []) {
        const key = doi?.toLowerCase();
        if (Number.isInteger(count)) counts.set(key, Math.max(count, counts.get(key) ?? 0));
      }
    } catch (error) {
      console.warn("JabRef: Could not retrieve citation counts", error);
    }
  }

  for (const item of items) {
    const count = counts.get(doiOf(item));
    if (count !== undefined) item.citationCount = count;
  }
}
