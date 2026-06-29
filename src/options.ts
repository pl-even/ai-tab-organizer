// Options page script: loads saved settings on open, validates and saves them

import { getSettings, saveSettings } from "./storage";
import {
  PROVIDER_MODELS,
  type ExtensionSettings,
  type Provider,
} from "./types";

const providerTabs = document.querySelectorAll<HTMLDivElement>(".provider-tab");
const keyFields = document.querySelectorAll<HTMLDivElement>(".key-field");
const geminiKeyInput = document.getElementById("geminiKey") as HTMLInputElement;
const groqKeyInput = document.getElementById("groqKey") as HTMLInputElement;
const openaiKeyInput = document.getElementById("openaiKey") as HTMLInputElement;
const modelSelect = document.getElementById("model") as HTMLSelectElement;
const maxGroupsSelect = document.getElementById(
  "maxGroups",
) as HTMLSelectElement;
const autoGroupCheckbox = document.getElementById(
  "autoGroup",
) as HTMLInputElement;
const saveBtn = document.getElementById("save") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLSpanElement;

let activeProvider: Provider = "gemini";

function setStatus(text: string, isError = false) {
  statusEl.textContent = text;
  statusEl.className = isError ? "error" : "";
}

function keyInputFor(provider: Provider): HTMLInputElement {
  return provider === "gemini"
    ? geminiKeyInput
    : provider === "groq"
      ? groqKeyInput
      : openaiKeyInput;
}

function populateModelOptions(provider: Provider, selectedModel?: string) {
  modelSelect.innerHTML = "";
  for (const { value, label } of PROVIDER_MODELS[provider]) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    modelSelect.appendChild(opt);
  }
  // If the previously saved model belongs to this provider, keep it selected;
  // otherwise default to the first (recommended) model for the provider.
  if (
    selectedModel &&
    PROVIDER_MODELS[provider].some((m) => m.value === selectedModel)
  ) {
    modelSelect.value = selectedModel;
  }
}

function selectProvider(provider: Provider, savedModel?: string) {
  activeProvider = provider;
  providerTabs.forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.provider === provider);
  });
  keyFields.forEach((field) => {
    field.classList.toggle("active", field.dataset.provider === provider);
  });
  populateModelOptions(provider, savedModel);
}

providerTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const provider = tab.dataset.provider as Provider;
    selectProvider(provider);
  });
});

async function loadSettings() {
  const settings = await getSettings();
  geminiKeyInput.value = settings.geminiKey;
  groqKeyInput.value = settings.groqKey;
  openaiKeyInput.value = settings.openaiKey;
  maxGroupsSelect.value = String(settings.maxGroups);
  autoGroupCheckbox.checked = settings.autoGroup;
  selectProvider(settings.provider, settings.model);
}

// Key prefixes drift over time as providers roll out new key formats for groq both AQ and Alza
function validateKey(_provider: Provider, key: string): string | null {
  if (!key) return null; // empty is allowed (user just hasn't filled it in yet)
  if (key.length < 10) {
    return "That key looks too short — double check you copied the whole thing.";
  }
  if (/\s/.test(key)) {
    return "That key contains a space — double check you copied it cleanly.";
  }
  return null;
}

async function handleSave() {
  const key = keyInputFor(activeProvider).value.trim();
  const validationError = validateKey(activeProvider, key);
  if (validationError) {
    setStatus(validationError, true);
    return;
  }

  const settings: ExtensionSettings = {
    provider: activeProvider,
    geminiKey: geminiKeyInput.value.trim(),
    groqKey: groqKeyInput.value.trim(),
    openaiKey: openaiKeyInput.value.trim(),
    model: modelSelect.value,
    maxGroups: Number(maxGroupsSelect.value) || 8,
    autoGroup: autoGroupCheckbox.checked,
  };

  await saveSettings(settings);
  setStatus("Saved!");
  setTimeout(() => setStatus(""), 2000);
}

saveBtn.addEventListener("click", handleSave);

loadSettings();
