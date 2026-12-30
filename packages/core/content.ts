// Only a complete, known placeholder may be discarded. A phrase embedded
// in an order, a negation or a signature must not hide a real instruction.
const placeholder =
  /^(?:please (?:view|read) (?:the )?html version of this (?:email|message)|this (?:email|message) (?:is (?:in )?html(?: format)?|contains (?:only )?html(?: content)?)|(?:请|請)(?:查看|阅读|閱讀)(?:此|本|这封|這封)?(?:邮件|郵件)?的?\s*html\s*(?:版|版本)|(?:consulta|vea) la versión html de este (?:correo|mensaje)|このメールの\s*html\s*版をご覧ください)[.!。！]?$/i;

// For rules only. Search and the reading pane retain the full correspondence.
export function authored(text: string) {
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (
      /^\s*-{2,}\s*(?:original message|原始邮件|元のメッセージ|mensaje original)\s*-{2,}\s*$/i.test(
        line,
      )
    )
      break;
    if (
      /^\s*>/.test(line) ||
      /^\s*(?:On .{1,500} wrote:|El .{1,500} escribió:|在.{1,500}写道[：:])\s*$/i.test(
        line,
      )
    )
      continue;
    lines.push(line);
  }
  return lines.join("\n").trim();
}
const normalize = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[\s\u200b\ufeff]+/g, " ")
    .trim();

export function selectContent(
  text: string,
  html: { text: string; markdown: string; current: string },
) {
  const plain = text.trim();
  const fromText = authored(plain);
  const fromHtml = authored(html.current);
  if (!html.text)
    return { plain, markdown: plain, bodyConflict: false, ruleBody: fromText };
  if (
    !plain ||
    placeholder.test(normalize(plain)) ||
    normalize(fromText) === normalize(fromHtml)
  )
    return {
      plain: html.text,
      markdown: html.markdown,
      bodyConflict: false,
      ruleBody: fromHtml,
    };
  // Never concatenate competing instructions into an automation input.
  // The two projections remain searchable and visible, without executable HTML.
  const both = "[text/plain]\n" + plain + "\n\n[text/html]\n" + html.text;
  return { plain: both, markdown: both, bodyConflict: true, ruleBody: "" };
}
