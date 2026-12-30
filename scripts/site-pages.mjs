import { readFile, writeFile } from "node:fs/promises";
import manifest from "../package.json" with { type: "json" };
import { languageCodes, languages } from "../apps/i18n/language.ts";

const docs = "https://github.com/vaizhong/agent-mailroom/";
const releaseTag = "v" + manifest.version;
const blob = docs + "blob/" + releaseTag + "/";
const setupSection = {
  en: "#try-it-locally",
  es: "#conectar-un-agente",
  ja: "#エージェントを接続する",
};
const alternates = [...languageCodes, "x-default"]
  .map(
    (code) =>
      '<link rel="alternate" hreflang="' +
      code +
      '" href="./' +
      (code === "x-default" ? "index" : code) +
      '.html">',
  )
  .join("\n    ");

function escapeText(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function renderSitePages(source, destination) {
  const template = await readFile(source + "/index.html", "utf8");
  const render = async (code) => {
    const messages = JSON.parse(
      await readFile(source + "/messages/" + code + ".json", "utf8"),
    );
    const chinese = code === "zh-CN";
    const guide = blob + "README." + code + ".md";
    const values = {
      ...messages,
      languageCode: code,
      languageName: languages[code],
      releaseTag,
      docLanguage: code,
      deploymentLanguage: chinese ? "zh-CN" : "en",
      documentation: chinese ? docs + "tree/" + releaseTag + "/docs" : guide,
      integration: chinese
        ? blob + "docs/integration.md"
        : guide + setupSection[code],
      deployment: chinese
        ? blob + "docs/deployment.md"
        : blob + "README.en.md#deploy",
    };
    const options = languageCodes
      .map(
        (id) =>
          '<option value="' +
          id +
          '" lang="' +
          id +
          '"' +
          (code === id ? " selected" : "") +
          ">" +
          languages[id] +
          "</option>",
      )
      .join("");
    function page(entry) {
      return template.replace(/{{(\w+)}}/g, (_, name) => {
        if (name === "languageOptions") return options;
        if (name === "alternateLinks") return alternates;
        if (name === "detectLanguage")
          return entry ? '<script src="./entry.js"></script>' : "";
        if (typeof values[name] !== "string" || !values[name].trim())
          throw new Error("Missing site copy for " + code + " / " + name);
        return escapeText(values[name]);
      });
    }
    await writeFile(destination + "/" + code + ".html", page(false));
    if (code === "en") await writeFile(destination + "/index.html", page(true));
  };
  await Promise.all(languageCodes.map(render));
}
