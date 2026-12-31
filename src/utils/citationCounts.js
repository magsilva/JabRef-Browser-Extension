/**
 * Retrieves how often the imported papers have been cited, according to Crossref.
 */

import { doiOf } from "./duplicates.js";

const CROSSREF_WORKS = "https://api.crossref.org/works";
const TIMEOUT_MS = 10000;
// Keeps the address of the request reasonably short
const BATCH_SIZE = 40;
// Crossref answers one list per second, and also counts the requests of others in the same network
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 1100;

async function fetchMessage(url, signal) {
  let response;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    response = await fetch(url, { credentials: "omit", signal });
    if (response.status !== 429) break;
    if (attempt < ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
  }
  // Crossref does not know DOIs of other agencies, e.g. those of arXiv
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Crossref request failed (${response.status})`);
  return (await response.json()).message;
}

async function fetchBatch(dois, signal) {
  const query = new URLSearchParams({
    filter: dois.map((doi) => `doi:${doi}`).join(","),
    select: "DOI,is-referenced-by-count",
    rows: dois.length,
  });
  return (await fetchMessage(`${CROSSREF_WORKS}?${query}`, signal))?.items ?? [];
}

async function fetchSingle(doi, signal) {
  const work = await fetchMessage(`${CROSSREF_WORKS}/${encodeURIComponent(doi)}`, signal);
  return work ? [work] : [];
}

/**
 * Sets `citationCount` of all items whose DOI is registered with Crossref.
 *
 * Problems during the lookup never prevent the import; the items then have no citation count.
 */
export async function addCitationCounts(items) {
  const dois = [...new Set(items.map(doiOf).filter(Boolean))];
  // Commas separate the filters, and Crossref offers no way to escape them.
  // Besides, it allows more requests for single papers than for lists.
  const isSingle = (doi) => dois.length === 1 || doi.includes(",");
  const batchable = dois.filter((doi) => !isSingle(doi));
  const requests = dois.filter(isSingle).map((doi) => (signal) => fetchSingle(doi, signal));
  for (let i = 0; i < batchable.length; i += BATCH_SIZE) {
    const batch = batchable.slice(i, i + BATCH_SIZE);
    requests.unshift((signal) => fetchBatch(batch, signal));
  }

  const counts = new Map();
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  // One after the other, since Crossref does not allow concurrent requests
  for (const request of requests) {
    try {
      for (const work of await request(signal)) {
        counts.set(work.DOI.toLowerCase(), work["is-referenced-by-count"]);
      }
    } catch (error) {
      console.warn("JabRef: Could not retrieve citation counts", error);
    }
  }

  for (const item of items) {
    const count = counts.get(doiOf(item));
    if (Number.isInteger(count)) item.citationCount = count;
  }
}
