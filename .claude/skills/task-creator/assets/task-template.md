# Task: [Specific Deliverable Title]

- **Task ID:** `TASK-NN`
- **Status:** Todo | In Progress | Blocked | Done
- **Labels:** [type: feature|fix|refactor|test, size: S|M|L, priority: high|med|low]
- **Parent Plan:** `[e.g., 01-backend-multi-user-auth.md | Standalone (No plan file)]`
- **Depends On:** `[e.g., None | TASK-01]`
- **Est. Sessions:** [e.g., 1]

## 1. Context & Goal
[2–3 sentences explaining what needs to be built or fixed, why it matters, and how it fits into the codebase.]

## 2. Required MCPs & Skills (Filtered)
- **[MCP / Skill Name]:** [Exact action it will perform during planning/building/testing of this task]
*(If none needed, write: `None — standard CLI and file editing tools only.`)*

## 3. Target Files
- `path/to/file_1` — [Create / Modify: brief description]
- `path/to/file_2` — [Create / Modify: brief description]
- `path/to/test_file` — [Create / Modify: test coverage]

## 4. Step-by-Step Execution Checklist
- [ ] **Step 1 (Discovery / Prep):** [e.g., Use `<docs-mcp>` or inspect `path/to/schema` to confirm types/contracts]
- [ ] **Step 2 (Setup / Schema):** [Concrete action with exact file path and fields/types]
- [ ] **Step 3 (Core Logic):** [Concrete action with exact function/module names]
- [ ] **Step 4 (API / UI Wiring):** [Connect endpoint, middleware, or frontend component]
- [ ] **Step 5 (Edge Cases & Security):** [Validate inputs, permissions, error handling]
- [ ] **Step 6 (Tests & Tool Verification):** [Run unit/integration tests or use `<verification-mcp>` to validate]

## 5. Acceptance Criteria
- [ ] Code compiles and passes linter/type-checker (`[exact lint/typecheck command]`)
- [ ] Automated test suite passes (`[exact test command]`)
- [ ] [Specific functional requirement verified, e.g., Request without valid JWT returns `401 Unauthorized`]
- [ ] [Specific isolation/safety check verified, e.g., User A cannot query User B's records]

## 6. Rollback
- [One or two lines: how to reverse this task if it breaks something — e.g., revert commit scope, remove added column/middleware, disable flag]
