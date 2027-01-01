import "./setupZoteroPlain.js";
import "../../sources/zotero-translate/src/promise.js";
import "../../sources/zotero-translate/src/translation/translate.js";
import "./sandboxManager.js";
// See zotero-translate/example/index.html for the following list of imports
import "../../sources/zotero-utilities/openurl.js";
import "../../sources/zotero-utilities/date.js";
import "../../sources/zotero-utilities/utilities.js";
import "../../sources/zotero-utilities/utilities_item.js";
import "../../sources/zotero-utilities/schema.js";
import { ZOTERO_TYPE_SCHEMA } from "../../sources/zotero-utilities/resource/zoteroTypeSchemaData.js";
import "../../sources/zotero-utilities/cachedTypes.js";
import "../../sources/zotero-translate/src/utilities_translate.js";
import "./rdf.js";
import "../../sources/zotero-translate/src/http.js";
import "./http.js";
import "./webRequestIntercept.js";
import dateFormats from "../../sources/zotero-utilities/resource/dateFormats.json";
// The `csl` part of https://github.com/zotero/zotero-schema/blob/7f04bb5a6c0c8acfb070849cec81775d1ac25947/schema.json
import cslMappings from "./cslMappings.json";
import { disableDerivedShortTitles } from "./shortTitle.js";

Zotero.setTypeSchema(ZOTERO_TYPE_SCHEMA);
// Needed by translators that use ZU.itemFromCSLJSON, e.g. ACM Digital Library
Zotero.Schema.init(cslMappings);
disableDerivedShortTitles(Zotero.Translate.Web.prototype.Sandbox);
if (browser.webRequest) {
  // webRequest is not available some contexts, so check before initializing
  Zotero.WebRequestIntercept.init();
}

Zotero.Date.init(dateFormats);
