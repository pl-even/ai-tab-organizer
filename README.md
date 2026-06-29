# AI Tab Organizer

A Chrome extension (Manifest V3) that organizes your open browser tabs into
AI-generated groups. Supports **Gemini** and **Groq** as well as **OpenAI**. Includes a settings
page and an optional auto-grouping mode that sorts new tabs as you open them.

## Features

- **Multi-provider** — choose Gemini, Groq, or OpenAI in settings. Switching
  providers keeps each one's API key saved separately.
- **One-click organize** — groups every open tab (across all windows) into
  labeled, colored Chrome tab groups based on topic.
- **Auto-grouping** — when enabled, new tabs are automatically slotted into
  an existing group as soon as they finish loading (matched by domain first,
  then by AI classification — so most assignments cost zero API calls).
- **Settings page** — bring your own API key, pick a model, set a max
  group count.
- **Ungroup all** — instantly clear every group with one click.

## How it works

```
Popup click → background.ts reads all tabs → sends titles+URLs to the
chosen provider → provider returns { groups: [...] } as JSON →
chrome.tabs.group() + chrome.tabGroups.update() apply the result
```

For auto-grouping, a new tab first checks whether another tab from the same
domain is already in a group (free, no API call). Only if there's no domain
match does it ask the AI which existing group — or new group — it belongs in.

## Project structure

```
ai-tab-organizer/
├── public/
│   ├── manifest.json
│   ├── popup.html
│   ├── options.html
│   └── icons/
├── src/
│   ├── background.ts
│   ├── ai-client.ts
│   ├── storage.ts
│   ├── types.ts
│   ├── popup.ts
│   └── options.ts
├── vite.config.ts
├── tsconfig.json
└── package.json
```

## Setup

```bash
npm install
npm run build
```

This produces a `dist/` folder ready to load into Chrome.

## Load it into Chrome

1. Run `npm run build`.
2. Open `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `dist/` folder.
5. Click the extension icon → **Settings** → pick a provider tab (Gemini
   recommended) → paste your API key → **Save**.

## Usage

- Click the extension icon and hit **Organize tabs** to group everything
  currently open.
- Toggle **Auto-group new tabs** in Settings to have new tabs sorted
  automatically as you browse.
- Hit **Ungroup all** to reset.

## Development

```bash
npm run watch
```

Rebuilds on file changes. Reload the extension in `chrome://extensions`
after each rebuild (click the refresh icon on the extension's card).
