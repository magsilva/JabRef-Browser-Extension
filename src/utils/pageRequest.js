// Headers that only the background script can set
const PRIVILEGED_HEADERS = ["user-agent", "cookie", "referer"];

/**
 * Whether the request can be sent on behalf of the page the script runs in.
 */
export function canRequestFromPage(url, options = {}, location = globalThis.location) {
  let target;
  try {
    target = new URL(url, location.href);
  } catch {
    return false;
  }
  return (
    /^https?:$/.test(target.protocol) &&
    target.origin === location.origin &&
    !Object.keys(options.headers ?? {}).some((name) =>
      PRIVILEGED_HEADERS.includes(name.toLowerCase()),
    )
  );
}

/**
 * Sends a request the way the open page would, that is, with its origin, referrer and cookies.
 * Publishers such as ACM reject requests lacking these.
 *
 * Takes the options of `Zotero.HTTP.request` and resolves to an object resembling an XMLHttpRequest.
 * Rejects with `Zotero.HTTP.StatusError` for unsuccessful responses, and with the error of `fetch`
 * if there is no response at all.
 */
export async function requestFromPage(method, url, options = {}) {
  const { body, responseType = "", successCodes = null, timeout = 15000 } = options;
  const headers = { ...options.headers };
  let requestBody;
  if (body != null) {
    requestBody = typeof body === "string" ? body : JSON.stringify(body);
    if (!Object.keys(headers).some((name) => name.toLowerCase() === "content-type")) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }
  }

  const abortController = new AbortController();
  const timer = timeout ? setTimeout(() => abortController.abort(), timeout) : undefined;
  let response, data;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: requestBody,
      credentials: "include",
      signal: abortController.signal,
    });
    data = responseType === "arraybuffer" ? await response.arrayBuffer() : await response.text();
  } catch (e) {
    if (abortController.signal.aborted) {
      throw new Zotero.HTTP.TimeoutError(url, timeout);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }

  const responseText = typeof data === "string" ? data : "";
  if (responseType === "json") {
    try {
      data = JSON.parse(data);
    } catch {
      Zotero.debug(`HTTP: Failed to parse JSON from ${method} ${url}`);
    }
  }

  const result = {
    response: data,
    responseText,
    responseType,
    responseURL: response.url,
    status: response.status,
    statusText: response.statusText,
    getAllResponseHeaders: () =>
      Array.from(response.headers.entries(), ([name, value]) => `${name}: ${value}\r\n`).join(""),
    getResponseHeader: (name) => response.headers.get(name),
  };

  const successful = Array.isArray(successCodes)
    ? successCodes.includes(response.status)
    : successCodes === false || response.ok;
  if (!successful) {
    throw new Zotero.HTTP.StatusError(result, url, responseText);
  }
  return result;
}
