// Shared types used across background, popup, and options scripts.

export interface TabInfo {
  id: number;
  title: string;
  url: string;
}

export interface AIGroup {
  name: string;
  color: ChromeGroupColor;
  tabIds: number[];
}

export interface AIGroupResponse {
  groups: AIGroup[];
}

// Chrome's tabGroups API spells it "grey", not "gray".
export type ChromeGroupColor =
  | 'grey'
  | 'blue'
  | 'red'
  | 'yellow'
  | 'green'
  | 'pink'
  | 'purple'
  | 'cyan'
  | 'orange';

export type Provider = 'gemini' | 'groq' | 'openai';

export const PROVIDER_MODELS: Record<Provider, { value: string; label: string }[]> = {
  gemini: [
    { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (recommended — free tier)' },
    { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash (free tier)' },
    { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro (smarter, lower free quota)' },
  ],
  groq: [
    { value: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant (fastest, free)' },
    { value: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile (smarter, free)' },
  ],
  openai: [
    { value: 'gpt-4o-mini', label: 'gpt-4o-mini (paid)' },
    { value: 'gpt-4o', label: 'gpt-4o (paid)' },
  ],
};

export interface ExtensionSettings {
  provider: Provider;
  // Separate key per provider so switching providers doesn't wipe the other's key.
  geminiKey: string;
  groqKey: string;
  openaiKey: string;
  model: string;
  maxGroups: number;
  autoGroup: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  provider: 'gemini',
  geminiKey: '',
  groqKey: '',
  openaiKey: '',
  model: PROVIDER_MODELS.gemini[0].value,
  maxGroups: 8,
  autoGroup: false,
};

/** Returns the active provider's API key from settings. */
export function getActiveKey(settings: ExtensionSettings): string {
  switch (settings.provider) {
    case 'gemini':
      return settings.geminiKey;
    case 'groq':
      return settings.groqKey;
    case 'openai':
      return settings.openaiKey;
  }
}

// Message types sent between popup.ts <-> background.ts
export type ExtensionMessage =
  | { action: 'organize' }
  | { action: 'ungroupAll' }
  | { action: 'organizeStatus' };

export interface OrganizeResult {
  ok: boolean;
  groupCount?: number;
  tabCount?: number;
  error?: string;
}
