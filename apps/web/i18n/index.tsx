import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  browserLanguage,
  isLanguage,
  languageKey,
  type Language,
} from "../../i18n/language";
import { en, type Messages } from "./en";
import { zh } from "./zh";
import { ja } from "./ja";
import { es } from "./es";
import { formatters } from "./format";

const messages: Record<Language, Messages> = { en, "zh-CN": zh, ja, es };

function catalog(language: Language) {
  return { language, ...messages[language], ...formatters(language) };
}

export type Copy = ReturnType<typeof catalog>;
export type TextKey = {
  [K in keyof Messages]: Messages[K] extends string ? K : never;
}[keyof Messages];

const LanguageContext = createContext<{
  ui: Copy;
  select: (language: Language) => void;
} | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [ui, set] = useState(() => catalog(browserLanguage()));
  function select(language: Language) {
    localStorage.setItem(languageKey, language);
    set(catalog(language));
  }
  useEffect(() => {
    document.documentElement.lang = ui.language;
    document.title = "Agent Mailroom · " + ui.title;
  }, [ui]);
  useEffect(() => {
    function changed(event: StorageEvent) {
      if (event.key === languageKey && isLanguage(event.newValue))
        set(catalog(event.newValue));
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  return (
    <LanguageContext.Provider value={{ ui, select }}>
      {children}
    </LanguageContext.Provider>
  );
}
export function useLanguage() {
  return useContext(LanguageContext)!;
}
export function useCopy() {
  return useLanguage().ui;
}

// Keep transient errors in the same language as the current form.
export function useFeedback() {
  const ui = useCopy();
  const [key, set] = useState<TextKey | "">("");
  return [key && ui[key], set] as const;
}
