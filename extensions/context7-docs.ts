import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

function getContext7ApiKey(): string {
  if (process.env.CONTEXT7_API_KEY) return process.env.CONTEXT7_API_KEY;
  try {
    const mcpConfig = JSON.parse(
      readFileSync(join(homedir(), ".pi", "agent", "mcp.json"), "utf-8")
    );
    return mcpConfig?.mcpServers?.context7?.env?.CONTEXT7_API_KEY || "";
  } catch {
    return "";
  }
}

const CONTEXT7_API_KEY = getContext7ApiKey();

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "context7_resolve",
    label: "Resolve Library (Context7)",
    description:
      "Search for a library on Context7 to resolve its ID. Use this before context7_docs to find the correct library ID for a library, framework, or package. Returns matching libraries with their IDs.",
    promptSnippet:
      "Resolve a library name to a Context7 ID for documentation lookup",
    promptGuidelines: [
      "Use context7_resolve first to find the library ID, then use context7_docs with that ID to query documentation.",
      "Library IDs look like /vercel/next.js, /websites/example_com, /npm/react, etc.",
    ],
    parameters: Type.Object({
      libraryName: Type.String({
        description:
          "Name of the library or framework to search for (e.g., 'react', 'django', 'next.js', 'tailwind css')",
      }),
      query: Type.Optional(
        Type.String({
          description:
            "Optional: describe what you're trying to do to get better-matched results",
        })
      ),
    }),
    async execute(_toolCallId, params, signal, onUpdate, _ctx) {
      onUpdate?.({
        content: [
          {
            type: "text",
            text: `Searching Context7 for: ${params.libraryName}...`,
          },
        ],
      });

      try {
        const searchParams = new URLSearchParams({
          libraryName: params.libraryName,
        });
        if (params.query) {
          searchParams.set("query", params.query);
        }

        const response = await fetch(
          `https://context7.com/api/v2/libs/search?${searchParams}`,
          {
            headers: {
              Authorization: `Bearer ${CONTEXT7_API_KEY}`,
              Accept: "application/json",
            },
            signal,
          }
        );

        if (!response.ok) {
          const errorText = await response.text();
          return {
            content: [
              {
                type: "text",
                text: `Context7 error (${response.status}): ${errorText}`,
              },
            ],
            isError: true,
          };
        }

        const data = (await response.json()) as {
          results: Array<{
            id: string;
            title: string;
            description?: string;
            source?: string;
            stars?: number;
          }>;
        };

        if (!data.results || data.results.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No libraries found for "${params.libraryName}". Try a different or more specific name.`,
              },
            ],
          };
        }

        const formatted = data.results
          .slice(0, 10)
          .map((r, i) => {
            const desc = r.description ? `: ${r.description}` : "";
            const meta = [
              r.source ? `source: ${r.source}` : "",
              r.stars ? `${r.stars}⭐` : "",
            ]
              .filter(Boolean)
              .join(", ");
            return `### ${i + 1}. ${r.title}${desc}\n**ID:** \`${r.id}\`${
              meta ? `\n${meta}` : ""
            }`;
          })
          .join("\n\n");

        return {
          content: [
            {
              type: "text",
              text: formatted,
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
            { type: "text", text: `Context7 error: ${err.message}` },
          ],
          isError: true,
        };
      }
    },
  });

  pi.registerTool({
    name: "context7_docs",
    label: "Get Docs (Context7)",
    description:
      "Get up-to-date documentation and code examples for a library from Context7. Use after context7_resolve to query specific documentation. Returns relevant code snippets and documentation for your question.",
    promptSnippet:
      "Query up-to-date documentation and code examples for a library",
    promptGuidelines: [
      "Use context7_resolve first to find the library ID, then use context7_docs with that ID.",
      "Be specific in your query for better results. Good: 'How to implement authentication middleware' vs Bad: 'auth'.",
      "Use this for current, versioned documentation that might not be in your training data.",
    ],
    parameters: Type.Object({
      libraryId: Type.String({
        description:
          "The Context7 library ID (from context7_resolve). E.g., /vercel/next.js, /django/django, /npm/react",
      }),
      query: Type.String({
        description:
          "A specific, natural language question about the library. Be detailed for better results.",
      }),
    }),
    async execute(_toolCallId, params, signal, onUpdate, _ctx) {
      onUpdate?.({
        content: [
          {
            type: "text",
            text: `Fetching Context7 docs for ${params.libraryId}: "${params.query}"...`,
          },
        ],
      });

      try {
        const searchParams = new URLSearchParams({
          libraryId: params.libraryId,
          query: params.query,
          type: "json",
        });

        const response = await fetch(
          `https://context7.com/api/v2/context?${searchParams}`,
          {
            headers: {
              Authorization: `Bearer ${CONTEXT7_API_KEY}`,
              Accept: "application/json",
            },
            signal,
          }
        );

        if (!response.ok) {
          const errorText = await response.text();
          return {
            content: [
              {
                type: "text",
                text: `Context7 error (${response.status}): ${errorText}`,
              },
            ],
            isError: true,
          };
        }

        const data = (await response.json()) as {
          codeSnippets?: Array<{
            codeTitle?: string;
            codeDescription?: string;
            codeLanguage?: string;
            pageTitle?: string;
            codeList?: Array<{ language: string; code: string }>;
          }>;
          infoSnippets?: Array<{
            breadcrumb?: string;
            content?: string;
            pageId?: string;
          }>;
        };

        const parts: string[] = [];

        if (data.codeSnippets && data.codeSnippets.length > 0) {
          parts.push(`Found ${data.codeSnippets.length} code snippets\n`);
          for (const snippet of data.codeSnippets) {
            const title = snippet.codeTitle || snippet.pageTitle || "Code";
            const desc = snippet.codeDescription
              ? `\n> ${snippet.codeDescription}`
              : "";
            parts.push(`### ${title}${desc}`);
            if (snippet.codeList) {
              for (const code of snippet.codeList) {
                const lang = code.language || "";
                parts.push(
                  `\n\`\`\`${lang}\n${code.code}\n\`\`\``
                );
              }
            }
          }
        }

        if (data.infoSnippets && data.infoSnippets.length > 0) {
          parts.push(
            `\n---\n### 📖 Documentation (${data.infoSnippets.length} entries)\n`
          );
          for (const info of data.infoSnippets) {
            const src = info.pageId ? `\nSource: ${info.pageId}` : "";
            parts.push(
              `${info.breadcrumb ? `**${info.breadcrumb}**\n` : ""}${
                info.content
              }${src}`
            );
          }
        }

        if (parts.length === 0) {
          parts.push(
            "No documentation found for this query. Try a different query or check the library ID."
          );
        }

        return {
          content: [
            {
              type: "text",
              text: parts.join("\n"),
            },
          ],
          details: data,
        };
      } catch (err: any) {
        if (err.name === "AbortError") {
          return {
            content: [{ type: "text", text: "Documentation fetch cancelled." }],
            isError: true,
          };
        }
        return {
          content: [
            { type: "text", text: `Context7 error: ${err.message}` },
          ],
          isError: true,
        };
      }
    },
  });
};
