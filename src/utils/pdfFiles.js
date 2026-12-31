import { requestFromPage } from "./pageRequest.js";

// PDFs can be large and publishers slow
const TIMEOUT = 120_000;
const MAX_NAME_LENGTH = 150;

/** Returns the addresses of the PDFs of the item, in the order of the translator's preference. */
export function pdfUrlsOf(item, pageUrl) {
  return (item.attachments ?? [])
    .filter(({ url, mimeType }) => url && /^application\/(x-)?pdf\b/i.test(mimeType ?? ""))
    .filter(({ url }) => URL.canParse(url, pageUrl))
    .map(({ url }) => new URL(url, pageUrl).href);
}

/** Suggests a file name without characters that are not allowed on some operating system. */
export function pdfFileName({ citationKey, title }) {
  const name = [citationKey, title?.replace(/<\/?[a-z][^<>]*>/gi, "")]
    .filter(Boolean)
    .join(" - ")
    .replace(/\.pdf$/i, "")
    // Browsers also reject invisible formatting characters
    .replace(/\p{Cf}/gu, "")
    .replace(/(?<=\S):(?=\S)/g, "_")
    .replace(/\s*:\s*/g, " - ")
    .replace(/[\p{Cc}\s]+/gu, " ")
    .replace(/[*?"<>]/g, "")
    .replace(/[\\/|%~]/g, "_");
  const shortened = Array.from(name).slice(0, MAX_NAME_LENGTH).join("");
  return `${shortened.replace(/^[\s.]+|[\s.]+$/g, "") || "paper"}.pdf`;
}

/**
 * Downloads a PDF with the cookies of the user. Rejects if the server sends something else, e.g. a
 * login page, so that it is not saved as PDF.
 */
export async function fetchPdf(url) {
  const { status, response } = await requestFromPage("GET", url, {
    responseType: "arraybuffer",
    successCodes: false,
    timeout: TIMEOUT,
  });
  if (status < 200 || status > 299) throw new Error(`The website answered with HTTP ${status}`);
  // The header may be preceded by some other bytes
  const start = new TextDecoder("latin1").decode(
    new Uint8Array(response, 0, Math.min(response.byteLength, 1024)),
  );
  if (!start.includes("%PDF-")) throw new Error("The website did not send a PDF file");
  return response;
}

/** Downloads a PDF and returns a local address for it, which has to be revoked in the end. */
export async function fetchPdfAsBlobUrl(url) {
  return createPdfBlobUrl(await fetchPdf(url));
}

export function createPdfBlobUrl(data) {
  return URL.createObjectURL(new Blob([data], { type: "application/pdf" }));
}

const isCanceled = (error) => /cancell?ed/i.test(error?.message ?? "");

/**
 * Asks the user where to save the file and waits until it is written. Returns false if the user
 * cancels.
 */
export async function saveWithDialog(url, filename) {
  // The download may finish before we know its id
  const finished = new Map();
  let onFinished = () => {};
  const listener = ({ id, state, error }) => {
    if (state?.current === "complete" || state?.current === "interrupted") {
      finished.set(id, { state: state.current, error: error?.current });
      onFinished();
    }
  };
  browser.downloads.onChanged.addListener(listener);
  try {
    const id = await browser.downloads.download({ url, filename, saveAs: true });
    while (!finished.has(id)) await new Promise((resolve) => (onFinished = resolve));
    const { state, error } = finished.get(id);
    if (state === "complete") return true;
    if (error === "USER_CANCELED") return false;
    throw new Error(`The browser could not save the file (${error ?? "interrupted"})`);
  } catch (e) {
    if (isCanceled(e)) return false;
    throw e;
  } finally {
    browser.downloads.onChanged.removeListener(listener);
  }
}
