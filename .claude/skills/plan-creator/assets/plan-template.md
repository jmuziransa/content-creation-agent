# Plan: [Phase / Feature Title]

- **Plan ID:** `NN`
- **Status:** Draft | Approved | In Progress | Completed
- **Labels:** [type: feature|migration|infra, size: S|M|L, priority: high|med|low]
- **Scope:** [e.g., Python FastAPI Backend / Turborepo Frontend / Full-Stack]
- **Dependencies:** [List prerequisite plans, services, or environment variables]
- **Estimated Sessions:** [e.g., 3 focused sessions]

## 1. Objective & Problem Statement
[2–3 sentences explaining what this phase builds, what problem it solves, and the measurable outcome.]

## 2. Selected MCPs & Skills (Filtered for This Plan)

| Tool / Skill | Type | Phase Used | Purpose in This Plan |
| :--- | :--- | :--- | :--- |
| `[e.g., postgres-mcp]` | MCP Server | Planning & Building | Inspect live table constraints and verify migrations |
| `[e.g., playwright-mcp]` | MCP Server | Verification | Run automated browser login and dashboard flow checks |
| `[e.g., trading-rules]` | Skill | Building | Enforce decimal math and `user_id` isolation rules |

*(If none apply, replace the table with: `None required — standard CLI and codebase tools only.`)*

## 3. Architecture & Data Flow
[Explain how components interact, including request/response flows, WebSocket channels, background workers, or external APIs.]

## 4. Data Model & API Contracts
- **Database Changes:** [New tables, columns, indexes, and foreign-key constraints]
- **Endpoints / Events:** [Method + route or WebSocket topic, request payload, response shape]

## 5. Target File & Directory Map
- `path/to/new_or_modified_file` — [Exact responsibility of this file]
- `path/to/another_file` — [Exact responsibility of this file]

## 6. Implementation Milestones

| # | Milestone | Core Deliverable & Exit State | Est. Sessions |
| :--- | :--- | :--- | :--- |
| 1 | [Milestone 1 Name] | [Core deliverable and exit state] | [e.g., 1] |
| 2 | [Milestone 2 Name] | [Core deliverable and exit state] | [e.g., 1] |
| 3 | [Milestone 3 Name] | [Core deliverable and exit state] | [e.g., 1] |

## 7. Security, Risk & Edge Cases
- **Authentication & Isolation:** [e.g., JWT validation, row-level `user_id` scoping, RBAC checks]
- **Secrets & Encryption:** [e.g., Encrypting third-party broker credentials at rest]
- **Failure Modes:** [e.g., Network timeouts, duplicate webhook/order prevention, decimal rounding]

## 8. Verification Strategy
- **Automated Tests:** `[exact test command, e.g., pytest tests/auth or pnpm test]`
- **Manual / MCP End-to-End Check:**
  1. [Step 1]
  2. [Step 2]
  3. [Expected result]

## 9. Rollback / Reversal Plan
- **How to undo:** [Concrete reversal steps — e.g., down-migration commands, feature-flag off, git revert scope]
- **Data safety:** [What happens to existing data if this phase is reversed — e.g., columns are nullable first, backups taken before destructive migration]
- **Blast radius:** [Which systems/users are affected during and after rollback]
