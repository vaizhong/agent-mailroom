import PostalMime, { addressParser } from "postal-mime";
import { Parser } from "htmlparser2";

const breaks = new Set([
  "div",
  "li",
  "tr",
  "br",
  "p",
  "section",
  "article",
  "blockquote",
  "hr",
]);
const skip = new Set([
  "script",
  "style",
  "head",
  "noscript",
  "title",
  "iframe",
  "form",
  "svg",
  "template",
  "object",
]);
const marks: Record<string, string> = {
  b: "**",
  strong: "**",
  i: "*",
  em: "*",
  code: "`",
  pre: "\n```\n",
};

// No DOM, remote fetches, forms or executable HTML. Consumers must still
// treat every subject, address, link and body as untrusted sender input.
export function convertHtml(input: string) {
  const text: string[] = [],
    md: string[] = [],
    links: string[] = [];
  let hidden = 0;
  const add = (value: string) => {
    text.push(value);
    md.push(value);
  };
  new Parser({
    onopentag(tag, attrs) {
      if (
        hidden ||
        skip.has(tag) ||
        attrs.hidden !== undefined ||
        /(?:^|;)\s*display:\s*none/i.test(attrs.style ?? "")
      ) {
        hidden++;
        return;
      }
      if (/^h[1-6]$/.test(tag)) {
        add("\n\n");
        md.push("#".repeat(Number(tag[1])) + " ");
      }
      if (breaks.has(tag)) add("\n");
      if (tag === "li") add("- ");
      if (tag === "img" && attrs.alt) add(attrs.alt);
      if (Object.hasOwn(marks, tag)) md.push(marks[tag]);
      if (tag === "a") {
        const href = attrs.href?.trim() ?? "";
        const safe = /^https?:\/\/[^\s<>()]+$/i.test(href) ? href : "";
        links.push(safe);
        if (safe) md.push("[");
      }
    },
    ontext(value) {
      if (!hidden) add(value.replace(/\s+/g, " "));
    },
    onclosetag(tag) {
      if (hidden) {
        hidden--;
        return;
      }
      if (tag === "a") {
        const href = links.pop();
        if (href) {
          md.push("](" + href + ")");
          text.push(" [" + href + "]");
        }
      }
      if (Object.hasOwn(marks, tag)) md.push(marks[tag]);
      if (tag === "td" || tag === "th") add("  ");
      if (breaks.has(tag) || /^h[1-6]$/.test(tag)) add("\n");
    },
  }).end(input);
  const compact = (parts: string[]) =>
    parts
      .join("")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  return { text: compact(text), markdown: compact(md) };
}

function validId(value: string) {
  return (
    value.length <= 254 &&
    /^<[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9.-]+>$/i.test(value)
  );
}
function references(ids: string, parent: string) {
  let result = parent;
  for (const id of ids.split(/\s+/).reverse()) {
    if (!validId(id) || id === parent) continue;
    if (result.length + id.length >= 900) break;
    result = id + " " + result;
  }
  return result;
}
export async function parseMail(
  raw: Uint8Array,
  envelopeFrom: string,
  retain = false,
) {
  const mail = await PostalMime.parse(raw, {
    forceRfc822Attachments: true,
    attachmentEncoding: retain ? "base64" : "arraybuffer",
  });
  const count = (name: string) =>
    mail.headers.filter((h) => h.key === name).length;
  const target = count("reply-to") ? "reply-to" : "from";
  const addresses = mail.headers.filter((h) => h.key === target);
  const recipients =
    addresses.length === 1 ? addressParser(addresses[0].value) : [];
  const replyAddress = recipients.length === 1 ? recipients[0].address : null;
  const internetId =
    count("message-id") === 1 && mail.messageId && validId(mail.messageId)
      ? mail.messageId
      : null;
  const parts = convertHtml(mail.html ?? "");
  const plain = mail.text?.trim() || parts.text;
  return {
    headers: mail.headers,
    attachments: mail.attachments,
    replyAddress,
    internetId,
    threadRefs: internetId
      ? references(mail.references?.trim() || mail.inReplyTo || "", internetId)
      : null,
    sender: (mail.from?.address || envelopeFrom).slice(0, 320),
    subject: (mail.subject?.trim() || "(no subject)").slice(0, 500),
    plain,
    markdown: parts.markdown || plain,
  };
}
