---
name: hindsight
description: Long-term agent memory via Hindsight (vectorize.io). Use when the user wants persistent memory across sessions, to retain preferences/learnings, recall past context, or reflect with structured memory. Prefer this for sophisticated memory (facts, entities, observations, mental models) beyond the simple local memory skill.
---

# Hindsight – Agent Memory That Learns

Hindsight (https://hindsight.vectorize.io/) provides state-of-the-art long-term memory for AI agents: retain → recall → reflect, with entity graphs, multi-strategy retrieval, observation consolidation, and pages.

## Quick install (recommended)

```bash
# Interactive installer (Claude Code, OpenCode, Codex, …)
curl -fsSL https://hindsight.vectorize.io/get-skill | bash

# Or specifically for Claude
curl -fsSL https://hindsight.vectorize.io/get-skill | bash -s -- --app claude

# Cloud mode (team shared banks)
curl -fsSL https://hindsight.vectorize.io/get-skill | bash -s -- --app claude --mode cloud
```

Alternative:
```bash
npx skills add vectorize-io/hindsight --skill hindsight-local     # local
npx skills add vectorize-io/hindsight --skill hindsight-cloud     # cloud
npx skills add vectorize-io/hindsight --skill hindsight-self-hosted
```

## MCP (Claude Code)

```bash
# Single-bank (recommended) – replace YOUR_BANK
claude mcp add --transport http hindsight \
  https://api.hindsight.vectorize.io/mcp/YOUR_BANK/

# Then in Claude Code: /mcp  (OAuth browser login)
```

Or with API key:
```bash
claude mcp add --transport http hindsight \
  https://api.hindsight.vectorize.io/mcp/YOUR_BANK/ \
  --header "Authorization: Bearer YOUR_API_KEY"
```

## Core operations the skill/MCP expose

- **retain** – store facts, preferences, procedure outcomes
- **recall** – multi-strategy search (semantic + keyword + graph + temporal)
- **reflect** – agentic answer using mission, directives, disposition + memories

Also: mental models, directives, documents, tags, bank management.

## When to use vs local memory skill

- Use **this skill + MCP** for rich, long-term, multi-session / team memory with entity linking and consolidation.
- The project-local `memory` skill under `.claude/skills/memory` remains useful for simple hierarchical markdown notes that stay in the repo.

## Links

- Site: https://hindsight.vectorize.io/
- Docs / MCP: https://docs.hindsight.vectorize.io/mcp/ (or /cloud/mcp/)
- Skills: https://hindsight.vectorize.io/sdks/integrations/skills
- GitHub: https://github.com/vectorize-io/hindsight  ·  https://github.com/vectorize-io/hindsight-skills
- Paper: https://arxiv.org/abs/2512.12818
