const isWebpage = ({ mimeType }) =>
  mimeType === "text/html" || mimeType === "application/xhtml+xml";

/**
 * Marks the attachments of the item that should be exported in the `file` field, from where JabRef
 * downloads them. The exporters skip attachments without a local path, and omit the field if none
 * is left. Thus, we pretend that the selected files were already downloaded.
 */
export function selectAttachments(item, { savePdfs, takeSnapshots }) {
  for (const attachment of item.attachments ?? []) {
    const isSnapshot = isWebpage(attachment) && attachment.snapshot !== false;
    if (attachment.url && (isSnapshot ? takeSnapshots : savePdfs)) {
      attachment.localPath = attachment.url;
    }
  }
}
