const examples = {
  mcp: {
    label: "MCP",
    code: "node setup.mjs connect",
  },
  ts: {
    label: "TypeScript · SDK",
    code: `import { Mailroom } from "./dist/sdk.mjs"

const client = new Mailroom(
  process.env.MAILROOM_URL,
  process.env.MAILROOM_KEY
)
const { items } = await client.list({
  mailbox: "support@example.test", limit: 3
})`,
  },
  rest: {
    label: "REST · curl",
    code: `curl "$MAILROOM_URL/v1/mailboxes" \\
  -H "Authorization: Bearer $MAILROOM_KEY"`,
  },
  cli: {
    label: "CLI",
    code: `node dist/cli.mjs boxes
node dist/cli.mjs list support@example.test
node dist/cli.mjs search support@example.test delivery`,
  },
};

export function initConnect() {
  const start = document.querySelector<HTMLDialogElement>(".onboard")!;
  const routes = start.querySelectorAll<HTMLButtonElement>("[data-route]");
  const samples = document.querySelectorAll<HTMLButtonElement>("[data-example]");
  const snippet = document.getElementById("snippet")!;
  const terminal = document.querySelector<HTMLElement>(".examples .terminal")!;
  const hint = document.getElementById("hint")!;
  const lang = document.getElementById("lang")!;
  document.querySelectorAll("[data-start]").forEach(button => {
    button.addEventListener("click", () => start.showModal());
  });
  routes.forEach(button => button.addEventListener("click", () => {
    routes.forEach(route => {
      route.setAttribute("aria-pressed", String(button === route));
      document.getElementById(route.dataset.route!)!.hidden = button !== route;
    });
  }));
  samples.forEach(button => button.addEventListener("click", () => {
    const example = examples[button.dataset.example as keyof typeof examples];
    samples.forEach(el => el.setAttribute("aria-pressed", String(el === button)));
    terminal.dataset.current = button.dataset.example;
    lang.textContent = example.label + (button.dataset.example === "mcp" || button.dataset.example === "cli" ? " · " + lang.dataset.terminal : "");
    snippet.textContent = example.code;
    hint.textContent = button.dataset.hint!;
  }));
  document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach(button => {
    const code = document.getElementById(button.dataset.copy!)!;
    const label = button.querySelector("span")!;
    const original = label.textContent;
    const icon = button.querySelector("use")!;
    let reset: number;
    label.setAttribute("aria-live", "polite");
    button.addEventListener("click", async () => {
      clearTimeout(reset);
      try {
        await navigator.clipboard.writeText(code.textContent!);
        label.textContent = button.dataset.copied!;
        icon.setAttribute("href", "#check");
      } catch {
        window.getSelection()?.selectAllChildren(code);
        label.textContent = button.dataset.manual!;
      }
      reset = window.setTimeout(() => {
        label.textContent = original;
        icon.setAttribute("href", "#copy");
      }, 2000);
    });
  });
}
