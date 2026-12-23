import type { Attachment } from "postal-mime";
import type { FileInfo, FileData } from "../../packages/core/contracts";
import { Problem } from "./auth";

const maxFile = 512 * 1024;
const totalLimit = 2 * 1024 * 1024;

// Store bounded parts in the same D1 transaction as the message.
export function storeFiles(db: D1Database, id: string, parts: Attachment[]) {
  let remaining = totalLimit;
  return parts
    .filter((p) => !p.related && p.disposition !== "inline")
    .slice(0, 16)
    .map((part, index) => {
      if (typeof part.content !== "string" || part.encoding !== "base64")
        throw new Error("Attachment encoding mismatch");
      const base64 = part.content;
      const size =
        (base64.length / 4) * 3 -
        (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
      const keep = size <= maxFile && size <= remaining;
      if (keep) remaining -= size;
      const filename =
        (part.filename || "attachment-" + (index + 1))
          .replace(/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, "_")
          .replace(/^[. ]+|[. ]+$/g, "")
          .slice(0, 160) || "attachment";
      return db
        .prepare(
          "INSERT INTO attachments(message,part,filename,mime,size,content) VALUES(?,?,?,?,?,?) ON CONFLICT(message,part) DO NOTHING",
        )
        .bind(
          id,
          index + 1,
          filename,
          part.mimeType.slice(0, 128),
          size,
          keep ? base64 : null,
        );
    });
}

export async function files(db: D1Database, id: string): Promise<FileInfo[]> {
  const { results } = await db
    .prepare(
      "SELECT part,filename,mime,size,content IS NOT NULL AS available FROM attachments WHERE message=? ORDER BY part",
    )
    .bind(id)
    .all<Omit<FileInfo, "available"> & { available: number }>();
  return results.map((row) => ({ ...row, available: Boolean(row.available) }));
}

export async function download(
  db: D1Database,
  mailbox: string,
  id: string,
  part: number,
): Promise<FileData> {
  const row = await db
    .prepare(
      "SELECT a.part,a.filename,a.mime,a.size,a.content FROM attachments a JOIN messages m ON m.id=a.message WHERE m.mailbox=? AND m.id=? AND a.part=?",
    )
    .bind(mailbox, id, part)
    .first<{
      part: number;
      filename: string;
      mime: string;
      size: number;
      content: string | null;
    }>();
  if (!row) throw new Problem(404, "Attachment not found");
  if (row.content === null)
    throw new Problem(413, "Attachment exceeds retention limit");
  return { ...row, content: row.content, encoding: "base64", untrusted: true };
}
