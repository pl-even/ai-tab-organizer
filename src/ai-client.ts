// / classifyTabAgainstGroups() with a Provider + key + model.

import type {
  AIGroupResponse,
  ChromeGroupColor,
  Provider,
  TabInfo,
} from "./types";

const VALID_COLORS: ChromeGroupColor[] = [
  "grey",
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange",
];

// Prompt construction

function buildSystemPrompt(maxGroups: number): string {
  return `You are a browser tab organizer. Your only job is to group a list of
open browser tabs into logical topic categories and return a JSON object —
nothing else, no markdown formatting, no explanation, no code fences.

OUTPUT FORMAT (strict JSON):
{
  "groups": [
    {
      "name": string,       // Short label, <=20 chars, Title Case
      "color": string,      // One of: grey|blue|red|yellow|green|pink|purple|cyan|orange
      "tabIds": number[]    // Tab IDs taken from the input list
    }
  ]
}

RULES:
- Create between 1 and ${maxGroups} groups. Never more than ${maxGroups}.
- Every tab id from the input must appear in exactly one group.
- Tabs from the same domain MAY be split into different groups if their
  topics clearly differ (e.g. github.com/work-repo vs github.com/personal-repo).
- Prefer broader categories over narrow ones. Merge near-duplicate topics
  (e.g. "Python Docs" and "JS Docs") into a single "Dev Docs" group.
- If 1-3 tabs total exist, put them all in one group named "General"
  with color "grey".
- Blank or generic titles ("New Tab", "Untitled") should be grouped by
  domain only.
- Use the British spelling "grey", never "gray".
- Return ONLY the JSON object. No commentary, no code fences.`;
}

function formatTabList(tabs: TabInfo[]): string {
  return tabs
    .map((t) => {
      let domain = "unknown";
      try {
        domain = new URL(t.url).hostname.replace(/^www\./, "");
      } catch {
        // Keep 'unknown' for malformed URLs
      }
      const title = (t.title || "Untitled").slice(0, 80);
      return `[${t.id}] "${title}" | ${domain}`;
    })
    .join("\n");
}

function sanitizeGroupResponse(
  raw: unknown,
  validTabIds: Set<number>,
): AIGroupResponse {
  const result: AIGroupResponse = { groups: [] };
  if (
    !raw ||
    typeof raw !== "object" ||
    !Array.isArray((raw as Record<string, unknown>).groups)
  ) {
    throw new Error(
      "AI response was not in the expected { groups: [...] } shape",
    );
  }

  const seen = new Set<number>();
  for (const g of (raw as { groups: unknown[] }).groups) {
    if (!g || typeof g !== "object") continue;
    const group = g as Record<string, unknown>;
    const name =
      typeof group.name === "string" ? group.name.slice(0, 30) : "Untitled";
    const color: ChromeGroupColor = VALID_COLORS.includes(
      group.color as ChromeGroupColor,
    )
      ? (group.color as ChromeGroupColor)
      : "grey";
    const tabIds = Array.isArray(group.tabIds)
      ? group.tabIds.filter(
          (id): id is number =>
            typeof id === "number" && validTabIds.has(id) && !seen.has(id),
        )
      : [];
    tabIds.forEach((id) => seen.add(id));
    if (tabIds.length > 0) {
      result.groups.push({ name, color, tabIds });
    }
  }

  const missing = [...validTabIds].filter((id) => !seen.has(id));
  if (missing.length > 0) {
    result.groups.push({ name: "Other", color: "grey", tabIds: missing });
  }

  return result;
}

/** Strips ```json fences some models add even when told not to. */
function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : text).trim();
}

// Each provider has a different request/response shape these functions normalize

async function completeWithGemini(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string,
  maxTokens: number,
): Promise<string> {
  if (!apiKey)
    throw new Error(
      "No Gemini API key set. Open extension options to add one.",
    );

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: maxTokens,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 400 && body.includes("API_KEY_INVALID")) {
      throw new Error(
        "Invalid Gemini API key. Check it in the extension options.",
      );
    }
    if (response.status === 429) {
      throw new Error(
        "Gemini free-tier rate limit hit. Wait a minute and try again.",
      );
    }
    throw new Error(
      `Gemini request failed (${response.status}): ${body.slice(0, 200)}`,
    );
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string") {
    // Common cause: response blocked by safety filters or candidates empty
    const blockReason = data?.promptFeedback?.blockReason;
    throw new Error(
      blockReason
        ? `Gemini blocked the response (${blockReason}).`
        : "Unexpected response shape from Gemini.",
    );
  }
  return text;
}

async function completeWithGroq(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string,
  maxTokens: number,
  jsonMode: boolean,
): Promise<string> {
  if (!apiKey)
    throw new Error("No Groq API key set. Open extension options to add one.");

  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: maxTokens,
        ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    },
  );

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 401) {
      throw new Error(
        "Invalid Groq API key. Check it in the extension options.",
      );
    }
    if (response.status === 429) {
      throw new Error(
        "Groq free-tier rate limit hit. Wait a moment and try again.",
      );
    }
    throw new Error(
      `Groq request failed (${response.status}): ${body.slice(0, 200)}`,
    );
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new Error("Unexpected response shape from Groq.");
  }
  return content;
}

