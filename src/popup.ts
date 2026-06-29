// Popup script: wires up the three buttons and shows status/errors inline.

import { getSettings } from "./storage";
import { getActiveKey } from "./types";
import type { ExtensionMessage, OrganizeResult } from "./types";

const organizeBtn = document.getElementById(
  "btn-organize",
) as HTMLButtonElement;
const ungroupBtn = document.getElementById("btn-ungroup") as HTMLButtonElement;
const optionsBtn = document.getElementById("btn-options") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLDivElement;

function setStatus(text: string, kind: "idle" | "success" | "error" = "idle") {
  statusEl.textContent = text;
  statusEl.className = kind === "idle" ? "" : kind;
}

function sendMessage(message: ExtensionMessage): Promise<OrganizeResult> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response: OrganizeResult) => {
      resolve(
        response ?? { ok: false, error: "No response from background script." },
      );
    });
  });
}

organizeBtn.addEventListener("click", async () => {
  organizeBtn.disabled = true;
  setStatus("Organizing tabs...");

  const result = await sendMessage({ action: "organize" });

  if (result.ok) {
    setStatus(
      `Created ${result.groupCount} group(s) from ${result.tabCount} tabs.`,
      "success",
    );
  } else {
    setStatus(result.error ?? "Something went wrong.", "error");
  }
  organizeBtn.disabled = false;
});

ungroupBtn.addEventListener("click", async () => {
  ungroupBtn.disabled = true;
  setStatus("Ungrouping...");

  const result = await sendMessage({ action: "ungroupAll" });

  if (result.ok) {
    setStatus(
      result.tabCount
        ? `Ungrouped ${result.tabCount} tab(s).`
        : "Nothing to ungroup.",
      "success",
    );
  } else {
    setStatus(result.error ?? "Something went wrong.", "error");
  }
  ungroupBtn.disabled = false;
});

optionsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

// On open give a quick hint if there's no API key set yet for the active provider.
getSettings().then((settings) => {
  if (!getActiveKey(settings)) {
    setStatus(
      `No ${settings.provider} API key set — open Settings to add one.`,
    );
  }
});
