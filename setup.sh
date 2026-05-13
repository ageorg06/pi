#!/usr/bin/env bash
set -euo pipefail

# ─── Arcano Pi Setup ─────────────────────────────────────────────────────
# Bootstraps a fresh machine with the full pi coding agent setup.
# Clone this repo to ~/.pi/agent/ and run this script.
# ──────────────────────────────────────────────────────────────────────────

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

say() { printf "${GREEN}→${NC} %s\n" "$*"; }
warn() { printf "${YELLOW}⚠${NC} %s\n" "$*"; }
die() { printf "${RED}✗${NC} %s\n" "$*"; exit 1; }

PI_DIR="${PI_DIR:-$HOME/.pi/agent}"

echo ""
echo "  ⚡ Arcano Pi Setup"
echo "  ─────────────────"

# ── 1. Check pi is installed ─────────────────────────────────────────────
say "Checking pi installation..."
if ! command -v pi &>/dev/null; then
  die "pi not found. Install it first: npm install -g @earendil-works/pi-coding-agent"
fi
echo "  pi $(pi --version 2>/dev/null || echo '?')"

# ── 2. Ensure we're running from the right place ──────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ "$SCRIPT_DIR" != "$PI_DIR" ]]; then
  warn "This script is at $SCRIPT_DIR"
  warn "Expected location: $PI_DIR"
  warn "pi auto-discovers config from ~/.pi/agent/"
  echo ""
  read -rp "Symlink $PI_DIR → $SCRIPT_DIR? [y/N] " answer
  if [[ "$answer" =~ ^[Yy]$ ]]; then
    mkdir -p "$(dirname "$PI_DIR")"
    ln -sfn "$SCRIPT_DIR" "$PI_DIR"
    say "Symlinked $PI_DIR → $SCRIPT_DIR"
  else
    die "Clone this repo to ~/.pi/agent instead: git clone <url> ~/.pi/agent"
  fi
fi

# ── 3. Seed mcp.json if missing ───────────────────────────────────────────
if [[ ! -f "$PI_DIR/mcp.json" ]]; then
  say "Creating mcp.json from template..."
  cp "$PI_DIR/mcp.template.json" "$PI_DIR/mcp.json"
  warn "Edit mcp.json to add your API keys (or set env vars)"
fi

# ── 4. Install pi packages ───────────────────────────────────────────────
say "Installing pi packages..."
pi update --extensions 2>/dev/null || {
  warn "pi update failed, trying individual installs..."
  pi install npm:pi-mcp-adapter 2>/dev/null || true
  pi install npm:pi-agent-extensions 2>/dev/null || true
  pi install npm:pi-modes 2>/dev/null || true
  pi install npm:pi-memory 2>/dev/null || true
}

# ── 5. Check auth ─────────────────────────────────────────────────────────
if [[ ! -f "$PI_DIR/auth.json" ]]; then
  warn "No auth.json found. Create one with your API keys."
  echo "  Template: $PI_DIR/auth.template.json"
fi

# ── 6. Optional: qmd for semantic memory search ───────────────────────────
if command -v qmd &>/dev/null; then
  say "qmd found — memory search enabled"
else
  warn "qmd not found — install for semantic memory search:"
  echo "  bun install -g https://github.com/tobi/qmd"
fi

# ── Done ──────────────────────────────────────────────────────────────────
echo ""
echo "  ✅ Arcano Pi setup complete!"
echo "  Launch: pi"
echo ""
