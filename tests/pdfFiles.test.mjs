import { beforeEach, describe, expect, it, vi } from "vitest";

import { fetchPdf, pdfFileName, pdfUrlsOf, saveWithDialog } from "../src/utils/pdfFiles.js";

const URL_OF_PDF = "https://dl.acm.org/doi/pdf/10.1145/3785367";

describe("pdfUrlsOf", () => {
  it("returns only PDFs, with absolute addresses", () => {
    const attachments = [
      { title: "Snapshot", url: "https://dl.acm.org/", mimeType: "text/html" },
      { title: "PDF", url: "/doi/pdf/10.1145/3785367", mimeType: "application/pdf" },
      { title: "Invalid", url: "https://", mimeType: "application/pdf" },
      { title: "Missing", mimeType: "application/pdf" },
      { title: "Data", url: "https://dl.acm.org/data" },
    ];
    expect(pdfUrlsOf({ attachments }, "https://dl.acm.org/doi/10.1145/3785367")).toEqual([
      URL_OF_PDF,
    ]);
    expect(pdfUrlsOf({}, "https://dl.acm.org/")).toEqual([]);
  });
});

describe("pdfFileName", () => {
  it.each([
    [
      { citationKey: "Ada.Lovelace:2026", title: "Games: A <i>New</i> Way?" },
      "Ada.Lovelace_2026 - Games - A New Way.pdf",
    ],
    [{ title: "a/b\\c\n\u200Bd.pdf" }, "a_b_c d.pdf"],
    [{ title: "..." }, "paper.pdf"],
    [{}, "paper.pdf"],
    [{ title: "x".repeat(500) }, `${"x".repeat(150)}.pdf`],
  ])("for %j is %s", (item, expected) => {
    expect(pdfFileName(item)).toBe(expected);
  });
});

describe("fetchPdf", () => {
  const answer = (...args) => vi.stubGlobal("fetch", async () => new Response(...args));

  it("returns the content", async () => {
    answer("%PDF-1.7 content");
    expect(new TextDecoder().decode(await fetchPdf(URL_OF_PDF))).toBe("%PDF-1.7 content");
  });

  it("rejects errors and other files", async () => {
    answer("%PDF-1.7", { status: 403 });
    await expect(fetchPdf(URL_OF_PDF)).rejects.toThrow("HTTP 403");
    answer("<html>Sign in</html>");
    await expect(fetchPdf(URL_OF_PDF)).rejects.toThrow("did not send a PDF");
    answer("");
    await expect(fetchPdf(URL_OF_PDF)).rejects.toThrow("did not send a PDF");
  });
});

describe("saveWithDialog", () => {
  const listeners = new Set();
  const change = (delta) => listeners.forEach((listener) => listener(delta));
  let download;

  beforeEach(() => {
    listeners.clear();
    download = vi.fn(async () => 7);
    const onChanged = {
      addListener: (listener) => listeners.add(listener),
      removeListener: (listener) => listeners.delete(listener),
    };
    vi.stubGlobal("browser", { downloads: { download, onChanged } });
  });

  it("asks for the location and waits for the file", async () => {
    let done = false;
    const saving = saveWithDialog("blob:x", "a.pdf").then((result) => {
      done = true;
      return result;
    });
    await vi.waitFor(() => expect(download).toHaveBeenCalled());
    expect(download).toHaveBeenCalledWith({ url: "blob:x", filename: "a.pdf", saveAs: true });
    change({ id: 6, state: { current: "complete" } });
    await new Promise((resolve) => setTimeout(resolve));
    expect(done).toBe(false);
    change({ id: 7, state: { current: "complete" } });
    expect(await saving).toBe(true);
    expect(listeners.size).toBe(0);
  });

  it("notices downloads that finish at once", async () => {
    download.mockImplementation(async () => {
      change({ id: 7, state: { current: "complete" } });
      return 7;
    });
    expect(await saveWithDialog("blob:x", "a.pdf")).toBe(true);
  });

  it("distinguishes canceling from failures", async () => {
    download.mockRejectedValue(new Error("Download canceled by the user"));
    expect(await saveWithDialog("blob:x", "a.pdf")).toBe(false);
    download.mockRejectedValue(new Error("filename must not contain illegal characters"));
    await expect(saveWithDialog("blob:x", "a.pdf")).rejects.toThrow("illegal characters");
    download.mockImplementation(async () => {
      change({ id: 7, state: { current: "interrupted" }, error: { current: "FILE_NO_SPACE" } });
      return 7;
    });
    await expect(saveWithDialog("blob:x", "a.pdf")).rejects.toThrow("FILE_NO_SPACE");
    expect(listeners.size).toBe(0);
  });
});
