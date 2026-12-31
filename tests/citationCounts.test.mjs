import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeCitationCounts } from "../src/utils/citationCountField.js";
import { addCitationCounts } from "../src/utils/citationCounts.js";

let counts;
let requests;

// Answers like the REST API of Crossref
beforeEach(() => {
  counts = { "10.1145/3785367": 4, "10.5753/sbie.2019.1": 0, "10.1000/a,b": 7 };
  requests = [];
  vi.stubGlobal("fetch", async (address) => {
    const url = new URL(address);
    requests.push(url);
    const work = (doi) => ({ DOI: doi.toUpperCase(), "is-referenced-by-count": counts[doi] });
    if (url.pathname !== "/works") {
      const doi = decodeURIComponent(url.pathname.replace("/works/", ""));
      if (!(doi in counts)) return new Response("Resource not found.", { status: 404 });
      return Response.json({ message: work(doi) });
    }
    const filters = url.searchParams.get("filter").split(",");
    if (!filters.every((filter) => /^doi:10\.\d{4,}\//.test(filter))) {
      return new Response("", { status: 400 });
    }
    const found = filters.map((filter) => filter.slice(4)).filter((doi) => doi in counts);
    const items = found.slice(0, url.searchParams.get("rows")).map(work);
    return Response.json({ message: { items } });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Crossref", () => {
  it("asks for all papers at once", async () => {
    const items = [
      { DOI: "https://doi.org/10.1145/3785367" },
      { extra: "DOI: 10.5753/SBIE.2019.1" },
      { DOI: "10.48550/arXiv.2501.00001" },
      { title: "No DOI" },
    ];
    await addCitationCounts(items, "crossref");
    expect(items.map((item) => item.citationCount)).toEqual([4, 0, undefined, undefined]);
    expect(requests).toHaveLength(1);
  });

  it("handles DOIs with commas", async () => {
    const items = [{ DOI: "10.1000/a,b" }, { DOI: "10.1000/x,y" }, { DOI: "10.1145/3785367" }];
    await addCitationCounts(items, "crossref");
    expect(items.map((item) => item.citationCount)).toEqual([7, undefined, 4]);
  });

  it("splits long lists", async () => {
    const items = Array.from({ length: 90 }, (_, i) => ({ DOI: `10.1000/${i}` }));
    items.forEach(({ DOI }, i) => (counts[DOI] = i));
    await addCitationCounts(items, "crossref");
    expect(items.map((item) => item.citationCount)).toEqual(items.map((_, i) => i));
    expect(requests).toHaveLength(3);
  });

  it("asks for the paper itself if there is only one", async () => {
    const items = [{ DOI: "10.1145/3785367" }];
    await addCitationCounts(items, "crossref");
    expect(items[0].citationCount).toBe(4);
    expect(requests.map(({ pathname }) => pathname)).toEqual(["/works/10.1145%2F3785367"]);
  });

  it("tries again if Crossref is overloaded", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const answer = fetch;
    vi.stubGlobal("fetch", vi.fn(answer).mockResolvedValueOnce(new Response("", { status: 429 })));
    const items = [{ DOI: "10.1145/3785367" }];
    const done = addCitationCounts(items, "crossref");
    await vi.runAllTimersAsync();
    await done;
    expect(items[0].citationCount).toBe(4);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("sends nothing without a DOI", async () => {
    await addCitationCounts([{ title: "No DOI" }], "crossref");
    expect(requests).toHaveLength(0);
  });

  it.each([
    ["unreachable", async () => Promise.reject(new TypeError("Failed to fetch"))],
    ["overloaded", async () => new Response("", { status: 429 })],
  ])("does not prevent the import if Crossref is %s", async (_, fetch) => {
    vi.stubGlobal("fetch", fetch);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const items = [{ DOI: "10.1145/3785367" }];
    const done = addCitationCounts(items, "crossref");
    await vi.runAllTimersAsync();
    await done;
    expect(items).toEqual([{ DOI: "10.1145/3785367" }]);
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("OpenAlex", () => {
  // Answers as documented at https://help.openalex.org/api/llm-quick-reference/
  beforeEach(() => {
    counts["10.48550/arxiv.2501.00001"] = 12;
    vi.stubGlobal("fetch", async (address) => {
      const url = new URL(address);
      requests.push(url);
      const work = (doi, count = counts[doi]) => ({
        doi: `https://doi.org/${doi}`,
        cited_by_count: count,
      });
      const single = decodeURIComponent(url.pathname).match(/^\/works\/doi:(.*)$/)?.[1];
      if (single) {
        return single in counts ? Response.json(work(single)) : new Response("", { status: 404 });
      }
      const filter = url.searchParams.get("filter");
      if (/[,+]/.test(filter)) return new Response("", { status: 400 });
      const found = filter
        .replace(/^doi:/, "")
        .split("|")
        .filter((doi) => doi in counts);
      // Some works exist twice
      const results = found.flatMap((doi) => [work(doi), work(doi, 0)]);
      return Response.json({ results: results.slice(0, url.searchParams.get("per_page")) });
    });
  });

  it("asks for all papers at once", async () => {
    const items = [
      { DOI: "https://doi.org/10.1145/3785367" },
      { DOI: "10.5753/SBIE.2019.1" },
      { DOI: "10.48550/arXiv.2501.00001" },
      { DOI: "10.1000/unknown" },
    ];
    await addCitationCounts(items, "openalex");
    expect(items.map((item) => item.citationCount)).toEqual([4, 0, 12, undefined]);
    expect(requests.map(({ host }) => host)).toEqual(["api.openalex.org"]);
  });

  it("asks for papers themselves if there is only one or the DOI is special", async () => {
    const items = [{ DOI: "10.1000/a,b" }];
    await addCitationCounts(items, "openalex");
    const others = [{ DOI: "10.1000/a,b" }, { DOI: "10.1000/x+y" }, { DOI: "10.1145/3785367" }];
    await addCitationCounts(others, "openalex");
    expect([...items, ...others].map((item) => item.citationCount)).toEqual([7, 7, undefined, 4]);
    expect(requests[0].href).toBe(
      "https://api.openalex.org/works/doi:10.1000/a%2Cb?select=doi,cited_by_count",
    );
  });
});

it("leaves entries without a count as they are", () => {
  const entries = "@article{a,\n\ttitle = {A},\n}\n\n@misc{b,\n\ttitle = {B},\n}\n";
  expect(writeCitationCounts(entries, [{}, { citationCount: 0 }])).toBe(
    "@article{a,\n\ttitle = {A},\n}\n\n@misc{b,\n\tcitationcount = {0},\n\ttitle = {B},\n}\n",
  );
});
