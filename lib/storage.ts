import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  CANONICAL_MIME_BY_EXTENSION,
  MAX_ATTACHMENT_SIZE_BYTES,
  getFileExtension,
} from "@/lib/attachments";

const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9_-]+$/;
const SAFE_EXTENSION_PATTERN = /^\.[a-z0-9]+$/;

const BLOCKED_CLAIMED_MIMES = new Set([
  "image/svg+xml",
  "text/html",
  "application/xhtml+xml",
  "application/javascript",
  "text/javascript",
  "application/x-msdownload",
  "application/x-sh",
]);

function hasMagicPrefix(buffer: Buffer, bytes: number[]): boolean {
  if (buffer.length < bytes.length) {
    return false;
  }

  for (let i = 0; i < bytes.length; i += 1) {
    if (buffer[i] !== bytes[i]) {
      return false;
    }
  }

  return true;
}

function isValidUtf8Text(buffer: Buffer): boolean {
  for (let i = 0; i < buffer.length; i += 1) {
    const byte = buffer[i];
    if (byte === 0x00) {
      return false;
    }
    if (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) {
      return false;
    }
  }

  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

export type MagicByteValidationResult =
  | { ok: true; extension: string; verifiedMimeType: string }
  | { ok: false; message: string };

export function validateAttachmentBuffer(
  filename: string,
  buffer: Buffer,
  claimedMimeType?: string
): MagicByteValidationResult {
  if (buffer.length === 0) {
    return { ok: false, message: "Uploaded file is empty." };
  }

  if (buffer.length > MAX_ATTACHMENT_SIZE_BYTES) {
    return {
      ok: false,
      message: "File exceeds the 10 MB maximum size limit.",
    };
  }

  const normalizedClaimedMime = (claimedMimeType ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (
    normalizedClaimedMime &&
    BLOCKED_CLAIMED_MIMES.has(normalizedClaimedMime)
  ) {
    return {
      ok: false,
      message: "This file type is not permitted.",
    };
  }

  const extension = getFileExtension(filename);
  const canonicalMime = CANONICAL_MIME_BY_EXTENSION[extension];

  if (!extension || !canonicalMime) {
    return {
      ok: false,
      message:
        "Unsupported file type. Allowed: PNG, JPG, WEBP, PDF, TXT, CSV, DOCX, XLSX.",
    };
  }

  switch (extension) {
    case ".png":
      if (
        !hasMagicPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      ) {
        return { ok: false, message: "File content does not match PNG format." };
      }
      break;

    case ".jpg":
    case ".jpeg":
      if (!hasMagicPrefix(buffer, [0xff, 0xd8, 0xff])) {
        return {
          ok: false,
          message: "File content does not match JPEG format.",
        };
      }
      break;

    case ".webp":
      if (
        buffer.length < 12 ||
        buffer.subarray(0, 4).toString("ascii") !== "RIFF" ||
        buffer.subarray(8, 12).toString("ascii") !== "WEBP"
      ) {
        return {
          ok: false,
          message: "File content does not match WEBP format.",
        };
      }
      break;

    case ".pdf":
      if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
        return { ok: false, message: "File content does not match PDF format." };
      }
      break;

    case ".docx":
      if (
        !hasMagicPrefix(buffer, [0x50, 0x4b, 0x03, 0x04]) ||
        !buffer.includes(Buffer.from("[Content_Types].xml")) ||
        !buffer.includes(Buffer.from("word/"))
      ) {
        return {
          ok: false,
          message: "File content does not match DOCX format.",
        };
      }
      break;

    case ".xlsx":
      if (
        !hasMagicPrefix(buffer, [0x50, 0x4b, 0x03, 0x04]) ||
        !buffer.includes(Buffer.from("[Content_Types].xml")) ||
        !buffer.includes(Buffer.from("xl/"))
      ) {
        return {
          ok: false,
          message: "File content does not match XLSX format.",
        };
      }
      break;

    case ".txt":
    case ".csv":
      if (!isValidUtf8Text(buffer)) {
        return {
          ok: false,
          message: "Text file contains invalid or binary characters.",
        };
      }
      break;

    default:
      return { ok: false, message: "Unsupported file type." };
  }

  return {
    ok: true,
    extension,
    verifiedMimeType: canonicalMime,
  };
}

export function getAttachmentsBaseDir(): string {
  const configured = process.env.ATTACHMENTS_DIR?.trim();
  const baseDir = configured
    ? path.resolve(configured)
    : path.resolve(process.cwd(), "storage", "uploads");

  const publicDir = path.resolve(process.cwd(), "public");
  if (
    baseDir === publicDir ||
    baseDir.startsWith(`${publicDir}${path.sep}`)
  ) {
    throw new Error(
      "ATTACHMENTS_DIR must point outside the public directory."
    );
  }

  return baseDir;
}

export function generateAttachmentStorageKey(
  taskId: string,
  extension: string
): string {
  if (!SAFE_SEGMENT_PATTERN.test(taskId)) {
    throw new Error("Invalid task ID for attachment storage key.");
  }

  const normalizedExt = extension.toLowerCase();
  if (!SAFE_EXTENSION_PATTERN.test(normalizedExt)) {
    throw new Error("Invalid extension for attachment storage key.");
  }

  return `${taskId}/${randomUUID()}${normalizedExt}`;
}

export function resolveSafeAttachmentPath(storageKey: string): string {
  if (
    !storageKey ||
    storageKey.includes("\0") ||
    storageKey.includes("\\") ||
    storageKey.startsWith("/") ||
    storageKey.includes("..") ||
    path.isAbsolute(storageKey)
  ) {
    throw new Error("Invalid attachment storage key.");
  }

  const baseDir = getAttachmentsBaseDir();
  const resolvedPath = path.resolve(baseDir, storageKey);

  if (!resolvedPath.startsWith(`${baseDir}${path.sep}`)) {
    throw new Error("Attachment path escapes configured storage directory.");
  }

  return resolvedPath;
}

export async function saveAttachmentFile(
  storageKey: string,
  data: Buffer
): Promise<void> {
  const targetPath = resolveSafeAttachmentPath(storageKey);
  await mkdir(path.dirname(targetPath), { recursive: true });
  await writeFile(targetPath, data, { flag: "wx" });
}

export async function readAttachmentFile(storageKey: string): Promise<Buffer> {
  const targetPath = resolveSafeAttachmentPath(storageKey);
  return readFile(targetPath);
}

export async function deleteAttachmentFile(storageKey: string): Promise<void> {
  const targetPath = resolveSafeAttachmentPath(storageKey);
  try {
    await unlink(targetPath);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return;
    }
    throw error;
  }
}
