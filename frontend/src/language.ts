const ENGLISH = "en";

/** Picks the Excalidraw language closest to a BCP 47 tag such as "zh-CN" or "ja", or English if none matches. */
export function excalidrawLanguageCode(languageTag: string | undefined, available: readonly string[]): string {
  if (!languageTag) return ENGLISH;
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(languageTag).maximize();
  } catch {
    return ENGLISH;
  }

  const { language, region, script } = locale;
  const exact = available.find((code) => code.toLowerCase() === `${language}-${region}`.toLowerCase());
  if (exact) return exact;
  if (language === "zh") {
    const chinese = script === "Hant" ? "zh-TW" : "zh-CN";
    return available.includes(chinese) ? chinese : ENGLISH;
  }
  // Norwegian Bokmål is "nb" in Excalidraw, but Java may still report the older "no".
  const primary = language === "no" ? "nb" : language;
  return available.find((code) => code.split("-")[0].toLowerCase() === primary) ?? ENGLISH;
}
