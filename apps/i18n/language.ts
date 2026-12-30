export const languages = {
  en: "English",
  "zh-CN": "简体中文",
  ja: "日本語",
  es: "Español",
} as const;
export type Language = keyof typeof languages;
export const languageKey = "mailroom.language";
export const languageCodes = Object.keys(languages) as Language[];

export function isLanguage(value: string | null): value is Language {
  return value !== null && Object.hasOwn(languages, value);
}

// A saved choice takes priority over the ordered preferences sent by the browser.
export function resolveLanguage(
  saved: string | null,
  preferred: readonly string[],
): Language {
  if (isLanguage(saved)) return saved;
  for (const tag of preferred) {
    const primary = tag.toLowerCase().split("-")[0];
    if (primary === "zh") return "zh-CN";
    if (isLanguage(primary)) return primary;
  }
  return "en";
}

export function browserLanguage() {
  return resolveLanguage(
    localStorage.getItem(languageKey),
    navigator.languages,
  );
}
