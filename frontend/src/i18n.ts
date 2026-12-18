export const SUPPORTED_LOCALES = ["en", "zh-CN"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];
export type MessageParameters = Record<string, string | number>;

const enMessages = {
  "app.save.error": "Unable to save: {message}",
  "app.save.retry": "Retry save",
  "app.load.title": "Unable to open this drawing",
  "app.load.fallback": "The drawing could not be loaded.",
  "app.load.unchanged": "The file has not been changed. Check its contents and reopen it.",
  "bridge.changedOutsideEditor": "The drawing changed outside this editor. Retry saving the reloaded drawing.",
  "bridge.pngChangedWhileEditing": "The PNG changed on disk while you were editing. Reopen it to load the external changes.",
  "bridge.updateDocument": "Unable to update the drawing.",
  "bridge.ideSave": "The IDE could not save this file.",
  "bridge.saveFailed": "Unable to save the drawing.",
  "scene.invalidRoot": "The file must contain an Excalidraw JSON object.",
  "scene.notExcalidraw": "The file is not an Excalidraw drawing.",
  "scene.invalidElements": "The drawing does not contain a valid elements array.",
  "scene.invalidAppState": "The drawing contains an invalid appState object.",
  "scene.invalidFiles": "The drawing contains an invalid files object.",
  "fileCodec.unreadableImage": "This image does not contain readable Excalidraw scene data. Use an image saved with ‘Embed scene’ enabled.",
  "filePersistence.reloaded": "The drawing was reloaded before saving completed."
} as const;

export type MessageKey = keyof typeof enMessages;

const zhCNMessages: Record<MessageKey, string> = {
  "app.save.error": "无法保存：{message}",
  "app.save.retry": "重试保存",
  "app.load.title": "无法打开此绘图",
  "app.load.fallback": "无法加载该绘图。",
  "app.load.unchanged": "文件未被更改。请检查文件内容后重新打开。",
  "bridge.changedOutsideEditor": "绘图已在此编辑器之外发生变化。请重新加载绘图后再尝试保存。",
  "bridge.pngChangedWhileEditing": "编辑期间 PNG 文件已在磁盘上发生变化。请重新打开它以加载外部修改。",
  "bridge.updateDocument": "无法更新绘图。",
  "bridge.ideSave": "IDE 无法保存此文件。",
  "bridge.saveFailed": "无法保存绘图。",
  "scene.invalidRoot": "文件必须包含一个 Excalidraw JSON 对象。",
  "scene.notExcalidraw": "该文件不是 Excalidraw 绘图。",
  "scene.invalidElements": "绘图未包含有效的 elements 数组。",
  "scene.invalidAppState": "绘图包含无效的 appState 对象。",
  "scene.invalidFiles": "绘图包含无效的 files 对象。",
  "fileCodec.unreadableImage": "此图片不包含可读取的 Excalidraw 场景数据。请使用启用“嵌入场景”后保存的图片。",
  "filePersistence.reloaded": "绘图在保存完成前已重新加载。"
};

export const translations: Record<Locale, Record<MessageKey, string>> = {
  en: enMessages,
  "zh-CN": zhCNMessages
};

let currentLocale: Locale = "en";
const listeners = new Set<() => void>();
const messageKeysByText = new Map<string, MessageKey>();

for (const locale of SUPPORTED_LOCALES) {
  for (const [key, message] of Object.entries(translations[locale])) {
    messageKeysByText.set(message, key as MessageKey);
  }
}

function updateDocumentLanguage() {
  if (typeof document !== "undefined") {
    document.documentElement.lang = currentLocale;
  }
}

updateDocumentLanguage();

export function normalizeLocale(value: unknown): Locale {
  return value === "zh-CN" || value === "en" ? value : "en";
}

export function getLocale(): Locale {
  return currentLocale;
}

export function setLocale(value: unknown) {
  const nextLocale = normalizeLocale(value);
  if (nextLocale === currentLocale) {
    updateDocumentLanguage();
    return;
  }

  currentLocale = nextLocale;
  updateDocumentLanguage();
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function t(key: MessageKey, parameters?: MessageParameters): string {
  const message = translations[currentLocale][key] ?? enMessages[key];
  if (!parameters) return message;

  return message.replace(/\{([^{}]+)\}/g, (placeholder, name: string) => (
    Object.prototype.hasOwnProperty.call(parameters, name)
      ? String(parameters[name])
      : placeholder
  ));
}

export class I18nError extends Error {
  constructor(readonly messageKey: MessageKey) {
    super(enMessages[messageKey]);
    this.name = "I18nError";
  }
}

export function isI18nError(error: unknown): error is I18nError {
  return error instanceof I18nError;
}

export function findMessageKey(text: string): MessageKey | undefined {
  return messageKeysByText.get(text);
}
