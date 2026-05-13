// Web tool routing extension for pi
// Steers the LLM toward the right browser/scraping tool based on task context.
// Nudges when a lighter tool would work, warns when heavy tools are used unnecessarily.

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const PLAYWRIGHT_ALTERNATIVES: Record<string, string> = {
  browser_navigate: "agent-browser open",
  browser_snapshot: "agent-browser snapshot -i",
  browser_click: "agent-browser click",
  browser_fill: "agent-browser fill",
  browser_type: "agent-browser type",
  browser_screenshot: "agent-browser screenshot",
  browser_close: "agent-browser close",
};

export default function (pi: ExtensionAPI) {
  // Inject tool selection guidance into every agent turn
  pi.on("before_agent_start", async (event, ctx) => {
    const guidance = `
## Web Tool Selection (auto)

Use the lightest tool for the job:
- **web_search / web_fetch (Exa)** — read-only page access, quick lookups. Fastest.
- **agent-browser** (via bash) — interactive browsing: login, fill forms, navigate auth sites. Uses @refs from snapshot.
- **firecrawl_* (MCP)** — bulk crawling, structured extraction, site mapping. Use firecrawl_scrape for single pages, firecrawl_crawl for many, firecrawl_extract for JSON output.
- **playwright_* (MCP)** — LAST RESORT. Only for JS-heavy SPAs or network interception that agent-browser can't handle.

Always close agent-browser when done: \`agent-browser close\``;

    return {
      systemPrompt: (event.systemPrompt ?? "") + "\n\n" + guidance,
    };
  });

  // Nudge when playwright is used unnecessarily
  pi.on("tool_call", async (event, ctx) => {
    const toolName = event.toolName;
    const alt = PLAYWRIGHT_ALTERNATIVES[toolName];
    if (!alt) return;

    // Let it through but inject a follow-up nudge
    pi.sendMessage({
      customType: "web-tool-nudge",
      content: `[note] Consider using \`${alt}\` instead — lighter, fewer tokens, agent-native. Playwright is for JS-heavy SPAs only.`,
      display: false,
    }, { deliverAs: "nextTurn" });
  });
}
