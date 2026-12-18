import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  findMessageKey,
  getLocale,
  I18nError,
  setLocale,
  subscribeLocale,
  SUPPORTED_LOCALES,
  t,
  translations
} from "./i18n";

const englishKeys = Object.keys(translations.en).sort();
const placeholders = (message: string) => [...message.matchAll(/\{([^{}]+)\}/g)].map(match => match[1]).sort();

describe("i18n", () => {
  beforeEach(() => {
    setLocale("en");
  });

  afterEach(() => {
    setLocale("en");
    vi.unstubAllGlobals();
  });

  it("has the same complete keys and placeholders in every locale", () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(translations[locale]).sort()).toEqual(englishKeys);
      for (const key of englishKeys) {
        const message = translations[locale][key as keyof typeof translations.en];
        expect(message).toBeTruthy();
        expect(placeholders(message)).toEqual(placeholders(translations.en[key as keyof typeof translations.en]));
      }
    }
  });

  it("defaults to English for unsupported locales and interpolates parameters", () => {
    setLocale("fr");
    expect(getLocale()).toBe("en");
    expect(t("app.save.error", { message: "disk full" })).toBe("Unable to save: disk full");

    setLocale("zh-CN");
    expect(t("app.save.error", { message: "disk full" })).toBe("无法保存：disk full");
  });

  it("notifies subscribers and updates the document language", () => {
    const documentElement = { lang: "en" };
    vi.stubGlobal("document", { documentElement });
    const listener = vi.fn();
    const unsubscribe = subscribeLocale(listener);

    setLocale("zh-CN");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(documentElement.lang).toBe("zh-CN");

    unsubscribe();
    setLocale("en");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(documentElement.lang).toBe("en");
  });

  it("retains English error messages and maps bridge messages back to keys", () => {
    const error = new I18nError("filePersistence.reloaded");
    expect(error.message).toBe("The drawing was reloaded before saving completed.");
    expect(findMessageKey(error.message)).toBe("filePersistence.reloaded");

    setLocale("zh-CN");
    expect(findMessageKey(t("filePersistence.reloaded"))).toBe("filePersistence.reloaded");
    expect(findMessageKey("绘图已在此编辑器之外发生变化。请重新加载绘图后再尝试保存。"))
      .toBe("bridge.changedOutsideEditor");
  });
});
