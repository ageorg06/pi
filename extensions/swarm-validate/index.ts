import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { spawn } from "node:child_process";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

// ── Configuration ──────────────────────────────────────────────

const PI_BIN = process.env.PI_BIN_PATH || "/opt/homebrew/bin/pi";
const AGENTS_DIR = path.join(os.homedir(), ".pi/agent/agents");
const SWARM_TIMEOUT = parseInt(process.env.SWARM_TIMEOUT_MS || "90000", 10);
const SWARM_MAX_RETRIES = parseInt(process.env.SWARM_MAX_RETRIES || "0", 10);

// ── Types ──────────────────────────────────────────────────────

interface PersonaResult {
  name: string;
  score: number;
  verdict: string;
  output: string;
  error?: string;
}

// ── Spawn a single persona ─────────────────────────────────────

function spawnPersona(
  personaFile: string,
  idea: string,
  signal?: AbortSignal,
  attempt: number = 1
): Promise<PersonaResult> {
  return new Promise((resolve) => {
    const personaPath = path.join(AGENTS_DIR, personaFile);
    const personaName = path.basename(personaFile, ".md");

    const child = spawn(PI_BIN, [
      "-p",
      "--no-session",
      "--no-extensions",
      "--append-system-prompt",
      personaPath,
      idea,
    ], {
      timeout: SWARM_TIMEOUT,
      signal,
      env: { ...process.env },
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data: Buffer) => {
      stdout += data.toString();
    });
    child.stderr.on("data", (data: Buffer) => {
      stderr += data.toString();
    });

    child.on("close", (code: number | null) => {
      const fullOutput = stdout.trim() || stderr.trim();

      // Parse score: "Score: X/10" (case-insensitive)
      const scoreMatch = fullOutput.match(/score:\s*(\d+(?:\.\d+)?)\s*\/\s*10/i);
      const score = scoreMatch ? Math.min(10, Math.max(0, parseFloat(scoreMatch[1]))) : 0;

      // Parse verdict: "Verdict: ..." until next markdown heading or end of string
      const verdictMatch = fullOutput.match(/verdict:\s*(.+?)(?:\n\s*##|\n\s*$|$)/is);
      const verdict = verdictMatch ? verdictMatch[1].trim().replace(/\n/g, " ").slice(0, 300) : "Unknown";

      if (code !== 0 && !fullOutput) {
        // Retry on failure
        if (attempt <= SWARM_MAX_RETRIES) {
          resolve(spawnPersona(personaFile, idea, signal, attempt + 1));
          return;
        }
        resolve({
          name: personaName,
          score: 0,
          verdict: "Error",
          output: "",
          error: `Exit code ${code}${stderr ? ": " + stderr.slice(0, 500) : ""}`,
        });
        return;
      }

      resolve({
        name: personaName,
        score,
        verdict,
        output: fullOutput.slice(0, 4000),
      });
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (attempt <= SWARM_MAX_RETRIES) {
        resolve(spawnPersona(personaFile, idea, signal, attempt + 1));
        return;
      }
      resolve({
        name: personaName,
        score: 0,
        verdict: "Error",
        output: "",
        error: err.message,
      });
    });
  });
}

// ── Normalize verdict ──────────────────────────────────────────

function normalizeVerdict(verdict: string): "BUILD" | "PIVOT" | "KILL" {
  const v = verdict.toUpperCase();
  if (/\bBUILD\b/.test(v) || /\bGO\b/.test(v) || /\bSTRONG\b/.test(v) || /\bYES\b/.test(v)) return "BUILD";
  if (/\bKILL\b/.test(v) || /\bDON'?T\b/.test(v) || /\bNO\b/.test(v) || /\bAVOID\b/.test(v) || /\bDEAD\b/.test(v)) return "KILL";
  return "PIVOT";
}

// ── Synthesize report ──────────────────────────────────────────

function synthesizeReport(idea: string, results: PersonaResult[]): string {
  const valid = results.filter((r) => !r.error);
  const failed = results.filter((r) => r.error);

  const scores = valid.map((r) => r.score);
  const avgScore = scores.length > 0
    ? scores.reduce((a, b) => a + b, 0) / scores.length
    : 0;
  const avgNormalized = Math.round((avgScore / 10) * 100);

  const verdicts = valid.map((r) => normalizeVerdict(r.verdict));
  const counts: Record<string, number> = { BUILD: 0, PIVOT: 0, KILL: 0 };
  for (const v of verdicts) counts[v]++;

  // Weighted decision: 3+ KILL → KILL, 3+ BUILD → BUILD, else PIVOT
  let overallVerdict: string;
  if (counts.KILL >= 3) overallVerdict = "🔴 KILL";
  else if (counts.BUILD >= 3) overallVerdict = "🟢 BUILD";
  else if (counts.BUILD > counts.KILL && counts.BUILD >= 2) overallVerdict = "🟡 PIVOT (leans BUILD)";
  else if (counts.KILL > counts.BUILD && counts.KILL >= 2) overallVerdict = "🟡 PIVOT (leans KILL)";
  else overallVerdict = "🟡 PIVOT";

  let report = "";

  // ── Executive Summary ──
  report += `# 🐝 Swarm Validation Report\n\n`;
  report += `> **Idea:** ${idea}\n\n`;
  report += `## Overall Verdict: ${overallVerdict}\n\n`;
  report += `**Average Score:** ${avgNormalized}/100  \n`;
  report += `**Personas:** ${valid.length} responded, ${failed.length} failed  \n\n`;

  // ── Verdict distribution bar ──
  const maxCount = Math.max(counts.BUILD, counts.PIVOT, counts.KILL, 1);
  const bar = (label: string, count: number, emoji: string) => {
    const width = Math.round((count / maxCount) * 30);
    return `${emoji} ${label}: ${"█".repeat(width)}${"░".repeat(30 - width)} ${count}`;
  };
  report += `${bar("BUILD ", counts.BUILD, "🟢")}\n`;
  report += `${bar("PIVOT ", counts.PIVOT, "🟡")}\n`;
  report += `${bar("KILL  ", counts.KILL, "🔴")}\n\n`;

  // ── Score table ──
  report += `## Persona Scores\n\n`;
  report += `| | Persona | Score | Verdict |\n`;
  report += `|---|---------|-------|--------|\n`;
  for (const r of results) {
    const status = r.error ? "❌" : "✅";
    const v = r.error ? "Error" : normalizeVerdict(r.verdict);
    const emoji = v === "BUILD" ? "🟢" : v === "KILL" ? "🔴" : "🟡";
    report += `| ${status} | **${r.name}** | ${r.score}/10 | ${emoji} ${r.verdict.slice(0, 80)} |\n`;
  }

  // ── Key themes ──
  const allText = valid.map((r) => r.output).join("\n\n");
  const concernCount = (allText.match(/concern|risk|issue|problem|worry|danger|threat/gi) || []).length;
  const strengthCount = (allText.match(/strength|advantage|unique|compelling|novel|innovative/gi) || []).length;
  report += `\n## Signal Analysis\n\n`;
  report += `- **Concerns/Risks flagged:** ${concernCount} mentions across all personas\n`;
  report += `- **Strengths/Advantages identified:** ${strengthCount} mentions across all personas\n`;
  report += `- **Overall sentiment:** ${avgNormalized >= 70 ? "Positive — strong signal" : avgNormalized >= 50 ? "Mixed — needs refinement" : "Negative — significant concerns"}\n`;

  // ── Failed personas ──
  if (failed.length > 0) {
    report += `\n## ⚠️ Failed Personas\n\n`;
    for (const f of failed) {
      report += `- **${f.name}:** ${f.error}\n`;
    }
  }

  // ── Detailed outputs ──
  report += `\n---\n\n## Detailed Persona Responses\n\n`;
  for (const r of results) {
    report += `<details>\n<summary><b>${r.name}</b> — ${r.score}/10 — ${r.verdict.slice(0, 60)}</summary>\n\n`;
    if (r.error) {
      report += `**Error:** ${r.error}\n\n`;
    } else {
      report += r.output + "\n\n";
    }
    report += `</details>\n\n`;
  }

  return report;
}

// ── Extension entry point ──────────────────────────────────────

export default function (pi: ExtensionAPI) {
  // ── Tool: swarm_validate_idea ──
  pi.registerTool({
    name: "swarm_validate_idea",
    label: "Swarm Validate Idea",
    description:
      "Stress-test a business idea using 6 AI personas running in parallel: skeptical customer, early adopter, enterprise buyer, budget-conscious user, industry expert, and market analyst. Returns a BUILD/PIVOT/KILL verdict with detailed multi-angle analysis. Use this when the user wants to validate a startup idea, product concept, or business hypothesis.",
    promptSnippet: "Validate business idea with a 6-persona AI swarm",
    promptGuidelines: [
      "Use swarm_validate_idea when the user asks to validate a business idea, startup concept, product idea, or market opportunity.",
      "Use swarm_validate_idea when the user says things like 'validate this idea', 'is this a good business?', 'should I build this?', 'will people pay for this?'",
    ],
    parameters: Type.Object({
      idea: Type.String({
        description:
          "The business idea to validate. Be specific: describe the product/service, target customer, value proposition, and business model. Longer and more specific ideas produce better analysis.",
      }),
    }),
    async execute(toolCallId, params, signal, onUpdate) {
      const idea = params.idea;

      const personas = [
        "skeptic.md",
        "early-adopter.md",
        "enterprise-buyer.md",
        "budget-user.md",
        "industry-expert.md",
        "market-analyst.md",
      ];

      // Validate persona files exist
      const missing = personas.filter(
        (f) => !fs.existsSync(path.join(AGENTS_DIR, f))
      );
      if (missing.length > 0) {
        return {
          content: [
            {
              type: "text",
              text: `❌ **Missing persona files:** ${missing.join(", ")}\n\nCreate them in \`${AGENTS_DIR}/\` — each persona needs a \`.md\` file with role instructions and a required "Score: X/10" and "Verdict: ..." output format.`,
            },
          ],
          details: { error: "missing_personas", missing },
        };
      }

      onUpdate?.({
        content: [
          {
            type: "text",
            text: "🐝 **Spawning 6 AI personas** to stress-test your idea in parallel...\n\n| # | Persona | Role |\n|---|---------|------|\n| 1 | Skeptic | Skeptical customer |\n| 2 | Early Adopter | Tech enthusiast |\n| 3 | Enterprise Buyer | CTO / VP |\n| 4 | Budget User | Price-conscious |\n| 5 | Industry Expert | Domain veteran |\n| 6 | Market Analyst | Market strategist |\n\n⏳ Running analysis (this takes 30-90 seconds)...\n",
          },
        ],
      });

      // Run all 6 personas in parallel
      const results = await Promise.all(
        personas.map((pf) => spawnPersona(pf, idea, signal))
      );

      const report = synthesizeReport(idea, results);

      onUpdate?.({
        content: [{ type: "text", text: "✅ Analysis complete! Compiling report...\n" }],
      });

      return {
        content: [{ type: "text", text: report }],
        details: { results, idea },
      };
    },
  });

  // ── Command: /swarm-validate ──
  pi.registerCommand("swarm-validate", {
    description: "Validate a business idea using 6 AI personas",
    handler: async (args, ctx) => {
      if (!args || args.trim().length === 0) {
        ctx.ui.notify(
          'Usage: /swarm-validate "your idea here" — describe your product/service, target market, and value proposition',
          "error"
        );
        return;
      }
      ctx.ui.notify("🐝 Launching persona swarm...", "info");
      // Trigger the LLM to call the validation tool
      pi.sendUserMessage(
        `Validate this business idea using the swarm_validate_idea tool:\n\n${args}`
      );
    },
  });
}
