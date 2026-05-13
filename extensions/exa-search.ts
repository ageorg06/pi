import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

function getExaApiKey(): string {
  // Try env var first
  if (process.env.EXA_API_KEY) return process.env.EXA_API_KEY;
  // Fall back to mcp.json config
  try {
    const mcpConfig = JSON.parse(
      readFileSync(join(homedir(), ".pi", "agent", "mcp.json"), "utf-8")
    );
    return mcpConfig?.mcpServers?.exa?.env?.EXA_API_KEY || "";
  } catch {
    return "";
  }
}

const EXA_API_KEY = getExaApiKey();

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "web_search",
    label: "Web Search (Exa)",
    description:
      "Search the web using Exa AI. Returns clean text content from top search results. Use for finding current information, news, facts, people, or companies. Describe what you're looking for in natural language, not just keywords.",
    promptSnippet: "Search the web for current information",
    promptGuidelines: [
      "Use web_search when you need current information from the internet that you may not have in your training data.",
      "Use web_fetch when you need to read the full content of a specific URL.",
    ],
    parameters: Type.Object({
      query: Type.String({
        description:
          "Natural language search query. Describe the ideal page, not just keywords. E.g. 'blog post comparing React and Vue performance'. Use category:people or category:company to search LinkedIn profiles/companies.",
      }),
      numResults: Type.Optional(
        Type.Number({
          description: "Number of search results to return (default: 10)",
          minimum: 1,
          maximum: 100,
        })
      ),
    }),
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const numResults = params.numResults || 10;

      onUpdate?.({
        content: [{ type: "text", text: `Searching for: ${params.query}...` }],
      });

      try {
        const response = await fetch("https://api.exa.ai/search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": EXA_API_KEY,
          },
          body: JSON.stringify({
            query: params.query,
            numResults,
            type: "neural",
            contents: {
              text: { maxCharacters: 3000 },
            },
          }),
          signal,
        });

        if (!response.ok) {
          const errorText = await response.text();
          return {
            content: [
              {
                type: "text",
                text: `Exa API error (${response.status}): ${errorText}`,
              },
            ],
            isError: true,
          };
        }

        const data = (await response.json()) as {
          results: Array<{
            title: string;
            url: string;
            publishedDate?: string;
            author?: string;
            text?: string;
            score?: number;
          }>;
        };

        const formatted = data.results
          .map((r, i) => {
            const date = r.publishedDate
              ? ` (${new Date(r.publishedDate).toLocaleDateString()})`
              : "";
            const author = r.author ? ` by ${r.author}` : "";
            const text = r.text ? `\n${r.text}` : "";
            return `### ${i + 1}. ${r.title}${author}${date}\nURL: ${r.url}${text}`;
          })
          .join("\n\n");

        return {
          content: [
            {
              type: "text",
              text: formatted || "No results found.",
            },
          ],
          details: data,
        };
      } catch (err: any) {
        if (err.name === "AbortError") {
          return {
            content: [{ type: "text", text: "Search cancelled." }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: "text",
              text: `Search error: ${err.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  });

  pi.registerTool({
    name: "web_fetch",
    label: "Web Fetch (Exa)",
    description:
      "Fetch and read the full content of one or more URLs as clean markdown. Use after web_search when you need more detail from a specific page, or when you already have a URL you want to read.",
    promptSnippet: "Fetch and read web page content from a URL",
    promptGuidelines: [
      "Use web_fetch when you need the full content of a specific URL found via web_search.",
      "You can fetch multiple URLs in one call.",
    ],
    parameters: Type.Object({
      urls: Type.Array(Type.String(), {
        description: "URLs to fetch and read.",
      }),
      maxCharacters: Type.Optional(
        Type.Number({
          description: "Maximum characters to extract per page (default: 5000)",
          minimum: 1,
        })
      ),
    }),
    async execute(toolCallId, params, signal, onUpdate, ctx) {
      const maxCharacters = params.maxCharacters || 5000;

      onUpdate?.({
        content: [
          {
            type: "text",
            text: `Fetching ${params.urls.length} URL(s)...`,
          },
        ],
      });

      try {
        const response = await fetch("https://api.exa.ai/contents", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": EXA_API_KEY,
          },
          body: JSON.stringify({
            ids: params.urls,
            text: { maxCharacters },
          }),
          signal,
        });

        if (!response.ok) {
          const errorText = await response.text();
          return {
            content: [
              {
                type: "text",
                text: `Exa API error (${response.status}): ${errorText}`,
              },
            ],
            isError: true,
          };
        }

        const data = (await response.json()) as {
          results: Array<{
            title: string;
            url: string;
            text?: string;
          }>;
        };

        const formatted = data.results
          .map((r) => {
            const text = r.text || "No content available.";
            return `## ${r.title}\nURL: ${r.url}\n\n${text}`;
          })
          .join("\n\n---\n\n");

        return {
          content: [
            {
              type: "text",
              text: formatted || "No content fetched.",
            },
          ],
          details: data,
        };
      } catch (err: any) {
        if (err.name === "AbortError") {
          return {
            content: [{ type: "text", text: "Fetch cancelled." }],
            isError: true,
          };
        }
        return {
          content: [
            {
              type: "text",
              text: `Fetch error: ${err.message}`,
            },
          ],
          isError: true,
        };
      }
    },
  });
}