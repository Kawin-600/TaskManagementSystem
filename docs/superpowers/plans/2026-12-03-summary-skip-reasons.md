# /summary Skip Reasons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The /summary reply lists every chat request the bot did not propose, with a short reason.

**Architecture:** `validateProposal` (server/sheetProposals.ts) collects what it drops into an `unchanged` list and
reads an optional `skipped` array from the model into an `unsure` list. `formatNothing` and `formatProposal` render
both lists. `summarize` in server/groupSheetUpdates.ts passes them through. Nothing about confirming changes.

**Tech Stack:** TypeScript, Node, vitest (`npx vitest run <file>`).

**Spec:** `docs/superpowers/specs/2026-12-03-summary-skip-reasons-design.md`

## Global Constraints

- Section headings, exactly: `ไม่ต้องแก้:` and `บอทไม่แน่ใจ (ไม่ได้เสนอ):`. A section with no entries is not shown.
- Nothing-proposed reply still starts with `ไม่พบรายการที่ต้องแก้ในชีตจากแชทที่ผ่านมา`.
- Model `skipped`: at most 10 entries kept; `about` and `reason` clamped to 200 chars; entries without `about` dropped.
- Status values in reasons are the raw words (`completed`), not Thai names.
- The lists are information only: not numbered, not confirmable, not stored in the proposal's items.
- A correction that leaves nothing still replies `TEXT_AMEND_EMPTY` (unchanged).
- **Plan adjustment to the spec (privacy):** for an item whose project is not one of the group's sheets, do not echo the
  project name, title or ref the model wrote. The existing test "…not.toContain('Gamma')" guards against another
  group's project names leaking. Use `about` = `โปรเจคที่ไม่ได้ผูกกับกลุ่มนี้` and reason `ไม่พบโปรเจคนี้ในชีตของกลุ่มนี้`.

## Review Focus

1. Model returns `skipped` that is not an array, or entries that are not objects → ignored, no throw, proposal still works.
2. An update where some given fields change and others already match → normal proposal only; no `unchanged` entry.
3. An update with no real change but a problem (bad owner) → stays a flagged item, not an `unchanged` entry.
4. A foreign project's name in model output never reaches the reply (see Global Constraints).
5. A reply that has both a proposal and `unchanged` entries still confirms by the same numbers.

---

### Task 1: validateProposal collects unchanged and unsure entries

**Files:**
- Modify: `server/sheetProposals.ts` (`SYSTEM_PROMPT` rule 10 and a new rule 13; `validateProposal`)
- Test: `server/__tests__/sheetProposals.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type NotProposed = { about: string; reason: string; evidence: { speaker: string; quote: string } };
  export function validateProposal(raw: string, input: { sheets: ProposalSheet[]; aliases: string[]; today: string }):
    { items: ProposalItem[]; hidden: number; unchanged: NotProposed[]; unsure: NotProposed[] };
  ```

`about` for a known row: `${row.project} / ${row.module}: ${row.title}`; for an add: `${project} / ${module}: ${title}`
(module as given if empty); for an unknown ref: `${projectName}: ${ref}`.

Reasons (exact text):
- update with no real change and no problems: for each given field equal to the row, `${FIELD_LABEL[f]}เป็น "${value}" อยู่แล้ว`, joined with `, `. `FIELD_LABEL.status` is `สถานะ`, so the example is `สถานะเป็น "completed" อยู่แล้ว`. Compare as the code already does (owner canonicalised first).
- add already in the sheet: `มีงานนี้ในชีตแล้ว` (reuse `SKIP_TEXT.already_exists`).
- update/delete with a ref not in the project: `ไม่พบแถว ${ref} ในโปรเจค ${projectName}`.
- project not among the group's sheets: about `โปรเจคที่ไม่ได้ผูกกับกลุ่มนี้`, reason `ไม่พบโปรเจคนี้ในชีตของกลุ่มนี้`.
- add with empty title, unknown kind, non-object entry: still silent.

Prompt: rule 10's JSON example gains `,"skipped":[{"about":"...","reason":"...","evidence":{"speaker":"...","quote":"..."}}]`
and the empty reply becomes `{"items":[],"skipped":[]}`. New rule 13 (Thai): `13. ถ้ามีข้อความในแชทที่ขอให้แก้ชีตแต่คุณไม่ได้เสนอ (เช่น ไม่แน่ใจว่าหมายถึงแถวไหน หรือค่าไม่ชัด) ให้ใส่ใน skipped พร้อมเหตุผลสั้นๆ ภาษาไทย ห้ามใส่ข้อความที่ไม่ได้ขอให้แก้อะไร`.

