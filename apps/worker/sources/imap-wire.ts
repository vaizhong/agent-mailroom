import { maxMessageBytes } from "../receive";
import { SyncFailure } from "./protocol";

// A FETCH literal contains arbitrary MIME bytes. Only the lines outside a
// literal are protocol text, including when CRLF crosses transport chunks.
export class ImapWire {
  private readonly reader;
  private readonly writer;
  private readonly decoder = new TextDecoder();
  private buffer: Uint8Array = new Uint8Array(0);
  private sequence = 0;
  constructor(socket: Pick<Socket, "readable" | "writable">) {
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
  }

  private async fill() {
    if (this.buffer.length) return;
    const chunk = await this.reader.read();
    if (chunk.done) throw new SyncFailure("unavailable");
    this.buffer = chunk.value;
  }

  async line() {
    let result = "";
    for (;;) {
      await this.fill();
      const end = this.buffer.indexOf(10);
      const count = end < 0 ? this.buffer.length : end + 1;
      result += this.decoder.decode(this.buffer.subarray(0, count));
      this.buffer = this.buffer.subarray(count);
      if (result.length > 1024 * 1024) throw new SyncFailure("protocol");
      if (end >= 0) return result.trimEnd();
    }
  }

  private async literal(length: number) {
    if (length > maxMessageBytes) throw new SyncFailure("protocol");
    const bytes = new Uint8Array(length);
    for (let offset = 0; offset < length; ) {
      await this.fill();
      const count = Math.min(this.buffer.length, length - offset);
      bytes.set(this.buffer.subarray(0, count), offset);
      this.buffer = this.buffer.subarray(count);
      offset += count;
    }
    return bytes;
  }

  async command(command: string) {
    const tag = "M" + ++this.sequence;
    await this.writer.write(
      new TextEncoder().encode(tag + " " + command + "\r\n"),
    );
    const lines: string[] = [];
    let body: Uint8Array<ArrayBuffer> | undefined;
    for (;;) {
      const line = await this.line();
      if (line.startsWith(tag + " ")) {
        if (!/^OK\b/i.test(line.slice(tag.length + 1)))
          throw new SyncFailure(
            command.startsWith("LOGIN ") ? "credentials" : "protocol",
          );
        return { lines, body };
      }
      if (/^\* BYE\b/i.test(line)) throw new SyncFailure("unavailable");
      lines.push(line);
      const count = line.match(/\{(\d+)\}$/);
      if (count) {
        if (body || !command.startsWith("UID FETCH "))
          throw new SyncFailure("protocol");
        body = await this.literal(Number(count[1]));
      }
    }
  }
}
