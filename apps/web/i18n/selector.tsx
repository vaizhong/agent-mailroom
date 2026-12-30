import "./selector.css";
import { ChevronDown, Globe2 } from "lucide-react";
import { isLanguage, languages, languageCodes } from "../../i18n/language";
import { useLanguage } from "./index";

export function LanguageSelector() {
  const { ui, select } = useLanguage();
  return (
    <label className="language-picker" title={ui.languageLabel}>
      <Globe2 aria-hidden="true" />
      <span aria-hidden="true">{languages[ui.language]}</span>
      <ChevronDown aria-hidden="true" />
      <select
        aria-label={ui.languageLabel}
        value={ui.language}
        onChange={(e) => {
          const next = e.target.value;
          if (isLanguage(next)) select(next);
        }}
      >
        {languageCodes.map((code) => (
          <option key={code} value={code} lang={code}>
            {languages[code]}
          </option>
        ))}
      </select>
    </label>
  );
}
