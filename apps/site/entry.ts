import { browserLanguage } from "../i18n/language";

// Explicit language URLs are shareable. Only the neutral entry negotiates language.
const language = browserLanguage();
if (language !== document.documentElement.lang)
  location.replace("./" + language + ".html" + location.search + location.hash);