async function completeWithOpenAI(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string,
  maxTokens: number,
): Promise<string> {
  if (!apiKey)
    throw new Error(
      "No OpenAI API key set. Open extension options to add one.",
    );

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: maxTokens,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    if (response.status === 401) {
      throw new Error(
        "Invalid OpenAI API key. Check it in the extension options.",
      );
    }
    if (response.status === 429) {
      throw new Error(
        "OpenAI rate limit / quota error. This usually means no billing is set up on your account.",
      );
    }
    throw new Error(
      `OpenAI request failed (${response.status}): ${body.slice(0, 200)}`,
    );
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new Error("Unexpected response shape from OpenAI.");
  }
  return content;
}

async function complete(
  provider: Provider,
  systemPrompt: string,
  userPrompt: string,
  apiKey: string,
  model: string,
  maxTokens: number,
): Promise<string> {
  switch (provider) {
    case "gemini":
      return completeWithGemini(
        systemPrompt,
        userPrompt,
        apiKey,
        model,
        maxTokens,
      );
    case "groq":
      // Groqs json_object mode requires the json to appear in the prompt
      return completeWithGroq(
        systemPrompt,
        userPrompt,
        apiKey,
        model,
        maxTokens,
        true,
      );
    case "openai":
      return completeWithOpenAI(
        systemPrompt,
        userPrompt,
        apiKey,
        model,
        maxTokens,
      );
  }
}

// Public API

export async function organizeTabsWithAI(
  tabs: TabInfo[],
  provider: Provider,
  apiKey: string,
  model: string,
  maxGroups: number,
): Promise<AIGroupResponse> {
  if (tabs.length === 0) {
    return { groups: [] };
  }

  const systemPrompt = buildSystemPrompt(maxGroups);
  const userPrompt = `TABS TO ORGANIZE:\n${formatTabList(tabs)}`;

  const rawText = await complete(
    provider,
    systemPrompt,
    userPrompt,
    apiKey,
    model,
    1000,
  );

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(rawText));
  } catch {
    throw new Error(`${provider} did not return valid JSON.`);
  }

  const validTabIds = new Set(tabs.map((t) => t.id));
  return sanitizeGroupResponse(parsed, validTabIds);
}

export async function classifyTabAgainstGroups(
  tab: TabInfo,
  existingGroupNames: string[],
  provider: Provider,
  apiKey: string,
  model: string,
): Promise<{ matchedGroup: string | null; newGroupName: string | null }> {
  let domain = "unknown";
  try {
    domain = new URL(tab.url).hostname.replace(/^www\./, "");
  } catch {
    // leave as 'unknown'
  }

  const prompt = `You are a strict tab categorizer.

Existing tab groups: ${existingGroupNames.length > 0 ? existingGroupNames.join(", ") : "(none yet)"}

New tab:
Title: "${(tab.title || "Untitled").slice(0, 80)}"
Domain: ${domain}

Does this tab CLEARLY belong in one of the existing groups above, based on
topic? Only say yes if the topic genuinely matches — do not force a weak or
unrelated tab into an existing group just because a group exists.

If it clearly matches an existing group, respond with exactly that group's
name, character-for-character.
Otherwise, respond with exactly: NEW: <short group name>

Respond with PLAIN TEXT ONLY. Do NOT use JSON. Do NOT use markdown. Do NOT
add quotes, punctuation, reasoning, or any explanation — just the name.

Example good replies:
Work
NEW: Shopping`;

  // No system prompt needed
  const rawText = await complete(provider, "", prompt, apiKey, model, 60);
  const answer = extractClassificationAnswer(rawText);

  if (answer.toUpperCase().startsWith("NEW:")) {
    const newGroupName = answer.slice(4).trim().slice(0, 30) || "General";
    return { matchedGroup: null, newGroupName };
  }

  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const normalizedAnswer = normalize(answer);
  const matched = existingGroupNames.find(
    (name) => normalize(name) === normalizedAnswer,
  );

  if (matched) {
    return { matchedGroup: matched, newGroupName: null };
  }

  return { matchedGroup: null, newGroupName: answer.slice(0, 30) || "General" };
}

/**
 Gemini ingnores prompt
 */
function extractClassificationAnswer(rawText: string): string {
  let text = extractJson(rawText).trim();

  // If it parses as JSON dig out whatever value looks like the answer
  // first string field found
  try {
    const parsed = JSON.parse(text);
    if (typeof parsed === "string") {
      text = parsed;
    } else if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      // for gemini especially
      const preferredKeys = [
        "group",
        "groupName",
        "answer",
        "name",
        "value",
        "result",
      ];
      let picked: string | undefined;
      for (const k of preferredKeys) {
        if (typeof obj[k] === "string") {
          picked = obj[k] as string;
          break;
        }
      }
      if (!picked) {
        const values = Object.values(obj);
        picked = values.find((v): v is string => typeof v === "string");
      }
      if (picked) text = picked;
    } else if (Array.isArray(parsed) && typeof parsed[0] === "string") {
      text = parsed[0];
    }
  } catch {
    // Not JSON catch it
  }

  return text
    .trim()
    .replace(/^["'`]+|["'`]+$/g, "") // strip wrapping quotes/backticks
    .replace(/[.;]\s*$/, "") // strip trailing punctuation
    .trim();
}
