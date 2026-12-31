import "./style.css";

let closeTimer;

browser.runtime.onMessage.addListener(function (message, _sender, _sendResponse) {
  console.debug("JabRef: Received message in popup:", message);
  if (message.popupClose) {
    // The popup should be closed
    closeTimer = setTimeout(function () {
      window.close();
    }, 3000);
    console.log("JabRef: Popup closed");
  } else if (message.duplicatesFound) {
    showDuplicates(message.duplicatesFound, message.othersSent);
  } else if (message.pdfsNotSaved) {
    showPdfFailures(message.pdfsNotSaved);
  } else if (message.onSavePdf) {
    document.getElementById("status").textContent =
      message.onSavePdf === "choosing" ? "Choose where to save the PDF..." : "Downloading PDF...";
  } else if (message.onConvertToBibtex) {
    document.getElementById("status").innerHTML = "Converting to BibTeX...";
  } else if (message.onSendToJabRef) {
    document.getElementById("status").innerHTML = "Sending to JabRef...";
  }
});

/*
 * Show the item in the progress window.
 */
/*
addon.port.on("show", function onShow(item) {

	// Hide initial message
	initalMessage.style.display = 'none';

	// Create list entry for item
	var listItem = document.createElement('li');
	listItem.style.backgroundImage = "url('" + item.imageSrc + "')";
	listItem.appendChild(document.createTextNode(item.title));

	// Create sublist for attachments
	var attachmentList = document.createElement('ul');
	attachmentList.className = "attachmentList"
	for (var i = 0; i < item.attachments.length; i++) {
		var attachmentItem = document.createElement('li');
		attachmentItem.id = item.attachments[i].attachmentId;
		attachmentItem.appendChild(document.createTextNode(item.attachments[i].title + "  "));
		attachmentItem.style.backgroundImage = "url('" + item.attachments[i].imageSrc + "')";
		attachmentItem.style.opacity = 0.3;
		attachmentItem.className = "inprogress";
		attachmentList.appendChild(attachmentItem);
	}
	listItem.appendChild(attachmentList);

	mainList.appendChild(listItem);

	// Notify main code that the progress window should be resized
	addon.port.emit("winsize", {
		height: mainList.scrollHeight + 100,
		width: mainList.scrollWidth
	});
});
*/

/*
 * Update progress of attachment download.
 */
/*
addon.port.on("updateProgress", function onUpdateProgress(item) {

	var attachmentListItem = document.getElementById(item.attachmentId);
	var progress = item.progress / 100;
	if (progress < 0.3)
		progress = 0.3;
	attachmentListItem.style.opacity = progress;
	if (progress > 0.9)
		attachmentListItem.className = ""; // Remove inprogress
});
*/

async function onPopupOpened() {
  try {
    appendLog("Popup opened, starting translator run", "info");
    const resp = await browser.runtime.sendMessage({ type: "popupOpened" });
    if (resp && resp.ok) appendLog("Background acknowledged request", "info");
    else showError(resp && resp.error ? resp.error : "unknown");
  } catch (e) {
    console.error("Failed to send popupOpened message", e);
    showError(e.message);
  }
}

/** Tells which papers were not sent to JabRef. The popup stays open until the user confirms. */
function showDuplicates(duplicates, othersSent) {
  clearTimeout(closeTimer);
  document.getElementById("status").hidden = true;

  const [heading, text] =
    duplicates.length === 1
      ? ["This paper is already in JabRef", "It was not sent to JabRef again."]
      : ["These papers are already in JabRef", "They were not sent to JabRef again."];
  document.getElementById("duplicatesHeading").textContent = heading;
  document.getElementById("duplicatesText").textContent = othersSent
    ? `${text} The other references were sent.`
    : text;
  document.getElementById("duplicatesList").replaceChildren(
    ...duplicates.map(({ title, key, criterion }) => {
      const item = document.createElement("li");
      const match = document.createElement("div");
      match.className = "match";
      const reason = criterion === "doi" ? "Same DOI" : "Same title and authors";
      match.textContent = key ? `${reason} as ${key}` : reason;
      item.append(title || "Untitled", match);
      return item;
    }),
  );

  document.getElementById("duplicates").hidden = false;
  const button = document.getElementById("closeDuplicates");
  button.addEventListener("click", () => window.close());
  button.focus();
}

/** Tells which PDFs were not saved, and links to them. The popup stays open. */
function showPdfFailures(failures) {
  clearTimeout(closeTimer);
  document.getElementById("status").hidden = true;
  document.getElementById("pdfFailuresList").replaceChildren(
    ...failures.map(({ title, url, error }) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = title || url;
      const reason = document.createElement("div");
      reason.className = "reason";
      reason.textContent = error;
      item.append(link, reason);
      return item;
    }),
  );
  document.getElementById("pdfFailures").hidden = false;
}

function showError(message) {
  document.getElementById("status").textContent = "Import failed";
  document.getElementById("log-box").open = true;
  appendLog(`Error: ${message}`);
}

function appendLog(text) {
  const log = document.getElementById("log");
  if (!log) return;
  const d = document.createElement("div");
  d.className = "log-line";
  // Convert URLs in the text into clickable links
  // Split the text keeping URLs (captures https?://...)
  const parts = text.split(/(https?:\/\/(docs.jabref.org|github.com)[^\s]+)/);
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith("http://") || part.startsWith("https://")) {
      const a = document.createElement("a");
      a.href = part;
      a.textContent = part;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      d.appendChild(a);
    } else {
      d.appendChild(document.createTextNode(part));
    }
  }
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
}

// Firefox lets users withhold the access that the manifest asks for,
// and does not grant it automatically in all cases, e.g. after some updates.
const WEBSITE_ACCESS = { origins: ["<all_urls>"] };

function askForAccess() {
  const status = document.getElementById("status");
  const access = document.getElementById("access");
  status.textContent = "Access needed";
  access.hidden = false;
  document.getElementById("grantAccess").addEventListener("click", async () => {
    // Has to be called directly in the click handler
    const granted = await browser.permissions.request(WEBSITE_ACCESS);
    if (!granted) return;
    access.hidden = true;
    status.textContent = "Searching for bibliographic data...";
    onPopupOpened();
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  console.log("JabRef: Popup opened");

  if (await browser.permissions.contains(WEBSITE_ACCESS)) {
    // Run translators for the active tab
    onPopupOpened();
  } else {
    askForAccess();
  }
});