- [ ] **Step 1: Write the failing tests** in `describe('validateProposal')`, reusing `run`, `ev`, `baseRows` (R5 = Alpha/Web/Build form, status `in_progress`, owner `Som`):

```ts
it('explains an update with no real change', () => {
  const r = run([{ kind: 'update', project: 'Alpha', ref: 'R5', status: 'in_progress', owner: 'som', evidence: ev }]);
  expect(r.items).toEqual([]);
  expect(r.unchanged).toEqual([{ about: 'Alpha / Web: Build form', reason: 'ผู้รับผิดชอบเป็น "Som" อยู่แล้ว, สถานะเป็น "in_progress" อยู่แล้ว', evidence: ev }]);
});
it('explains an add that is already in the sheet, an unknown ref and a foreign project', () => {
  const r = run([
    { kind: 'add', project: 'alpha', module: 'WEB', title: ' build FORM ', owner: 'Som', evidence: ev },
    { kind: 'delete', project: 'Alpha', ref: 'R99', evidence: ev },
    { kind: 'update', project: 'Gamma', ref: 'R4', status: 'completed', evidence: ev },
  ]);
  expect(r.unchanged.map((u) => u.reason)).toEqual(['มีงานนี้ในชีตแล้ว', 'ไม่พบแถว R99 ในโปรเจค Alpha', 'ไม่พบโปรเจคนี้ในชีตของกลุ่มนี้']);
  expect(r.unchanged[1].about).toBe('Alpha: R99');
  expect(JSON.stringify(r.unchanged)).not.toContain('Gamma');
});
it('keeps a no-change update with a problem as a flagged item', () => {
  const r = run([{ kind: 'update', project: 'Alpha', ref: 'R5', owner: 'Zed', evidence: ev }]);
  expect(r.items[0].flag).toBeTruthy();
  expect(r.unchanged).toEqual([]);
});
it('reads the model skipped list, capped and clamped', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ about: `a${i}`, reason: 'ไม่แน่ใจ', evidence: ev }));
  const r = validateProposal(JSON.stringify({ items: [], skipped: [{ reason: 'no about' }, 'x', { about: 'y'.repeat(300), reason: 'r' }, ...many] }), ctx);
  expect(r.unsure).toHaveLength(10);
  expect(r.unsure[0].about).toHaveLength(200);
  expect(r.unsure[1]).toEqual({ about: 'a0', reason: 'ไม่แน่ใจ', evidence: ev });
  expect(validateProposal('{"items":[],"skipped":"oops"}', ctx).unsure).toEqual([]);
});
```

Also add to `'keeps data out of the system prompt'` the expected strings `'skipped'` and `'ห้ามใส่ข้อความที่ไม่ได้ขอให้แก้อะไร'`.
Update existing tests `'drops an update with no real change'` and `'drops unknown ref and foreign project'` only if they now fail on shape (they check `.items`, so they should still pass).

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run server/__tests__/sheetProposals.test.ts`
Expected: the four new tests and the prompt test FAIL (`unchanged`/`unsure` undefined, prompt text missing).

- [ ] **Step 3: Implement** the type, prompt rules and the two lists in `validateProposal`. Evidence for `unsure` entries is clamped like items (`speaker` 80, `quote` 200).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run server/__tests__/sheetProposals.test.ts`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add server/sheetProposals.ts server/__tests__/sheetProposals.test.ts
git commit -m "feat: /summary keeps why a chat request was not proposed"
```

### Task 2: show the lists in the /summary reply

**Files:**
- Modify: `server/sheetProposals.ts` (`formatNothing`, `formatProposal`)
- Modify: `server/groupSheetUpdates.ts` (`summarize`, around the `validated` lines ~188-210)
- Test: `server/__tests__/sheetProposals.test.ts` (`describe('formatting')`), `server/__tests__/groupSheetUpdates.test.ts`

**Interfaces:**
- Consumes: `NotProposed`, `validateProposal(...).unchanged / .unsure` from Task 1.
- Produces: `formatNothing(p: { coveredUntil; remaining; noSheet; unchanged?: NotProposed[]; unsure?: NotProposed[] })`
  and `formatProposal(p: { …existing; unchanged?: NotProposed[]; unsure?: NotProposed[] })`. Both optional, so existing callers compile.

Rendering (both functions, just before `...tail(p)`, separated by a blank line):

```
ไม่ต้องแก้:
- {about}
  {reason}
   จาก {speaker or ?}: "{quote}"      ← only when quote is non-empty
