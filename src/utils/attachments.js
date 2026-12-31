const isWebpage = ({ mimeType }) =>
  mimeType === "text/html" || mimeType === "application/xhtml+xml";

/**
 * Marks the attachments of the item that should be exported in the `file` field, from where JabRef
 * downloads them. The exporters skip attachments without a local path, and omit the field if none
 * is left. Thus, we pretend that the selected files were already downloaded.
 *
 * Only snapshots of web pages are exported. PDFs are saved by the extension itself.
 */
export function selectAttachments(item, { takeSnapshots }) {
  if (!takeSnapshots) return;
  for (const attachment of item.attachments ?? []) {
    if (attachment.url && isWebpage(attachment) && attachment.snapshot !== false) {
      attachment.localPath = attachment.url;
    }
  }
}
