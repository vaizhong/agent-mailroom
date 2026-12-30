import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import manifest from "../package.json" with { type: "json" };
import {
  isLanguage,
  languageCodes,
  resolveLanguage,
} from "../apps/i18n/language.ts";
import {
  defaultCategory,
  displayCategory,
  providerName,
  sourceErrors,
} from "../apps/web/i18n/domain.ts";
import { formatters } from "../apps/web/i18n/format.ts";
import { en } from "../apps/web/i18n/en.ts";
import { es } from "../apps/web/i18n/es.ts";
import { ja } from "../apps/web/i18n/ja.ts";
import { zh } from "../apps/web/i18n/zh.ts";
import { renderSitePages } from "../scripts/site-pages.mjs";

const catalogs = { en, "zh-CN": zh, ja, es };

test("an explicit language wins over ordered browser preferences", () => {
  assert.equal(resolveLanguage("es", ["zh-Hans-CN", "en"]), "es");
  assert.equal(resolveLanguage(null, ["fr-CA", "es-MX", "ja"]), "es");
  assert.equal(resolveLanguage(null, ["zh-Hans-SG"]), "zh-CN");
  assert.equal(resolveLanguage("invalid", ["JA-jp"]), "ja");
  assert.equal(resolveLanguage(null, ["fr-CA"]), "en");
  assert.equal(resolveLanguage(null, []), "en");
  assert.equal(isLanguage("constructor"), false);
  assert.equal(isLanguage("__proto__"), false);
});

test("every language has a complete console catalog and all provider errors", () => {
  assert.deepEqual(Object.keys(catalogs).sort(), [...languageCodes].sort());
  for (const code of languageCodes) {
    const ui = catalogs[code];
    assert.deepEqual(Object.keys(ui).sort(), Object.keys(en).sort(), code);
    for (const [key, value] of Object.entries(ui)) {
      assert.equal(typeof value, typeof en[key], code + "/" + key);
      if (typeof value === "string") assert.ok(value.trim(), code + "/" + key);
    }
    for (const key of Object.values(sourceErrors)) assert.ok(ui[key]);
    assert.equal(providerName("gmail", ui), "Gmail");
    assert.equal(providerName("outlook", ui), "Outlook");
    assert.equal(providerName("qq", ui), ui.qqMail);
    assert.equal(providerName("163", ui), ui.netease);
  }
});

test("only the built-in category is localized, never persisted names", () => {
  assert.equal(defaultCategory, "未分类");
  assert.equal(displayCategory(defaultCategory, es), "Sin categoría");
  assert.equal(displayCategory(defaultCategory, ja), "未分類");
  for (const ui of Object.values(catalogs))
    assert.equal(displayCategory("旅行 / Billing", ui), "旅行 / Billing");
});

test("counts, dates and lists follow the selected interface language", () => {
  assert.equal(en.mailboxCount(1), "1 mailbox");
  assert.equal(en.mailboxCount(0), "0 mailboxes");
  assert.equal(es.messageCount(1), "1 mensaje");
  assert.equal(es.messageCount(12), "12 mensajes");
  assert.equal(ja.messageCount(2), "2 通");
  assert.equal(zh.messageCount(2), "2 封邮件");
  const timestamp = new Date(2026, 1, 4, 14, 5);
  const items = ["A", "B", "C"];
  for (const code of languageCodes) {
    const ui = formatters(code);
    assert.equal(
      ui.dateTime(timestamp),
      new Intl.DateTimeFormat(code, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(timestamp),
    );
    assert.equal(
      ui.list(items),
      new Intl.ListFormat(code, { style: "short" }).format(items),
    );
  }
});

test("shareable pages keep the requested language and use matching console screenshots", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "mailroom-i18n-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await renderSitePages("apps/site", dir);
  const entry = await readFile(join(dir, "index.html"), "utf8");
  assert.ok(entry.includes('src="./entry.js"'));
  for (const code of languageCodes) {
    const html = await readFile(join(dir, code + ".html"), "utf8");
    assert.ok(html.includes('<html lang="' + code + '">'));
    assert.ok(
      html.includes(
        '<option value="' + code + '" lang="' + code + '" selected>',
      ),
    );
    assert.ok(!html.includes("entry.js"));
    assert.ok(html.includes("/releases/tag/v" + manifest.version));
    assert.ok(html.includes(">v" + manifest.version + " · "));
    assert.ok(html.includes("node setup.mjs demo:trusted"));
    assert.ok(html.includes("http://127.0.0.1:8826/"));
    assert.ok(html.includes(".mailroom/preview-v26/admin-token"));
    const guide =
      code === "zh-CN" ? "docs/integration.md" : "README." + code + ".md";
    assert.ok(html.includes("/blob/v" + manifest.version + "/" + guide));
    assert.doesNotMatch(html, /{{\w+}}/);
    for (const key of [...languageCodes, "x-default"])
      assert.ok(html.includes('hreflang="' + key + '"'));
    const prefix = "assets/screens/" + code + "/";
    assert.ok(html.includes(prefix + "mailbox-mobile.png"));
    assert.ok(html.includes(prefix + "mailbox.png"));
    for (const [, id] of html.matchAll(/data-photo="(\w+)"/g)) {
      for (const suffix of [".png", "-mobile.png"]) {
        const file = "apps/site/" + prefix + id + suffix;
        const screenshot = await readFile(file);
        assert.equal(screenshot.toString("ascii", 1, 4), "PNG", file);
      }
    }
  }
});
