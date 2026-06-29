// Background service worker (MV3).
// Handles: manual Organize requests from the popup, Ungroup all and autogrouping

import { classifyTabAgainstGroups, organizeTabsWithAI } from "./ai-client";
import { getSettings } from "./storage";
import { getActiveKey } from "./types";
import type { ExtensionMessage, OrganizeResult, TabInfo } from "./types";

// Helpers

function isGroupable(tab: chrome.tabs.Tab): boolean {
  if (!tab.id || !tab.url) return false;
  if (tab.pinned) return false;
  if (
    tab.url.startsWith("chrome://") ||
    tab.url.startsWith("chrome-extension://") ||
    tab.url.startsWith("about:")
  ) {
    return false;
  }
  return true;
}

function toTabInfo(tab: chrome.tabs.Tab): TabInfo {
  return { id: tab.id!, title: tab.title ?? "", url: tab.url ?? "" };
}

// Manual organize from button

async function organizeAllTabs(): Promise<OrganizeResult> {
  const settings = await getSettings();
  const apiKey = getActiveKey(settings);
  if (!apiKey) {
    return {
      ok: false,
      error: `No ${settings.provider} API key set. Open extension options first.`,
    };
  }

  const allTabs = await chrome.tabs.query({});
  const groupable = allTabs.filter(isGroupable);

  if (groupable.length === 0) {
    return { ok: false, error: "No groupable tabs found." };
  }

  const tabInfos = groupable.map(toTabInfo);

  let response;
  try {
    response = await organizeTabsWithAI(
      tabInfos,
      settings.provider,
      apiKey,
      settings.model,
      settings.maxGroups,
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const ungroupableIds = groupable.map((t) => t.id!);
  if (ungroupableIds.length > 0) {
    await chrome.tabs.ungroup(ungroupableIds);
  }

  for (const group of response.groups) {
    if (group.tabIds.length === 0) continue;
    const groupId = await chrome.tabs.group({ tabIds: group.tabIds });
    await chrome.tabGroups.update(groupId, {
      title: group.name,
      color: group.color,
      collapsed: false,
    });
  }

  return {
    ok: true,
    groupCount: response.groups.length,
    tabCount: tabInfos.length,
  };
}

async function ungroupAllTabs(): Promise<OrganizeResult> {
  const allTabs = await chrome.tabs.query({});
  const groupedIds = allTabs
    .filter(
      (t) =>
        t.groupId !== undefined &&
        t.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE,
    )
    .map((t) => t.id!)
    .filter((id): id is number => typeof id === "number");

  if (groupedIds.length === 0) {
    return { ok: true, tabCount: 0 };
  }

  await chrome.tabs.ungroup(groupedIds);
  return { ok: true, tabCount: groupedIds.length };
}

// Auto-grouping after, chrome,tabs.updated

const debounceTimers = new Map<number, ReturnType<typeof setTimeout>>();
const DEBOUNCE_MS = 1500;

async function autoAssignTab(tab: chrome.tabs.Tab): Promise<void> {
  const settings = await getSettings();
  const apiKey = getActiveKey(settings);
  if (!settings.autoGroup || !apiKey) return;
  if (!isGroupable(tab)) return;
  if (tab.groupId && tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) return;

  const existingGroups = await chrome.tabGroups.query({
    windowId: tab.windowId,
  });
  const existingNames = existingGroups
    .map((g) => g.title)
    .filter((t): t is string => Boolean(t));

  //  free domain match against tabs already in a group
  let tabDomain = "";
  try {
    tabDomain = new URL(tab.url!).hostname.replace(/^www\./, "");
  } catch {
    return;
  }

  const allTabs = await chrome.tabs.query({ windowId: tab.windowId });
  const domainMatch = allTabs.find((t) => {
    if (!t.url || t.id === tab.id) return false;
    if (!t.groupId || t.groupId === chrome.tabGroups.TAB_GROUP_ID_NONE)
      return false;
    try {
      return new URL(t.url).hostname.replace(/^www\./, "") === tabDomain;
    } catch {
      return false;
    }
  });

  if (domainMatch && domainMatch.groupId !== undefined) {
    await chrome.tabs.group({
      tabIds: [tab.id!],
      groupId: domainMatch.groupId,
    });
    return;
  }

  if (existingGroups.length === 0) return;

  // ask the AI to classify against existing group names
  try {
    const { matchedGroup, newGroupName } = await classifyTabAgainstGroups(
      toTabInfo(tab),
      existingNames,
      settings.provider,
      apiKey,
      settings.model,
    );

    if (matchedGroup) {
      const target = existingGroups.find((g) => g.title === matchedGroup);
      if (target) {
        await chrome.tabs.group({ tabIds: [tab.id!], groupId: target.id });
      }
    } else if (newGroupName) {
      const groupId = await chrome.tabs.group({ tabIds: [tab.id!] });
      await chrome.tabGroups.update(groupId, {
        title: newGroupName,
        color: "grey",
      });
    }
  } catch (err) {
    console.warn("[AI Tab Organizer] auto-group classification failed:", err);
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;

  const existing = debounceTimers.get(tabId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(() => {
    debounceTimers.delete(tabId);
    autoAssignTab(tab).catch((err) =>
      console.warn("[AI Tab Organizer] autoAssignTab error:", err),
    );
  }, DEBOUNCE_MS);

  debounceTimers.set(tabId, timer);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const existing = debounceTimers.get(tabId);
  if (existing) {
    clearTimeout(existing);
    debounceTimers.delete(tabId);
  }
});

// Message handling

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, _sender, sendResponse) => {
    if (message.action === "organize") {
      organizeAllTabs().then(sendResponse);
      return true;
    }
    if (message.action === "ungroupAll") {
      ungroupAllTabs().then(sendResponse);
      return true;
    }
    return false;
  },
);
