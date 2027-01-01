import { defineBackground } from "wxt/utils/define-background";

import { DEFAULT_PROPER_NAMES } from "../utils/properNames.js";

const browserAction = browser.pageAction || browser.action;
browserAction.show = browserAction.show || browserAction.enable;

export default defineBackground({
  type: "module",
  main() {
    // Both are lost whenever the browser unloads the idle background script
    var tabInfo = new Map();
    // Ongoing or completed inspections by tab id
    var inspections = new Map();

    /*
    Show/hide import button for the current tab (when add-on is loaded).
    Other tabs are inspected once the user switches to them.
    */
    browser.tabs.query({ active: true, lastFocusedWindow: true }).then((tabs) => {
      console.log("JabRef: Inject into current tab %o", tabs);
      for (let tab of tabs) {
        installInTab(tab);
      }
    });

    /*
    Show/hide import button for the currently active tab, whenever the user navigates.
    */
    browser.tabs.onUpdated.addListener((tabId, changeInfo, _tab) => {
      if (!changeInfo.url) {
        return;
      }
      browser.tabs
        .query({
          active: true,
          currentWindow: true,
        })
        .then((tabs) => {
          if (tabId === tabs[0]?.id) {
            var tab = tabs[0];
            installInTab(tab);
          } else {
            // Inspect the new page once the user switches to the tab
            tabInfo.delete(tabId);
            inspections.delete(tabId);
          }
        });
    });

    /*
    Show/hide import button when the user switches to a tab that was not inspected yet.
    */
    browser.tabs.onActivated.addListener(async ({ tabId }) => {
      if (!inspections.has(tabId)) {
        installInTab(await browser.tabs.get(tabId));
      }
    });

    /*
    Inspect tabs again when the user grants access to websites.
    */
    browser.permissions.onAdded.addListener(async () => {
      tabInfo.clear();
      inspections.clear();
      const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      if (tab && !inspections.has(tab.id)) installInTab(tab);
    });

    /*
    Remove translator information when tab is closed.
    */
    browser.tabs.onRemoved.addListener((tabId, _removeInfo) => {
      tabInfo.delete(tabId);
      inspections.delete(tabId);
    });

    /*
    Disable add-on for special browser pages
    */
    function isDisabledForURL(url) {
      return (
        url.includes("chrome://") ||
        url.includes("about:") ||
        (url.includes("-extension://") && !url.includes("/test/"))
      );
    }

    function getDocumentContentType() {
      return document.contentType;
    }

    /*
    Searches for translators for the given tab and shows/hides the import button accordingly.

    Zotero.Connector_Browser.onPageLoad is the original function from the Zotero Connector,
    see https://github.com/zotero/zotero-connectors/blob/dac609fb9dea1e98dbcc73387b05f7af5ef7814d/src/browserExt/background.js#L968.
    */
    function installInTab(tab) {
      // Reset tab info
      tabInfo.delete(tab.id);

      const inspection = isDisabledForURL(tab.url) ? Promise.resolve() : inspectTab(tab);
      inspections.set(tab.id, inspection);
      return inspection;
    }

    /*
    Returns the information about the given tab, and inspects the tab first if necessary.
    */
    async function getTabInfo(tab) {
      if (!inspections.has(tab.id)) installInTab(tab);

      // The user may navigate in the meantime, which starts a new inspection
      let inspection;
      do {
        inspection = inspections.get(tab.id);
        await inspection;
      } while (inspection !== inspections.get(tab.id));
      return tabInfo.get(tab.id);
    }

    async function inspectTab(tab) {
      // The caller registers this inspection right after this call returned
      await Promise.resolve();
      const inspection = inspections.get(tab.id);
      // The user may navigate in the meantime. A late result must not replace that of the new page.
      const isOutdated = () => inspection !== inspections.get(tab.id);

      try {
        const [{ result: contentType }] = await browser.scripting.executeScript({
          target: { tabId: tab.id },
          func: getDocumentContentType,
        });
        if (isOutdated()) return;
        if (contentType === "application/pdf") {
          onPdf(tab.id);
          return;
        }
        tabInfo.set(tab.id, { isPDF: false });
        const translatorsInfo = await lookForTranslators(tab);
        if (!isOutdated()) onTranslators(translatorsInfo, tab.id);
      } catch (error) {
        if (isOutdated()) return;
        console.warn("JabRef: Error inspecting tab", error);

        // We cannot inject content scripts into PDF: https://bugzilla.mozilla.org/show_bug.cgi?id=1454760
        // But this also fails for other reasons, e.g. if the page is replaced while it is still loading
        const isPDF = await isPdfUrl(tab.url);
        if (isOutdated()) return;
        if (isPDF) {
          onPdf(tab.id);
        } else {
          tabInfo.set(tab.id, { isPDF: false, error });
          browserAction.show(tab.id);
        }
      }
    }

    async function isPdfUrl(url) {
      if (/\.pdf$/i.test(new URL(url).pathname)) return true;
      try {
        const response = await fetch(url, {
          method: "HEAD",
          credentials: "include",
          signal: AbortSignal.timeout(5000),
        });
        return /^application\/pdf\b/i.test(response.headers.get("Content-Type") ?? "");
      } catch (error) {
        console.debug("JabRef: Could not determine the content type", error);
        return false;
      }
    }

    function onPdf(tabId) {
      browserAction.show(tabId);
      browserAction.setTitle({
        tabId: tabId,
        title: "Import references into JabRef as PDF",
      });
      tabInfo.set(tabId, { isPDF: true });
    }

    /*
    Looks for potential translators for the given tab.
    */
    async function lookForTranslators(tab) {
      console.log("JabRef: Searching for translators for %o", tab);

      await initTranslateEngine(tab);
      const response = await browser.tabs.sendMessage(tab.id, {
        type: "detectTranslators",
        url: tab.url,
      });
      return response?.translatorsInfo || [];
    }

    async function evalInTab(tabsId, code) {
      try {
        result = await browser.tabs.executeScript(tabsId, {
          code: code,
        });
        console.log(`JabRef: code executed with result ${result}`);
        return result;
      } catch (error) {
        console.log(`JabRef: Error executing script: ${error}`);
      }
    }

    function openErrorPage(message, details = "", stacktrace = "") {
      browser.tabs.create({
        url:
          "/error.html?message=" +
          encodeURIComponent(message) +
          "&details=" +
          encodeURIComponent(details ?? "") +
          "&stacktrace=" +
          encodeURIComponent(stacktrace ?? ""),
      });
    }

    async function getBaseUrl() {
      const settings = await browser.storage.sync.get({ httpPort: 23119 });
      return `http://localhost:${settings.httpPort}/`;
    }

    async function sendBibEntryHttp(bibtex) {
      const baseUrl = await getBaseUrl();

      const health = await fetch(baseUrl, { method: "GET", cache: "no-store" });
      if (!(health.ok || health.status === 404)) {
        throw new Error(`JabRef HTTP endpoint unavailable (${health.status})`);
      }

      const resp = await fetch(baseUrl + "libraries/current/entries", {
        method: "POST",
        headers: { "Content-Type": "application/x-bibtex" },
        body: bibtex,
      });

      if (!resp.ok) {
        const body = await resp.text().catch(() => "");
        throw new Error(`HTTP ${resp.status}${body ? `: ${body}` : ""}`);
      }
    }

    /*
    Returns whether JabRef accepted the entry.
    */
    async function sendBibEntryNative(bibtex) {
      const response = await browser.runtime.sendNativeMessage("org.jabref.jabref", {
        text: bibtex,
      });
      if (response?.message === "ok") {
        return true;
      }

      if (response?.message === "error") {
        console.error(
          `JabRef: Error connecting to JabRef: '${response.output}' at '${response.stacktrace}'`,
        );
        openErrorPage(response.output, "", response.stacktrace);
      }

      console.error(
        `JabRef: Error connecting to JabRef: '${response.message}' with details '${response.output}' at '${response.stacktrace}'`,
      );
      openErrorPage(response.message, response.output, response.stacktrace);
      return false;
    }

    /*
    Returns whether JabRef accepted the entry.
    */
    async function sendBibTexToJabRef(bibtex) {
      await notifyPopup({ onSendToJabRef: "sendToJabRefStarted" });
      console.log("JabRef: Send BibTeX to JabRef: %o", bibtex);

      try {
        await sendBibEntryHttp(bibtex);
        return true;
      } catch (httpError) {
        console.warn("JabRef: HTTP send failed, falling back to native messaging", httpError);
      }

      return sendBibEntryNative(bibtex);
    }

    /*
    Sends a message to the popup, unless the user closed it in the meantime.
    */
    async function notifyPopup(message) {
      try {
        await browser.runtime.sendMessage(message);
      } catch (error) {
        console.debug("JabRef: The popup is not open", error);
      }
    }

    /*
    Downloads the PDF and returns a local address for it.
    */
    async function downloadPdf(url, tabId) {
      if (browser.offscreen) {
        // Service workers cannot create such addresses
        await initOffscreenDocument();
        const { blobUrl, error } = await browser.runtime.sendMessage({ type: "fetchPdf", url });
        if (error) throw new Error(error);
        return blobUrl;
      }

      if (tabId !== undefined) {
        try {
          // Publishers such as ACM reject requests that do not come from their own page
          const data = await browser.tabs.sendMessage(tabId, { type: "fetchPdf", url });
          if (data) return createPdfBlobUrl(data);
        } catch (error) {
          console.debug(`JabRef: The page cannot download ${url}`, error);
        }
      }
      return fetchPdfAsBlobUrl(url);
    }

    /*
    Returns the local address of the first PDF of the file that is available. It is downloaded only
    once, no matter how often this is called.
    */
    function getPdf(file, tabId) {
      file.download ??= downloadFirstPdf(file.urls, tabId);
      return file.download;
    }

    async function downloadFirstPdf(urls, tabId) {
      let firstError;
      for (const url of urls) {
        try {
          return await downloadPdf(url, tabId);
        } catch (error) {
          console.warn(`JabRef: Could not download ${url}`, error);
          firstError ??= error;
        }
      }
      throw firstError ?? new Error("The website provides no PDF");
    }

    /*
    Frees the memory of the PDF if it was downloaded.
    */
    async function releasePdf(file) {
      const { download } = file;
      if (!download) return;
      delete file.download;
      const blobUrl = await download.catch(() => undefined);
      if (!blobUrl) return;
      if (browser.offscreen) {
        await browser.runtime.sendMessage({ type: "releasePdf", blobUrl });
      } else {
        URL.revokeObjectURL(blobUrl);
      }
    }

    async function countPages(file, tabId) {
      if (file.urls.length) await notifyPopup({ onSavePdf: "downloading" });
      const blobUrl = await getPdf(file, tabId);
      if (!browser.offscreen) return countPdfPagesOfBlobUrl(blobUrl);
      // Service workers cannot load the PDF library
      const { pages, error } = await browser.runtime.sendMessage({ type: "countPages", blobUrl });
      if (error) throw new Error(error);
      return pages;
    }

    /*
    Returns false if the user cancels.
    */
    async function savePdfFile(file, tabId) {
      const blobUrl = await getPdf(file, tabId);
      await notifyPopup({ onSavePdf: "choosing" });
      return saveWithDialog(blobUrl, file.filename);
    }

    /*
    Asks the user where to save the PDF of each imported publication, one after the other.
    Once the user cancels, the remaining ones are skipped. Returns whether nothing failed.
    */
    async function savePdfFiles(files, tabId) {
      const { savePdfs } = await browser.storage.sync.get({ savePdfs: true });
      if (!savePdfs) return true;

      const failures = [];
      for (const file of files) {
        const { title, urls } = file;
        if (!urls.length) continue;
        try {
          await notifyPopup({ onSavePdf: "downloading" });
          if (!(await savePdfFile(file, tabId))) break;
        } catch (error) {
          console.warn("JabRef: Could not save the PDF", error);
          failures.push({ title, url: urls[0], error: error.message });
        } finally {
          await releasePdf(file);
        }
      }
      if (failures.length) await notifyPopup({ pdfsNotSaved: failures });
      return !failures.length;
    }

    async function saveAsWebpage(tab) {
      var title = tab.title;
      var url = tab.url;
      var date = getAccessDate();

      // Construct a manual Bibtex Entry for the webpage
      var bibtexString = `@misc{,\
		title={${title}},\
		url = {${url}},\
		urlDate={${date}},\
		}`;
      await sendBibTexToJabRef(bibtexString);
      await notifyPopup({ popupClose: "close" });
    }

    async function savePdf(tab) {
      var title = tab.title.replace(".pdf", "");
      var url = tab.url;
      var date = getAccessDate();

      // Construct a manual Bibtex Entry for the PDF
      var bibtexString = `@misc{,\
		title={${title}},\
		url = {${url}},\
		urlDate={${date}},\
		}`;
      const sent = await sendBibTexToJabRef(bibtexString);
      const saved =
        !sent || (await savePdfFiles([{ title, urls: [url], filename: pdfFileName({ title }) }]));
      if (saved) await notifyPopup({ popupClose: "close" });
    }

    /*
    Is called after lookForTranslators found matching translators.
    We need to hide or show the page action accordingly.
    */
    function onTranslators(translatorsInfo, tabId) {
      if (!translatorsInfo || translatorsInfo.length === 0) {
        console.log(`JabRef: Found no suitable translators for tab ${tabId}`);
        tabInfo.set(tabId, { ...tabInfo.get(tabId), translatorsInfo });
        browserAction.show(tabId);
        browserAction.setTitle({
          tabId: tabId,
          title: "Import simple website reference into JabRef",
        });
      } else {
        console.log(`JabRef: Found translators %o for tab ${tabId}`, translatorsInfo);
        tabInfo.set(tabId, { ...tabInfo.get(tabId), translatorsInfo });
        browserAction.show(tabId);
        browserAction.setTitle({
          tabId: tabId,
          title: "Import references into JabRef using " + translatorsInfo[0].label,
        });
      }
    }

    async function initOffscreenDocument() {
      if (!browser.offscreen) return false;
      const has = await browser.offscreen.hasDocument();
      if (has) return true;
      try {
        await browser.offscreen.createDocument({
          url: browser.runtime.getURL("offscreen.html"),
          reasons: ["DOM_PARSER", "BLOBS"],
          justification: "Scraping the document for bibliographic data and saving its PDF",
        });
        return true;
      } catch (e) {
        console.warn("Failed to create offscreen document", e);
        return false;
      }
    }

    async function initContentScript(tabId) {
      return await browser.scripting.executeScript({
        target: { tabId },
        files: ["/content-scripts/content.js"],
      });
    }

    async function initTranslateEngine(tab) {
      // The basic issue is that the background script doesn't have access
      // to the DOM.
      // The content script thus looks for matching translators.
      // Depending on the browser, we run the translators in:
      // - the offscreen page (Chrome),
      // - the content script (Firefox).
      if (browser.offscreen) {
        await initOffscreenDocument();
      }
      await initContentScript(tab.id);
    }

    async function onPopupOpened(tab, info) {
      if (!info.translatorsInfo.length) throw new Error("No translator paths provided");

      const message = {
        type: "runTranslators",
        url: tab.url,
        translatorsInfo: info.translatorsInfo,
      };

      // Chrome runs translators in the offscreen document. Firefox runs them in
      // the tab's content script.
      if (browser.offscreen) {
        await browser.runtime.sendMessage(message);
      } else {
        await browser.tabs.sendMessage(tab.id, message);
      }
    }

    async function getConversionMode() {
      const cfg = await browser.storage.sync.get({ exportMode: "bibtex" });
      return cfg.exportMode || "bibtex";
    }

    async function runExport(items, mode) {
      const { properNames } = await browser.storage.sync.get({
        properNames: DEFAULT_PROPER_NAMES,
      });
      if (!browser.offscreen) return exportItems(items, mode, properNames);

      // Service workers cannot load translators, since import() is not available there.
      // Thus, Chrome also exports in the offscreen document.
      await initOffscreenDocument();
      const { bibtex, error } = await browser.runtime.sendMessage({
        type: "exportItems",
        items,
        mode,
        properNames,
      });
      if (error) throw new Error(error);
      return bibtex;
    }

    async function exportForJabRef(items, mode) {
      const { linkJournals } = await browser.storage.sync.get({ linkJournals: true });
      if (!linkJournals) return runExport(items, mode);
      return exportItemsWithCrossref(items, mode, await getBaseUrl(), runExport);
    }

    /*
    Returns the items that the current JabRef library does not contain yet, and the others along
    with the existing entry.
    */
    async function separateDuplicates(items, mode) {
      const { skipDuplicates } = await browser.storage.sync.get({ skipDuplicates: true });
      if (!skipDuplicates) return { newItems: items, duplicates: [] };

      const existing = await findDuplicates(items, await getBaseUrl(), (exported) =>
        runExport(exported, mode),
      );
      return {
        newItems: items.filter((item) => !existing.has(item)),
        duplicates: Array.from(existing, ([{ title }, entry]) => ({ title, ...entry })),
      };
    }

    async function prepareForExport(items) {
      const options = await browser.storage.sync.get({
        takeSnapshots: false,
        retrieveCitationCounts: false,
        citationCountSource: "crossref",
      });

      for (const item of items) {
        selectAttachments(item, options);

        // Fix date string: the exporters need a date without time
        if (item.accessDate) {
          item.accessDate = getAccessDate();
        }
      }
      assignCitationKeys(items);
      if (options.retrieveCitationCounts) {
        await addCitationCounts(items, options.citationCountSource);
      }
    }

    browser.runtime.onMessage.addListener(async function (message, sender, _sendResponse) {
      try {
        if (message.type === "popupOpened") {
          // The popup opened, i.e. the user clicked on the page action button
          console.log("JabRef: Popup opened confirmed");
          const tabs = await browser.tabs.query({
            active: true,
            currentWindow: true,
          });
          var tab = tabs[0];
          var info = await getTabInfo(tab);
          const isUnknown = info && !info.isPDF && !info.translatorsInfo?.length;
          if (info?.error || isUnknown) {
            // The page may not have been ready back then, or has changed since
            installInTab(tab);
            info = await getTabInfo(tab);
          }

          if (info?.error) {
            throw new Error(`Cannot read ${tab.url}: ${info.error.message}`);
          } else if (!info) {
            return { ok: false, error: `Cannot import from ${tab.url}` };
          } else if (info.isPDF) {
            console.log("JabRef: Export PDF in tab %o", JSON.parse(JSON.stringify(tab)));
            await savePdf(tab);
          } else if (!info.translatorsInfo?.length) {
            console.log(
              "JabRef: No translators, simple saving %o",
              JSON.parse(JSON.stringify(tab)),
            );
            await saveAsWebpage(tab);
          } else {
            console.log("JabRef: Start translation for tab %o", JSON.parse(JSON.stringify(tab)));
            await onPopupOpened(tab, info);
          }

          return { ok: true };
        } else if (message.type === "COHTTP.request") {
          const { method, url, options } = message;
          console.debug(`JabRef: COHTTP request in background.js: ${method} ${url} %o`, options);
          const xhr = await Zotero.HTTP.request(method, url, options);
          // From upstream: https://github.com/zotero/zotero-connectors/blob/ea060a0aa2fea1267049b5fc880e53aa6c915eeb/src/common/messages.js#L302-L316
          let result = {
            response: xhr.response,
            responseType: xhr.responseType,
            status: xhr.status,
            statusText: xhr.statusText,
            responseHeaders: xhr.getAllResponseHeaders(),
            responseURL: xhr.responseURL,
          };
          return result;
        } else if (message.type === "offscreenResult") {
          console.debug("JabRef: offscreenResult in background.js: %o", message);
          if (message.error) {
            console.error("JabRef: Error in offscreen translator execution", message.error);
            return;
          }
          const { url, items } = message;
          const conversionMode = await getConversionMode();
          const { newItems, duplicates } = await separateDuplicates(items, conversionMode);
          const files = newItems.map((item) => ({
            title: item.title,
            urls: pdfUrlsOf(item, url),
            filename: pdfFileName(item),
          }));
          const tabId = sender.tab?.id;
          try {
            let sent = false;
            if (newItems.length || !duplicates.length) {
              await separateArticleNumbers(newItems, url, (item) =>
                countPages(files[newItems.indexOf(item)], tabId),
              );
              await prepareForExport(newItems);
              await notifyPopup({ onConvertToBibtex: "convertStarted" });
              const bib = await exportForJabRef(newItems, conversionMode);
              console.debug("JabRef: Exported BibTeX: %o", bib);
              sent = await sendBibTexToJabRef(bib);
            }
            if (duplicates.length) {
              console.log("JabRef: Not sent, as already in the library: %o", duplicates);
              await notifyPopup({
                duplicatesFound: duplicates,
                othersSent: newItems.length > 0,
              });
            }
            const saved = !sent || (await savePdfFiles(files, tabId));
            // Otherwise, the popup stays open until the user has read the message
            if (saved && !duplicates.length) await notifyPopup({ popupClose: "close" });
          } finally {
            for (const file of files) await releasePdf(file);
          }
        } else if (message.eval) {
          console.debug(
            "JabRef: eval in background.js: %o",
            JSON.parse(JSON.stringify(message.eval)),
          );
          return evalInTab(sender.tab.id, message.eval);
        } else if (message[0] === "Debug.log") {
          console.log(message[1]);
        } else if (message[0] === "Errors.log") {
          console.log(message[1]);
        } else {
          console.log(
            "JabRef: other message in background.js: %o",
            JSON.parse(JSON.stringify(message)),
          );
        }
      } catch (e) {
        console.error("JabRef: Error handling message in background.js", e);
        throw e;
      }
    });
  },
});
