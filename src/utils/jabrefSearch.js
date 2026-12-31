/**
 * Searches the libraries open in JabRef using its HTTP server.
 */

// Reported by JabRef for entries without citation key
const UNSET_CITATION_KEY = "{NONE}";

export function quote(value) {
  return `"${value.replaceAll('"', '\\"')}"`;
}

export function anyOf(conditions) {
  return `(${conditions.join(" OR ")})`;
}

export function normalize(value) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function issnCondition(item) {
  const issns = (item.ISSN ?? "").match(/\b\d{4}-?\d{3}[\dX]\b/gi) ?? [];
  if (!issns.length) return null;

  const spellings = issns.flatMap((issn) => {
    const digits = issn.replace("-", "");
    return [`${digits.slice(0, 4)}-${digits.slice(4)}`, digits];
  });
  return anyOf(
    [...new Set(spellings)].flatMap((issn) => [`issn = ${quote(issn)}`, `e-issn = ${quote(issn)}`]),
  );
}

/**
 * Runs the queries against all libraries open in JabRef.
 *
 * @returns {Promise<{libraryId: string, entryId: string}[][]>} the matches of each query
 */
async function fetchMatches(queries, baseUrl, signal) {
  const response = await fetch(`${baseUrl}libraries:query`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ queries }),
    signal,
  });
  if (!response.ok) {
    throw new Error(`JabRef library query failed (${response.status})`);
  }

  const { results } = await response.json();
  return queries.map((_, index) => results[index].matches);
}

/**
 * Runs the queries against all libraries open in JabRef.
 *
 * @returns {Promise<Map<string, Set<string>>[]>} for each query, the ids of the libraries with a match by citation key
 */
async function runQueries(queries, baseUrl, signal) {
  const results = await fetchMatches(queries, baseUrl, signal);
  return results.map((matches) => {
    const librariesByKey = new Map();
    for (const { libraryId, entryId } of matches) {
      if (entryId === UNSET_CITATION_KEY) continue;
      if (!librariesByKey.has(entryId)) librariesByKey.set(entryId, new Set());
      librariesByKey.get(entryId).add(libraryId);
    }
    return librariesByKey;
  });
}

async function isInCurrentLibrary(key, baseUrl, signal) {
  const response = await fetch(`${baseUrl}libraries/current/entries/${encodeURIComponent(key)}`, {
    headers: { Accept: "text/plain" },
    cache: "no-store",
    signal,
  });
  return response.ok;
}

/**
 * Checks which of the named conditions the entry with the given citation key fulfils.
 *
 * JabRef does not tell which of the open libraries is the current one. Thus, if several libraries
 * use the same citation key, a condition has to hold in each of them.
 */
async function describeEntry(key, conditions, baseUrl, signal) {
  const names = Object.keys(conditions).filter((name) => conditions[name]);
  const hasKey = `citationkey ==! ${quote(key)}`;
  const [all, ...matches] = await runQueries(
    [hasKey, ...names.map((name) => `${hasKey} AND ${conditions[name]}`)],
    baseUrl,
    signal,
  );

  const libraries = all.get(key) ?? new Set();
  const holds = (matching) =>
    libraries.size > 0 && [...libraries].every((library) => matching.get(key)?.has(library));
  return { libraries, ...Object.fromEntries(names.map((name, i) => [name, holds(matches[i])])) };
}

/**
 * Finds the entries of the current library that match any of the queries.
 *
 * @param {{type: string, criterion: string, query: string}[]} queries
 * @param {Record<string, string | null>} conditions what to check for each of the found entries
 * @returns {Promise<{key: string, types: Set<string>, criteria: Set<string>, provides: Record<string, boolean>}[]>}
 *  the types and criteria of the matching queries, and which conditions hold
 */
export async function findCandidates(queries, conditions, baseUrl, signal) {
  const results = await runQueries(
    queries.map(({ query }) => query),
    baseUrl,
    signal,
  );

  // Collect the candidates by citation key
  const candidates = new Map();
  queries.forEach(({ type, criterion }, index) => {
    for (const [key, libraries] of results[index]) {
      if (!candidates.has(key)) {
        candidates.set(key, { key, types: new Set(), criteria: new Set(), libraries: new Set() });
      }
      const candidate = candidates.get(key);
      candidate.types.add(type);
      candidate.criteria.add(criterion);
      libraries.forEach((library) => candidate.libraries.add(library));
    }
  });

  const found = [];
  for (const candidate of candidates.values()) {
    if (!(await isInCurrentLibrary(candidate.key, baseUrl, signal))) continue;
    const provides = await describeEntry(candidate.key, conditions, baseUrl, signal);
    // The key may belong to an unrelated entry in the current library
    const isUnambiguous = [...provides.libraries].every((id) => candidate.libraries.has(id));
    if (isUnambiguous) found.push({ ...candidate, provides });
  }
  return found;
}

/**
 * Finds an entry of the current library for each of the queries. In contrast to `findCandidates`,
 * this includes entries without citation key.
 *
 * @param {string[]} queries
 * @returns {Promise<({key: string | undefined} | undefined)[]>} the first match of each query
 */
export async function findInCurrentLibrary(queries, baseUrl, signal) {
  const results = await fetchMatches(queries, baseUrl, signal);
  if (!results.some((matches) => matches.length)) return queries.map(() => undefined);

  // JabRef does not tell which library is the current one. A citation key that only one of them
  // uses identifies it.
  const [librariesByKey] = await runQueries(['citationkey != ""'], baseUrl, signal);
  const uniqueKeys = new Map();
  for (const [key, [library, ...others]] of librariesByKey) {
    if (!others.length && !uniqueKeys.has(library)) uniqueKeys.set(library, key);
  }

  const checks = new Map();
  const isPresent = (key) => {
    if (!checks.has(key)) checks.set(key, isInCurrentLibrary(key, baseUrl, signal));
    return checks.get(key);
  };

  const found = [];
  for (const matches of results) {
    let match;
    for (const { libraryId, entryId } of matches) {
      const key = entryId === UNSET_CITATION_KEY ? undefined : entryId;
      const probe = uniqueKeys.get(libraryId) ?? key;
      if (probe !== undefined && (await isPresent(probe))) {
        match = { key };
        break;
      }
    }
    found.push(match);
  }
  return found;
}
