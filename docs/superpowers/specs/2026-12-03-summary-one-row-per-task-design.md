# /summary: one row per Task, and Feature counts

Date: 2026-12-03. Size: small change.

## Why

A supervisor wrote: "เพิ่ม model ใหม่ คือ การจัดจาร มี feature หน้าการเงิน task ย่อ แยกการใช้จ่ายและเติมเงินระหว่างนักเรียนกับบุคคลภายนอก หน้าสรุปเติมเงินสด หน้าประวัติการโอนเงินร้านค้า รับผิดชอบโดย กวีน". /summary proposed one row, with "หน้าการเงิน" as the task title. The three tasks were lost. The proposal line does not show Feature, so the supervisor could not see what went where.

There is a second problem. When a task title already exists in the same Module under a different Feature, `hasTask` (server/sheetGrid.ts) treats the new task as one that is already there. The proposal drops it, and so does the sheet write.

## Goal

- One proposed add per Task. Tasks listed under one Feature become several adds that share that Feature.
- Every proposal line shows the Feature.
- A task with the same title under a different Feature is a different task.

Non-goals:
- Merging Feature cells. That change was reverted at the user's request, so each new row gets the Feature text written in its own cell.
- Fixing the "การจัดจาร" spelling.
- (ค) the web refresh and (ง) the 1969 dates.

## Approaches

- **A. Prompt rule + Feature in the duplicate check + Feature in the proposal lines.** Picked by the user. Few changes and no change to the JSON. It relies on the model following the rule, but the proposal now shows Feature, so a supervisor can spot a bad split and correct it with "แก้ข้อ …".
- B. A `tasks` array per add that code expands into rows. Rejected: more change, and the model can still put text in the wrong field.

## Design

**Prompt.** Add one rule to `SYSTEM_PROMPT` in server/sheetProposals.ts, after rule 8:

> หนึ่งรายการ add = หนึ่ง Task ถ้า Feature เดียวมีหลาย Task ให้เสนอ add แยกทีละ Task และใส่ feature เดียวกันทุกรายการ ห้ามใช้ชื่อ Feature เป็น title เมื่อแชทระบุ Task ไว้

The rule also gives a worked example. One Feature with three tasks becomes three adds.

**Duplicate check.** `hasTask(rows, task)` takes an optional `feature`. When the task has a non-empty feature, a row matches only if its feature is the same too (trimmed, any case). When the task has no feature, the check stays as it is today (project + module + title), so an add whose feature the model left out still cannot duplicate a row. All three callers pass the add's feature:

- the proposal check;
- the write-time check in `buildSheetRequests`;
- the check after the write.

**Proposal lines.** `describeItem` shows `project / module / feature: title` for add, update and delete when the feature is non-empty and is not the same as the title. The same-as-title case is a sheet row with an empty Task cell, which falls back to its Feature name. Rows without a feature keep today's `project / module: title`. The "ไม่ต้องแก้" `about` for an add or a no-change update follows the same format.

## Calls made by Claude (check these)

- An add with no feature still matches an existing task of the same title in the module, whatever that task's feature. This is the conservative choice and avoids duplicates.
- Feature is hidden in a line when it is the same as the title, so lines like "รื้อถอน… / รื้อถอน…" don't repeat.

## Left to the builder

The exact example wording in the prompt, and where the tests go. Follow server/__tests__/sheetProposals.test.ts and sheetGrid.test.ts.

## Decided after review (2026-12-03)

The user picked: an existing row with a blank Feature matches an add of the same title, whatever the add's Feature.
A blank Feature on either side matches any Feature. The same title counts as a different task only when both sides
have a Feature and the two differ.
