import type { Language } from "../../i18n/language";

export function formatters(language: Language) {
  const dateTime = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const short = new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const time = new Intl.DateTimeFormat(language, {
    hour: "numeric",
    minute: "2-digit",
  });
  const day = new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
  });
  const fullDay = new Intl.DateTimeFormat(language, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const list = new Intl.ListFormat(language, {
    style: "short",
    type: "conjunction",
  });
  return {
    dateTime: dateTime.format,
    stamp: short.format,
    time: time.format,
    day: day.format,
    fullDay: fullDay.format,
    list: (values: string[]) => list.format(values),
  };
}
