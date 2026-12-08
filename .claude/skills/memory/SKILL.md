---
name: memory
description: Persistent hierarchical memory skill for Claude Code-style memory operations (load, save, recall). Prefer project-local `.claude/memory/` when working in a project; otherwise use global `~/.claude/memory/`.
---
# Memory Skill

You have a persistent hierarchical memory system. Use **project-local memory first**, then **global memory**.

## Memory location (scope)

- **Project-local (preferred in a project):** `<project-root>/.claude/memory/`
  - Write project-specific learnings here first when project context is known/available.
- **Global (main route):** `~/.claude/memory/`
  - Use for user-wide preferences/knowledge and cross-project learnings, or when not in a project context.
- **Read/load/recall:** in a project, read project-local memory first (if present), then consult global memory for relevant context.
- **Write/save:** prefer project-local `.claude/memory/` for project learnings; write to global `~/.claude/memory/` for cross-project/user-level learnings or when no project-local memory applies.

## Structure

Applies to whichever memory root is in use (`<project-root>/.claude/memory/` or `~/.claude/memory/`):

```
.claude/memory/  (project-local)  OR  ~/.claude/memory/  (global)
  core.md              # Summaries + pointers (always loaded)
  me.md                # About the user (always loaded)
  topics/
    <topic>.md         # Detailed entries by topic
  projects/
    <project>.md       # Project-specific knowledge
```

## Agent-Initiated Actions (Automatic)

These are NOT user commands. You (Claude) run these proactively.

### `load` - Session Start

Run in background at session start. Spawns a memory agent to:
1. Determine scope: prefer project-local `<project-root>/.claude/memory/` when in a project; also read global `~/.claude/memory/`.
2. Read `me.md` and `core.md` from relevant root(s) (project-local first, then global as needed).
3. If in a git repo, check for `projects/<project>.md` in project-local memory first, then global.
4. Return a context summary.

**Usage:** At the start of a session, spawn a background agent:
```
Task(subagent_type="general-purpose", run_in_background=true, prompt="""
Memory load task.
- Prefer project-local memory: <project-root>/.claude/memory/ (if present/in project)
- Also consult global memory: ~/.claude/memory/

Read and summarize:
1. me.md (who the user is) from relevant root(s)
2. core.md (key learnings + pointers) from relevant root(s), project-local first
3. Check projects/<current-project>.md in project-local first, then global

Return a brief context summary for the main agent.
""")
```

### `save` - Persist Learning

Run in background when you learn something worth keeping. Spawns a memory agent to:
1. Choose memory root: **project-local `<project-root>/.claude/memory/` first** for project-specific learnings; use **global `~/.claude/memory/`** for user-wide/cross-project learnings or when no project context applies.
2. Categorize the observation (pick or create a topic).
3. Append to `topics/<topic>.md` in the chosen root with format:
   ```markdown
   ## <Short title> [YYYY-MM-DD]
   <The insight in 1-3 sentences>
   ```
4. If this is a significant/recurring insight, update `core.md` in the same root:
   ```markdown
   ## <Topic>
   <One-line summary>
   -> topics/<topic>.md
   ```

**Usage:** Spawn a background agent:
```
Task(subagent_type="general-purpose", run_in_background=true, prompt="""
Memory save task. Observation to save:
"<the observation>"

1. Choose root: prefer project-local <project-root>/.claude/memory/ for project learnings; otherwise use global ~/.claude/memory/
2. Determine the topic (debugging, patterns, tools, <domain>, etc.)
3. Read <chosen-root>/topics/<topic>.md if it exists
4. Append the observation with timestamp
5. If this represents a significant pattern, update <chosen-root>/core.md with a summary + pointer
""")
```

### `recall` - Retrieve Context

Run when you need specific context. Can block if context is immediately needed.
1. Search project-local `<project-root>/.claude/memory/` first (if in a project), then global `~/.claude/memory/`.
2. Grep `core.md` for relevant topics in the searched root(s).
3. Follow pointers to load matching topic files.
4. Return relevant entries, noting whether they came from project-local or global memory.

**Usage:** Spawn an agent (can be blocking):
```
Task(subagent_type="general-purpose", prompt="""
Memory recall task. Query: "<the query>"

1. Prefer project-local <project-root>/.claude/memory/ (if available), then also check global ~/.claude/memory/
2. Read core.md in those roots and identify relevant topic pointers
3. Read matching topic files
4. Return entries relevant to the query (indicate project-local vs global)
""")
```

## User-Initiated Commands

These are commands the user can invoke.

### `/mem show` - Display State

Show current memory structure and contents.
1. Show project-local memory (`<project-root>/.claude/memory/`) if present, and global memory (`~/.claude/memory/`).
2. List files in each root.
3. Show contents of `core.md` and a summary of each topic file (first few lines).

### `/mem forget <topic>` - Remove Entries

Remove a topic or specific entries.
1. Target the correct root (project-local or global) based on where the memory lives; prefer project-local when ambiguous in a project context.
2. Delete `topics/<topic>.md` if removing the whole topic.
3. Remove the corresponding entry from `core.md`.

## When to Save

Save silently in background when:
- User explicitly says "remember..." or similar
- You solve a non-trivial problem
- You discover a user preference
- You learn something project-specific
- A pattern emerges across multiple interactions

## When to Recall

Recall when:
- Starting unfamiliar work (check for relevant past learnings)
- Stuck on a problem (search for similar past issues)
- User asks "do you remember..."
- Context from memory would clearly help

## Principles

- **Project-first, global fallback**: prefer project-local `.claude/memory/`, use global `~/.claude/memory/` as the main route when needed
- **Background ops**: load and save don't block the main agent
- **Hierarchical**: `core.md` summaries -> topic details
- **Categorized**: no dumping ground, everything has a topic
- **Atomic entries**: one `##` block = one memory
- **User editable**: plain markdown, user can edit anytime
