globalThis.Zotero = {
  isConnector: true,
  isBrowserExt: true,
  locale: "en-US",
  logError: console.error,
  debug: console.debug,
  Prefs: {
    get(key) {
      switch (key) {
        case "automaticSnapshots":
          return false;
        case "downloadAssociatedFiles":
          return false;
        case "reportTranslationFailure":
          return true;
        case "translators.BibTeX.export.dontProtectInitialCase":
          // Only put braces around words with an upper case letter after the first character, e.g. acronyms.
          // Names are handled in properNames.js.
          return true;
        default:
          throw new Error(`Unknown preference ${key}`);
      }
    },
  },
  Utilities: {},
  isManifestV3: true,
  Connector_Browser: {
    setKeepServiceWorkerAlive(_val) {
      // No-op in this context
    },
  },
};

globalThis.OS = {
  Path: {
    basename: (path) => path.split(/[\\/]/).pop(),
  },
};
