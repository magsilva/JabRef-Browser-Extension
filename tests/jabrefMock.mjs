import { expect } from "vitest";

export const BASE_URL = "http://localhost:23119/";

/** Evaluates the subset of JabRef's search syntax that the extension uses. */
function matches(entry, query) {
  const tokens = query.match(/"(?:\\"|[^"])*"|[()]|==!|!=~|=~|==|!=|=|[\w-]+/g);
  let position = 0;
  const next = () => tokens[position++];

  function comparison() {
    if (tokens[position] === "(") {
      next();
      const result = disjunction();
      expect(next()).toBe(")");
      return result;
    }
    const field = next();
    const operator = next();
    const term = next().slice(1, -1).replaceAll('\\"', '"');
    const value = { ...entry, entrytype: entry.type, citationkey: entry.key }[field] ?? "";
    if (term === "") return operator === "!=" ? value !== "" : value === "";
    if (operator === "!=~") return !new RegExp(term, "i").test(value);
    if (operator === "=~") return new RegExp(term, "i").test(value);
    if (operator === "==!") return value === term;
    if (operator === "==") return value.toLowerCase() === term.toLowerCase();
    expect(operator).toBe("=");
    return value.toLowerCase().includes(term.toLowerCase());
  }
  function conjunction() {
    let result = comparison();
    while (tokens[position] === "AND") {
      next();
      result = comparison() && result;
    }
    return result;
  }
  function disjunction() {
    let result = conjunction();
    while (tokens[position] === "OR") {
      next();
      result = conjunction() || result;
    }
    return result;
  }

  const result = disjunction();
  expect(position).toBe(tokens.length);
  return result;
}

/** Mocks the HTTP server of JabRef. */
export function openInJabRef(current, others = []) {
  const libraries = { current, others };
  fetch.mockImplementation(async (url, options = {}) => {
    if (url === `${BASE_URL}libraries:query`) {
      const { queries } = JSON.parse(options.body);
      const results = queries.map((query) => ({
        query,
        matches: Object.entries(libraries).flatMap(([libraryId, entries]) =>
          entries
            .filter((entry) => matches(entry, query))
            .map((entry) => ({ libraryId, entryId: entry.key ?? "{NONE}" })),
        ),
      }));
      return Response.json({ results });
    }
    const prefix = `${BASE_URL}libraries/current/entries/`;
    expect(url.startsWith(prefix)).toBe(true);
    const key = decodeURIComponent(url.slice(prefix.length));
    const found = current.some((entry) => entry.key === key);
    return new Response("", { status: found ? 200 : 404 });
  });
}
