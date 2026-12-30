import { Search, X } from "lucide-react";
import { useCopy } from "../i18n";

export function MailSearch({
  combined,
  query,
  value,
  change,
  submit,
  clear,
}: {
  combined: boolean;
  query: string;
  value: string;
  change: (value: string) => void;
  submit: (term: string) => void;
  clear: () => void;
}) {
  const ui = useCopy();
  const term = value.trim();
  const pending = term !== "" && term !== query;
  return (
    <form
      className="mail-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        submit(term);
        document.getElementById("mail-search")?.blur();
      }}
    >
      <label htmlFor="mail-search" title={ui.searchMail}>
        <Search aria-hidden="true" />
      </label>
      <input
        type="search"
        enterKeyHint="search"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (value || query) clear();
          else event.currentTarget.blur();
        }}
        value={value}
        onChange={(event) => change(event.target.value)}
        maxLength={150}
        id="mail-search"
        aria-label={combined ? ui.searchAll : ui.searchOne}
        placeholder={ui.searchHint}
        aria-keyshortcuts="/"
      />
      {query || value ? (
        <button
          type="button"
          aria-label={ui.clearSearch}
          title={ui.clearSearch}
          onClick={clear}
        >
          <X />
        </button>
      ) : (
        <kbd aria-hidden="true">/</kbd>
      )}
      {pending && (
        <button type="submit" className="submit-search">
          {ui.search}
        </button>
      )}
    </form>
  );
}
