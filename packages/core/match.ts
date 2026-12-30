import type { AutomationRule } from "./automation";
import { authored } from "./content";

export interface MailSample {
  sender: string;
  subject: string;
  body: string;
}

// The rule preview and inbound Worker share exactly the same literal matcher.
export function matchRule(rules: AutomationRule[], sample: MailSample) {
  const sender = sample.sender.trim().toLowerCase();
  const subject = sample.subject.toLowerCase();
  let body: string | undefined;
  return rules.find(
    ({ enabled, match }) =>
      enabled &&
      (!match.sender || sender === match.sender.toLowerCase()) &&
      (!match.subject || subject.includes(match.subject.toLowerCase())) &&
      (!match.body ||
        (body ??= authored(sample.body).toLowerCase()).includes(
          match.body.toLowerCase(),
        )),
  );
}
