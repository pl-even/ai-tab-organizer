/* Thin wrapper around chrome.storage.sync so settings access is consistent
 and typed everywhere in the extension.*/

import { DEFAULT_SETTINGS, type ExtensionSettings } from "./types";

export async function getSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.sync.get([
    "provider",
    "geminiKey",
    "groqKey",
    "openaiKey",
    "model",
    "maxGroups",
    "autoGroup",
  ]);
  return {
    provider: stored.provider ?? DEFAULT_SETTINGS.provider,
    geminiKey: stored.geminiKey ?? "",
    groqKey: stored.groqKey ?? "",
    openaiKey: stored.openaiKey ?? "",
    model: stored.model ?? DEFAULT_SETTINGS.model,
    maxGroups: stored.maxGroups ?? DEFAULT_SETTINGS.maxGroups,
    autoGroup: stored.autoGroup ?? DEFAULT_SETTINGS.autoGroup,
  };
}

export async function saveSettings(settings: ExtensionSettings): Promise<void> {
  await chrome.storage.sync.set(settings);
}
