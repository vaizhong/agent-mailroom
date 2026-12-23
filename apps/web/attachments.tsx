import { useState } from "react";
import { Download, Paperclip } from "lucide-react";
import type { FileInfo } from "../../packages/core/contracts";
import { ConsoleApi, describe } from "./api";

export function Attachments({
  api,
  id,
  mailbox,
  files,
}: {
  api: ConsoleApi;
  id: string;
  mailbox: string;
  files: FileInfo[];
}) {
  const [busy, setBusy] = useState<number>();
  const [error, fail] = useState("");
  async function save(part: number) {
    setBusy(part);
    fail("");
    try {
      const data = await api.attachment({ id, mailbox, part });
      const bytes = Uint8Array.from(atob(data.content), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(
        new Blob([bytes], { type: "application/octet-stream" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = data.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      fail(describe(e));
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <section className="files" aria-label="附件">
      {files.map((f) => (
        <button
          className="file"
          key={f.part}
          title={f.filename}
          disabled={!f.available || busy !== undefined}
          onClick={() => save(f.part)}
        >
          <Paperclip />
          <span>{f.filename}</span>
          <small>{Math.ceil(f.size / 1024)} KB</small>
          {f.available ? (
            busy === f.part ? (
              "下载中"
            ) : (
              <Download />
            )
          ) : (
            <small>超限未保存</small>
          )}
        </button>
      ))}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
