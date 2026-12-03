# /summary One Row per Task Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** /summary proposes one add per Task, shows Feature on every line, and treats the same title under another Feature as a different task.

**Architecture:** `hasTask` in server/sheetGrid.ts gains an optional feature match, used by all three callers. `describeItem` in server/sheetProposals.ts and the `unchanged` about text gain the Feature segment. `SYSTEM_PROMPT` gains one rule with an example.

**Tech Stack:** TypeScript, vitest (`npx vitest run <file>`).

**Spec:** `docs/superpowers/specs/2026-12-03-summary-one-row-per-task-design.md`

## Global Constraints

- Feature text is compared trimmed and case-insensitively (the existing `sameText`).
- An add with an empty feature matches on project + module + title only, as today.
- A line shows `project / module / feature: title` only when feature is non-empty and `sameText(feature, title)` is false. Otherwise it shows `project / module: title`.
- No Feature cell merging.
- Server type check: `npx tsc --noEmit --strict --target es2022 --module esnext --moduleResolution bundler --skipLibCheck --types node,vitest/globals <changed server files>`. `tsconfig.app.json` covers `src/` only.

## Review Focus

1. A sheet row whose Task cell is empty takes its title from its Feature (e.g. Export/Export). An add `{title:'Export', feature:'Export'}` must still be found as a duplicate.
2. A Feature that comes from a merged cell (Logout under Auth in the fixture) must compare as 'Auth', not ''.
3. A retried confirm of an add with a feature must not insert it twice.
4. The check after the write must not report a feature add as `verify_failed`.
5. An update or delete of a row whose feature equals its title shows no repeated segment.

---

### Task 1: duplicate check counts Feature

**Files:**
- Modify: `server/sheetGrid.ts:50-54` (`TaskKey`, `hasTask`); the callers already pass objects that have `feature` (SheetAdd, SheetTaskRow). Check `buildSheetRequests:283` and `server/groupSheetUpdates.ts:253`.
- Modify: `server/sheetProposals.ts` (the add duplicate check, about line 209): pass `feature: line(item.feature, 300)`.
- Test: `server/__tests__/sheetGrid.test.ts` (`describe('buildSheetRequests duplicate adds')`), `server/__tests__/sheetProposals.test.ts`

**Interfaces:**
- Produces: `type TaskKey = { project: string; module: string; title: string; feature?: string }` and `hasTask(rows: TaskKey[], task: TaskKey): boolean`. When `task.feature` is non-empty after trimming, it also requires `sameText(row.feature ?? '', task.feature)`.

- [ ] **Step 1: Write the failing tests**

In sheetGrid.test.ts (fixture: Logout is in Alpha/Login under the merged Feature 'Auth'; Export has an empty Task cell, so its title is 'Export'):

```ts
it('treats the same title under another Feature as a different task', () => {
  const other = add('Alpha', 'Login', 'Logout', { feature: 'Billing' });
  const same = add('Alpha', 'Login', 'logout', { feature: ' auth ' });
  const { applied, skipped } = buildSheetRequests(fixture(), [other, same]);
  expect(applied).toEqual([other]);
  expect(skipped).toEqual([{ change: same, reason: 'already_exists' }]);
});
it('still finds a row whose title came from its Feature', () => {
  const dup = add('Alpha', 'Report', 'Export', { feature: 'Export' });
  expect(buildSheetRequests(fixture(), [dup]).skipped).toEqual([{ change: dup, reason: 'already_exists' }]);
});
it('a retried confirm of a feature add does not insert it twice', () => {
  const change = add('Alpha', 'Login', 'Logout', { feature: 'Billing' });
  const once = applySheetRequests(fixture(), buildSheetRequests(fixture(), [change]).requests);
  expect(buildSheetRequests(once, [change]).skipped).toEqual([{ change, reason: 'already_exists' }]);
});
```

In sheetProposals.test.ts `describe('validateProposal')` (baseRows: R5 Alpha/Web/Login/Build form):

```ts
it('proposes an add with a title that exists under another Feature', () => {
  const r = run([{ kind: 'add', project: 'Alpha', module: 'Web', feature: 'Signup', title: 'Build form', owner: 'Som', evidence: ev }]);
  expect(r.items).toHaveLength(1);
  expect(r.unchanged).toEqual([]);
});
```

