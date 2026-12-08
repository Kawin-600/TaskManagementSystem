# Group AI Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Group Q&A and /summary use a read-only tool loop capped at 20 rounds and 45 s.
**Architecture:** server/aiToolLoop.ts (loop and DeepSeek completion) and server/groupTools.ts (tools). Callers pass tools as the second argument to `ai`.
**Tech Stack:** TypeScript, vitest.
**Spec:** docs/superpowers/specs/2026-12-03-group-ai-tools-design.md

## Global Constraints
- maxRounds 20; deadlineMs 45000; a round starts only with ≥ 10000 ms left; each call's timeout is the time left.
- Tool result ≤ 8000 chars; search ≤ 30 results.
- Final no-tools note text: `ข้อมูลเท่าที่มีพอแล้ว ตอบเลย ห้ามเรียก tool`.
- No tool writes anything.

## Review Focus
1. The tools never return a task from a project that is not linked to the group.
2. Total time stays within 45 s, even when every call is slow.
3. A tool error or malformed arguments never ends the answer.
4. Behaviour without tools is unchanged: one call, with no `tools` field in the body.
5. JSON mode still yields parseable /summary output after tool rounds.

### Task 1: the loop (server/aiToolLoop.ts)
**Produces:**
- `type ToolDef = { name: string; description: string; parameters: object; run(args: Record<string, unknown>): unknown }`
- `type LoopMessage = { role: string; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string }`
- `type Complete = (messages: LoopMessage[], tools: ToolDef[] | undefined, timeoutMs: number) => Promise<LoopMessage>`
- `runToolLoop(opts): Promise<string>`
- `deepSeekComplete(apiKey, extra: { temperature: number; max_tokens: number; json?: boolean }): Complete`

- [ ] Tests (server/__tests__/aiToolLoop.test.ts):
  - plain answer with one call and no tools
  - runs a tool and feeds back its result
  - a bad tool, bad JSON or unknown name gives an error result and the loop goes on
  - stops after 20 rounds, then makes a final no-tools call
  - stops on the deadline
  - truncates results to 8000 characters
  - deepSeekComplete omits `tools` when empty and sends it when present
- [ ] RED, implement, GREEN, commit `feat: a capped tool loop for DeepSeek`.

### Task 2: tools (server/groupTools.ts)
**Produces:**
- `type ToolTask = { project: string; ref?: string; module?: string; feature?: string; title: string; owner?: string; status?: unknown; startDate?: unknown; dueDate?: unknown; note?: string }`
- `groupToolTasks(snapshot, projectIds, sheetRows?): ToolTask[]`
- `taskTools(tasks): ToolDef[]` (search_tasks, get_task)
- `proposalCheckTool(input: Parameters<typeof validateProposal>[1]): ToolDef`

- [ ] Tests: search filters and the 30 cap; only linked projects; get_task finds or errors; check_proposal reports an unknown ref as a problem and a same value as unchanged.
- [ ] RED, implement, GREEN, commit `feat: read-only task tools for the group AI`.

### Task 3: /summary uses tools
- `SheetUpdateDeps.ai` becomes `(messages, tools?) => Promise<string>`.
- summarize passes `[...taskTools(rows of proposalSheets), proposalCheckTool(input)]`.
- createSummaryAi runs the loop in JSON mode.
- Add prompt rule 14.
- [ ] Tests:
  - the fake ai receives tools named search_tasks, get_task and check_proposal
  - the prompt contains rule 14
- [ ] Commit `feat: /summary AI can search and check its proposal`.

### Task 4: group Q&A uses tools (LINE and Telegram)
- Sheet tasks in the context carry `ref`.
- LINE passes taskTools to `deps.ai`; groupAi in lineAssistant runs the loop.
- The Telegram answer uses `runToolLoop` + `deepSeekComplete` with the same tools.
- [ ] Tests:
  - LINE: the fake ai receives tools named search_tasks and get_task
  - Telegram: the DeepSeek request body has those tool names
  - the context's sheet task has `ref`
- [ ] Run the full server suite and the strict tsc check, then commit `feat: group Q&A AI can search tasks`.
