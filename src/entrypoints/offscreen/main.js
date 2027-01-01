console.debug("[offscreen] started");

// Provide a minimal compatibility shim: if `browser` is missing, alias it to `chrome`.
if (typeof browser === "undefined" && typeof chrome !== "undefined") {
  globalThis.browser = chrome;
}

function withDocumentLocation(doc, url) {
  const location = new URL(url);

  return new Proxy(doc, {
    get(target, prop) {
      if (prop === "location") {
        return location;
      }

      // The getters of the document only work on the document itself, not on the proxy
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
    getOwnPropertyDescriptor(target, prop) {
      if (prop === "location") {
        return {
          configurable: true,
          enumerable: true,
          value: location,
        };
      }

      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  });
}

function createTranslator(info) {
  if (!info?.path) {
    throw new Error(`Translator ${info?.label ?? "unknown"} is missing a path`);
  }

  // The constructor removes the path from info
  const { path } = info;
  const translator = new Zotero.Translator(info);
  translator.file = { path };
  return translator;
}

async function runTranslators({ url, translatorsInfo }) {
  try {
    setupTranslationContext();
    const resp = await fetch(url, { credentials: "omit" });
    const html = await resp.text();

    if (!Array.isArray(translatorsInfo) || translatorsInfo.length === 0) {
      throw new Error("No translators provided for offscreen translation");
    }

    const parser = new DOMParser();
    const parsedDocument = withDocumentLocation(parser.parseFromString(html, "text/html"), url);
    const translateEngine = await createTranslateEngine(url);
    const translators = translatorsInfo.map(createTranslator);
    const result = await translateEngine.translate(parsedDocument, translators);

    if (result?.items) {
      await browser.runtime.sendMessage({ type: "offscreenResult", url, items: result.items });
      return { ok: true };
    } else {
      await browser.runtime.sendMessage({ type: "offscreenResult", url, items: null });
      return { ok: true, result: null };
    }
  } catch (e) {
    await browser.runtime.sendMessage({ type: "offscreenResult", url, error: String(e) });
    return { ok: false, error: String(e) };
  }
}

async function runExport({ items, mode, properNames }) {
  try {
    return { bibtex: await exportItems(items, mode, properNames) };
  } catch (e) {
    return { error: String(e) };
  }
}

async function loadPdf({ url }) {
  try {
    return { blobUrl: await fetchPdfAsBlobUrl(url) };
  } catch (e) {
    return { error: e.message };
  }
}

async function countPages({ blobUrl }) {
  try {
    return { pages: await countPdfPagesOfBlobUrl(blobUrl) };
  } catch (e) {
    return { error: e.message };
  }
}

async function releasePdf({ blobUrl }) {
  URL.revokeObjectURL(blobUrl);
}

const HANDLERS = {
  runTranslators,
  exportItems: runExport,
  fetchPdf: loadPdf,
  countPages,
  releasePdf,
};

browser.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handler = HANDLERS[msg?.type];
  // Leave other messages to the background script
  if (!handler) return;
  handler(msg).then(sendResponse);
  // Keep the channel open for the asynchronous response
  return true;
});