The existing test `'drops an add of a task that is already in the sheet'` (no feature) must keep passing.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run server/__tests__/sheetGrid.test.ts server/__tests__/sheetProposals.test.ts`
Expected: 'treats the same title under another Feature…', 'a retried confirm of a feature add…' (fails because the first build skips it, so nothing is written) and 'proposes an add with a title that exists under another Feature' FAIL. 'still finds a row whose title came from its Feature' may already pass: it pins Review Focus 1.

- [ ] **Step 3: Implement** the `hasTask` change and pass the feature in sheetProposals.ts.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run server`
Expected: all PASS (including groupSheetUpdates verify-after-write tests).

- [ ] **Step 5: Commit**

```bash
git add server/sheetGrid.ts server/sheetProposals.ts server/__tests__/sheetGrid.test.ts server/__tests__/sheetProposals.test.ts
git commit -m "fix: a task with the same title under another Feature is a different task"
```

### Task 2: Feature on proposal lines, and the one-row-per-task prompt rule

**Files:**
- Modify: `server/sheetProposals.ts` (`describeItem`; the `about` strings for a no-change update and an already-existing add; `SYSTEM_PROMPT`)
- Test: `server/__tests__/sheetProposals.test.ts`

**Interfaces:**
- Consumes: nothing new from Task 1.
- Produces: a local helper `where(project: string, module: string, feature: string, title: string): string` that returns `${project} / ${module}[ / ${feature}]: ${title}` following the Global Constraints rule. It is used by `describeItem` for all kinds (update and delete take the feature from `change.snapshot.feature`, add from `change.feature`) and by the two `unchanged` about strings.

Prompt: insert after rule 8 a rule `8.0` (Thai), exactly:
`8.0 หนึ่งรายการ add = หนึ่ง Task ถ้า Feature เดียวมีหลาย Task ให้เสนอ add แยกทีละ Task และใส่ feature เดียวกันทุกรายการ ห้ามใช้ชื่อ Feature เป็น title เมื่อแชทระบุ Task ไว้ เช่น "Module ใหม่ Pay มี feature หน้าการเงิน task: ตั้งค่า, สรุปยอด ให้ Som" = add 2 รายการ {module:"Pay",feature:"หน้าการเงิน",title:"ตั้งค่า",owner:"Som"} และ {module:"Pay",feature:"หน้าการเงิน",title:"สรุปยอด",owner:"Som"}`

- [ ] **Step 1: Write the failing tests**

```ts
it('shows the Feature on proposal lines unless it equals the title', () => {
  const withFeature: ProposalItem = { ...add, change: { ...(add.change as SheetAdd), feature: 'หน้าการเงิน' } };
  const t = formatProposal({ items: [upd, withFeature], hidden: 0, coveredUntil: 1, remaining: 0, dropped: false, noSheet: [] });
  expect(t).toContain('1. [แก้] Alpha / Web / Login: Build form (R5)'); // upd's snapshot feature is 'Login'
  expect(t).toContain('2. [เพิ่ม] Alpha / Web / หน้าการเงิน: New (Som)');
  const sameAsTitle: ProposalItem = { ...withFeature, change: { ...(withFeature.change as SheetAdd), feature: 'new' } };
  expect(formatProposal({ items: [sameAsTitle], hidden: 0, coveredUntil: 1, remaining: 0, dropped: false, noSheet: [] })).toContain('[เพิ่ม] Alpha / Web: New');
});
```

(`SheetAdd` is imported from '../sheetGrid' in the test file if not already.) In `'explains an update with no real change'`, change the expected about to `'Alpha / Web / Login: Build form'`. In the prompt test, add `'หนึ่งรายการ add = หนึ่ง Task'` to the expected system strings.

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run server/__tests__/sheetProposals.test.ts`
Expected: the new test, the updated about test and the prompt test FAIL.

- [ ] **Step 3: Implement** `where`, use it in `describeItem` and the two about strings, and add rule 8.0.

- [ ] **Step 4: Run all server tests and the type check**

Run: `npx vitest run server`, then the server tsc from Global Constraints on the changed files.
Expected: all PASS, tsc exit 0. Fix any existing assertions that hard-code a line without a feature only if the fixture row has a feature: the new format is the spec.

- [ ] **Step 5: Commit**

```bash
git add server/sheetProposals.ts server/__tests__/sheetProposals.test.ts server/__tests__/groupSheetUpdates.test.ts
git commit -m "feat: /summary shows Feature and proposes one add per Task"
```
