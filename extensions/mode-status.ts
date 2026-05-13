/**
 * pi-modes status footer companion
 * Shows current mode (Plan/Ask/Edit/Review) persistently in the footer.
 * Reads mode state from pi-modes' persisted session entries.
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const PERSIST_KEY = "modes-state";

export default function modeStatusExtension(pi: ExtensionAPI): void {
  let currentModeId = "edit";

  function readModeFromSession(ctx: ExtensionContext): string | undefined {
    const entries = ctx.sessionManager.getEntries();
    for (let i = entries.length - 1; i >= 0; i--) {
      if (entries[i].type === "custom" && entries[i].customType === PERSIST_KEY) {
        const data = entries[i].data as { modeId?: string } | undefined;
        return data?.modeId;
      }
    }
    return undefined;
  }

  function updateFooter(ctx: ExtensionContext): void {
    const label = currentModeId.charAt(0).toUpperCase() + currentModeId.slice(1);
    ctx.ui.setStatus("pi-modes", `Mode: ${label}`);
    ctx.ui.setWidget("pi-modes", [` ${label} mode`]);
  }

  pi.on("session_start", async (_event, ctx) => {
    const modeId = readModeFromSession(ctx);
    if (modeId) currentModeId = modeId;
    updateFooter(ctx);
  });

  // Re-check on every turn to catch mode switches
  pi.on("turn_start", async (_event, ctx) => {
    const modeId = readModeFromSession(ctx);
    if (modeId && modeId !== currentModeId) {
      currentModeId = modeId;
      updateFooter(ctx);
    }
  });
}
