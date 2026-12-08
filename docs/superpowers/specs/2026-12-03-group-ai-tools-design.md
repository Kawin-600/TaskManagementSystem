# Read-only tools for the group bot's AI

Date: 2026-12-03. Size: a small project (4 tasks).

## Why
The group bot calls DeepSeek once per question and once per /summary. The AI can only use the data it is sent up front: at most 200 tasks, and no "เพิ่มเติม" notes. In /summary it cannot check its own proposal, so wrong refs or values that are already set end up as "ไม่แน่ใจ" or get dropped. The user asked for tools for the AI, with a limit of 20 rounds.

## Goal
In group Q&A (LINE and Telegram) and in /summary, the AI can call read-only tools in a loop and then answers.

- Non-goals: private chats and the web assistant; any tool that writes. Sheet writes still go through /summary and "ยืนยัน".
- Anti-goal: the bot stalls or stops answering because the loop runs long.

## Approaches
- **Picked (approved by the user): one shared loop (server/aiToolLoop.ts), used by all three group AI calls.**
- Rejected: a separate loop in each caller. That is three copies of the same limits.
- Rejected: replacing the up-front data with tools only. It would be slower for the common case, where 1 round is enough today.

## Design
**Loop.** `runToolLoop({ complete, messages, tools, maxRounds = 20, deadlineMs = 45000, now })`.
- Each round calls the AI with the tool definitions.
- If the reply has tool calls, it runs them, appends the results as `tool` messages, and goes again.
- Limits: at most 20 rounds and 45 s in total. A round starts only when at least 10 s remain, and each call's timeout is the time left.
- When either limit is reached, one last call is made without tools, with a note: "ข้อมูลเท่าที่มีพอแล้ว ตอบเลย ห้ามเรียก tool". Its reply is the answer.
- A tool that throws, an unknown tool name, or arguments that are not valid JSON give `{"error": ...}` as the result. The loop carries on.
- Tool results are cut to 8000 characters.
- With no tools, the loop makes exactly one plain call, the same as today.

**AI functions.** The existing `ai(messages)` dependencies gain an optional second argument, `tools`. The DeepSeek implementations run the loop. Test fakes can ignore the argument.
- /summary keeps JSON mode, temperature 0.2 and 4000 max tokens.
- Group Q&A keeps temperature 0.7 and 2500 max tokens.
- The Telegram group answer moves onto the same helper.

**Tools** (server/groupTools.ts). They only see the projects linked to the group.
- `search_tasks({ query?, owner?, status?, module? })`: case-insensitive matching.
  - `query` matches title, module, feature or note; `owner` matches the owner text.
  - Returns at most 30 tasks plus `total`.
- `get_task({ project, ref })`: one sheet row with every field, including the note.
- `check_proposal({ items })` (/summary only): runs the existing `validateProposal` on `{ items, skipped: [] }`.
  - Returns `{ accepted, unchanged: [{about, reason}], problems: [{about, reason}] }`.
- Sheet tasks in the Q&A context now carry `ref`, so `get_task` can be used.
- The summary prompt gains rule 14: "ก่อนตอบ ให้เรียก check_proposal ตรวจรายการ ถ้ามี problems ให้แก้หรือย้ายไป skipped".

## Calls made by Claude (check these)
- Total time is 45 s, which counts the final answer call.
- At most 30 search results, and tool results are cut at 8000 characters.
- No tool covers database-only tasks by id; `search_tasks` returns their full fields.