บอทไม่แน่ใจ (ไม่ได้เสนอ):
- …same shape…
```

- [ ] **Step 1: Write the failing tests**

In `sheetProposals.test.ts` `describe('formatting')`:

```ts
const nu = { about: 'Alpha / Web: Build form', reason: 'สถานะเป็น "completed" อยู่แล้ว', evidence: { speaker: 'Ann', quote: 'เสร็จแล้ว' } };
const ns = { about: 'Install เสร็จ', reason: 'ไม่แน่ใจว่าหมายถึงแถวไหน', evidence: { speaker: '', quote: '' } };
it('formatNothing explains what was not proposed', () => {
  const t = formatNothing({ coveredUntil: 1, remaining: 0, noSheet: [], unchanged: [nu], unsure: [ns] });
  expect(t.startsWith('ไม่พบรายการที่ต้องแก้ในชีตจากแชทที่ผ่านมา')).toBe(true);
  expect(t).toContain('ไม่ต้องแก้:\n- Alpha / Web: Build form\n  สถานะเป็น "completed" อยู่แล้ว\n   จาก Ann: "เสร็จแล้ว"');
  expect(t).toContain('บอทไม่แน่ใจ (ไม่ได้เสนอ):\n- Install เสร็จ\n  ไม่แน่ใจว่าหมายถึงแถวไหน');
  expect(t).not.toContain('จาก ?');
  expect(formatNothing({ coveredUntil: 1, remaining: 0, noSheet: [] })).not.toContain('ไม่ต้องแก้:');
});
it('formatProposal adds the sections without numbering them', () => {
  const t = formatProposal({ items: [upd], hidden: 0, coveredUntil: 1, remaining: 0, dropped: false, noSheet: [], unchanged: [nu] });
  expect(t).toContain('1. [แก้]');
  expect(t).toContain('ไม่ต้องแก้:\n- Alpha / Web: Build form');
  expect(t).not.toContain('2.');
  expect(t).not.toContain('บอทไม่แน่ใจ');
});
```

In `groupSheetUpdates.test.ts`, next to `'nothing to change moves the checkpoint'`:

```ts
it('nothing to change says why', async () => {
  const t = await setup({ aiReply: JSON.stringify({ items: [{ kind: 'update', project: 'Alpha', ref: 'R2', status: '<R2 current status>', evidence: ev('login เสร็จแล้ว') }], skipped: [{ about: 'Install', reason: 'ไม่แน่ใจ', evidence: ev('Install ให้ Ann ทำ') }] }) });
  const reply = await t.summarize();
  expect(reply).toContain('ไม่ต้องแก้:');
  expect(reply).toContain('อยู่แล้ว');
  expect(reply).toContain('บอทไม่แน่ใจ (ไม่ได้เสนอ):');
  expect(seqs(t.log)).toEqual([]);
});
```

Fill `<R2 current status>` with Alpha R2's status from the test file's `grids()` fixture. The existing test at line ~154 (Gamma) must still pass with `formatProposal({ items, hidden, … })`: extend its expected call with the `unchanged` entry for Gamma (about `โปรเจคที่ไม่ได้ผูกกับกลุ่มนี้`), keep `not.toContain('Gamma')`.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run server/__tests__/sheetProposals.test.ts server/__tests__/groupSheetUpdates.test.ts`
Expected: the new tests FAIL (no sections in output).

- [ ] **Step 3: Implement** the sections in both format functions, and in `summarize` type `validated` as the Task 1 return and pass `unchanged: validated.unchanged, unsure: validated.unsure` to both `formatNothing` and `formatProposal`. Leave the `ctx.correction` → `TEXT_AMEND_EMPTY` branch as it is.

- [ ] **Step 4: Run the whole suite**

Run: `npm test` then `npx tsc -p tsconfig.app.json --noEmit` (if the server files are outside that config, use `npx tsc --noEmit -p tsconfig.json`).
Expected: all tests PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add server/sheetProposals.ts server/groupSheetUpdates.ts server/__tests__/sheetProposals.test.ts server/__tests__/groupSheetUpdates.test.ts
git commit -m "feat: /summary reply says why a chat request was not proposed"
```
