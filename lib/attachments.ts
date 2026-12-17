export const MAX_ATTACHMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ATTACHMENTS_PER_TASK = 20;

export const CANONICAL_MIME_BY_EXTENSION: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx":
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

export const ALLOWED_ATTACHMENT_EXTENSIONS = Object.keys(
  CANONICAL_MIME_BY_EXTENSION
);

export const ALLOWED_ATTACHMENT_ACCEPT =
  ALLOWED_ATTACHMENT_EXTENSIONS.join(",");

export function getFileExtension(filename: string): string {
  const normalized = filename.trim().toLowerCase();
  const lastDot = normalized.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === normalized.length - 1) {
    return "";
  }
  return normalized.slice(lastDot);
}

export function sanitizeAttachmentFilename(filename: string): string {
  const baseName = filename.split(/[/\\]/).pop() ?? "";
  const withoutControls = baseName
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!withoutControls) {
    return "attachment";
  }

  if (withoutControls.length <= 180) {
    return withoutControls;
  }

  const ext = getFileExtension(withoutControls);
  if (ext && ext.length < 20) {
    const stemLimit = 180 - ext.length;
    return `${withoutControls.slice(0, stemLimit)}${ext}`;
  }

  return withoutControls.slice(0, 180);
}

export function buildContentDisposition(filename: string): string {
  const safeName = sanitizeAttachmentFilename(filename);
  const asciiFallback = safeName
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(safeName);
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
