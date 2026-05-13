// RTK token-saver extension for pi
// Transparently rewrites bash commands through rtk for 60-90% token savings
// Requires: rtk >= 0.23.0 in PATH (`brew install rtk`)
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { spawnSync } from "node:child_process";

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, _ctx) => {
    if (event.toolName !== "bash") return;

    const input = event.input as { command?: string };
    const cmd = input?.command;
    if (!cmd || typeof cmd !== "string" || cmd.startsWith("rtk ")) return;

    const result = spawnSync("rtk", ["rewrite", cmd], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2000,
    });

    const rewritten = (result.stdout ?? "").trim();
    if (rewritten && rewritten !== cmd) {
      input.command = rewritten;
    }
  });
}
