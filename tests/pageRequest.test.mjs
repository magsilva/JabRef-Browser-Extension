import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { canRequestFromPage, requestFromPage } from "../src/utils/pageRequest.js";
import { setupTranslationContext } from "../src/utils/translationContext.js";

const PAGE = new URL("https://dl.acm.org/doi/10.1145/3785367");
const ENDPOINT = "https://dl.acm.org/action/exportCiteProcCitation";

beforeAll(async () => {
  vi.stubGlobal("browser", { runtime: { sendMessage: vi.fn() } });
  vi.spyOn(console, "debug").mockImplementation(() => {});
  await import("../src/utils/setupZotero.js");
  Zotero.Translate ??= {};
  Zotero.Translate.ItemSaver ??= class {};
});

beforeEach(() => {
  vi.stubGlobal("location", PAGE);
  vi.stubGlobal("fetch", vi.fn());
  browser.runtime.sendMessage.mockReset();
});

afterEach(() => vi.restoreAllMocks());

describe("canRequestFromPage", () => {
  it("accepts only the site of the page", () => {
    expect(canRequestFromPage(ENDPOINT)).toBe(true);
    expect(canRequestFromPage("/action/downloadCitation")).toBe(true);
    expect(canRequestFromPage("https://api.crossref.org/works")).toBe(false);
    expect(canRequestFromPage("http://dl.acm.org/")).toBe(false);
  });

  it("leaves headers a page cannot set to the background script", () => {
    expect(canRequestFromPage(ENDPOINT, { headers: { Referer: "x" } })).toBe(false);
    expect(canRequestFromPage(ENDPOINT, { headers: { Accept: "x" } })).toBe(true);
  });

  it("does not apply to the offscreen document", () => {
    expect(canRequestFromPage(ENDPOINT, {}, new URL("chrome-extension://abc/offscreen.html"))).toBe(
      false,
    );
  });
});

describe("requestFromPage", () => {
  it("sends the body as a form and parses JSON", async () => {
    fetch.mockResolvedValue(Response.json({ items: [1] }));
    const xhr = await requestFromPage("POST", ENDPOINT, { body: "dois=1", responseType: "json" });
    expect(xhr.response).toEqual({ items: [1] });
    expect(xhr.getResponseHeader("Content-Type")).toBe("application/json");
    expect(xhr.getAllResponseHeaders()).toContain("content-type: application/json");
    expect(fetch).toHaveBeenCalledWith(
      ENDPOINT,
      expect.objectContaining({
        method: "POST",
        body: "dois=1",
        credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      }),
    );
  });

  it("rejects unsuccessful responses unless they are expected", async () => {
    fetch.mockImplementation(async () => new Response("Forbidden", { status: 403 }));
    const error = await requestFromPage("GET", ENDPOINT).catch((e) => e);
    expect(error).toBeInstanceOf(Zotero.HTTP.UnexpectedStatusException);
    expect(error).toMatchObject({ status: 403, responseText: "Forbidden" });
    for (const successCodes of [false, [403]]) {
      expect((await requestFromPage("GET", ENDPOINT, { successCodes })).status).toBe(403);
    }
  });

  it("times out", async () => {
    fetch.mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        ),
    );
    await expect(requestFromPage("GET", ENDPOINT, { timeout: 10 })).rejects.toBeInstanceOf(
      Zotero.HTTP.TimeoutError,
    );
  });
});

describe("requests of translators", () => {
  const fromBackground = { response: "background", responseHeaders: "", status: 200 };

  beforeEach(() => {
    setupTranslationContext();
    browser.runtime.sendMessage.mockResolvedValue({ ...fromBackground });
  });

  it("uses the background script for other sites", async () => {
    const xhr = await Zotero.COHTTP.request("GET", "https://api.crossref.org/works");
    expect(xhr.responseText).toBe("background");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses the background script if the page gets no response", async () => {
    fetch.mockRejectedValue(new TypeError("NetworkError"));
    expect((await Zotero.COHTTP.request("GET", ENDPOINT)).responseText).toBe("background");
  });

  it("does not repeat a rejected request in the background script", async () => {
    fetch.mockResolvedValue(new Response("", { status: 403 }));
    await expect(Zotero.COHTTP.request("GET", ENDPOINT)).rejects.toMatchObject({ status: 403 });
    expect(browser.runtime.sendMessage).not.toHaveBeenCalled();
  });
});

describe("Zotero.HTTP.processDocuments", () => {
  it("passes each document with its location to the processor", async () => {
    vi.spyOn(Zotero.HTTP, "request").mockImplementation(async (_method, url) => ({
      response: { title: url },
      responseURL: `${url}#final`,
    }));
    const urls = ["https://dl.acm.org/1", "https://dl.acm.org/2"];
    const results = await Zotero.HTTP.processDocuments(urls, (doc, url) => [
      doc.title,
      doc.location.href,
      url,
    ]);
    expect(results).toEqual(urls.map((url) => [url, `${url}#final`, url]));
  });
});
