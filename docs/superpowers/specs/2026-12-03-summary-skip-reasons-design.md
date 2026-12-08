# /summary tells why a chat request was not proposed

Date: 2026-12-03. Size: small change.

## Why

A supervisor typed "รื้อถอนและตรวจสอบอุปกรณ์หลังจบงาน เปลียนเป็นเสร็จแล้ว" and ran /summary. The bot answered
"ไม่พบรายการที่ต้องแก้ในชีตจากแชทที่ผ่านมา". That reads as "the bot could not find the task". In fact the row
(ลอยกระทง / การดำเนินงาน) was already `completed`, and `validateProposal` drops an update that changes nothing
without saying so. People cannot tell "already done" from "the bot missed it".

Requests get lost silently in two places:

1. **Code drops** in `validateProposal` (`server/sheetProposals.ts`): an update whose values all equal the sheet,
   an add that is already in the sheet, an update or delete whose `ref` is not a row of the project, and an item whose
   project is not one of the group's sheets.
2. **The model skips**: rule 1 of the prompt says to leave out anything it is unsure of, so it says nothing.

## Goal

Every request the bot does not propose shows up in the /summary reply with a short reason, both when nothing is
proposed and alongside a normal proposal.

Non-goals: changing what gets proposed or written; the one-task-per-row prompt fix, the TaskFlow web refresh and the
1969 date bug (separate work).

Anti-goal: a reply filled with noise. Casual chat must not appear as "skipped".

## Approaches

- A. Code reasons only: exact, but silent when the model never proposed the item.
- B. Model reasons only: covers "unsure", but less exact and may list too much.
- **C. Both (picked by the user).** Code reasons are shown as facts; the model's are shown separately as the bot being unsure.

## Design

**Code reasons.** `validateProposal` returns a third list, `unchanged`, besides `items` and `hidden`. Each entry has
a short description of the target (project / module: title when known) and the evidence quote, plus a reason:

- update with no real change: names the fields that already hold the value, e.g. `สถานะเป็น "completed" อยู่แล้ว`
- add already in the sheet: `มีงานนี้ในชีตแล้ว`
- update/delete whose ref is not a row of the project: `ไม่พบแถว R5 ในโปรเจค ลอยกระทง`
- project not among the sheets the bot read: `ไม่พบโปรเจคนี้ในชีตที่บอทอ่านได้`, described as `โปรเจคที่ไม่พบในชีตที่บอทอ่านได้` (a linked project whose sheet has no rows yet: `ยังไม่มีงานของโปรเจค X ในชีต`; an update or delete with no ref: `ไม่ได้ระบุแถว`)
  without echoing the name, title or ref the model wrote, so another group's project names never leak into a reply
  (an existing test guards this)

Items that are dropped for having no title (an add with an empty title) or an unknown kind stay silent: they carry no
request a person made.

**Model reasons.** The JSON format gains an optional `skipped` array:
`{"skipped":[{"about":"...","reason":"...","evidence":{"speaker":"...","quote":"..."}}]}`. A new prompt rule says: when
a chat message asks to change the sheet but you do not propose it (unsure which row, unclear value, …), list it in
`skipped` with a short Thai reason; do not list messages that ask for no change. The rule 1 text ("if unsure, do not
propose") stays. Validation keeps at most 10 entries, clamps `about` and `reason` to 200 characters, and drops entries
with no `about`.

**Reply.** Both `formatNothing` and `formatProposal` append, after the existing content and before the tail:

```
ไม่ต้องแก้:
- ลอยกระทง / การดำเนินงาน: รื้อถอนและตรวจสอบอุปกรณ์หลังจบงาน
  สถานะเป็น "completed" อยู่แล้ว
   จาก Peratuch Konbang: "รื้อถอนและตรวจสอบอุปกรณ์หลังจบงาน เปลียนเป็นเสร็จแล้ว"

บอทไม่แน่ใจ (ไม่ได้เสนอ):
- รื้อถอนฯ เปลี่ยนเป็นเสร็จ
  ไม่แน่ใจว่าหมายถึงแถวไหน ลองระบุ Module
   จาก ...: "..."
```

A section with no entries is not shown. When nothing is proposed but a section exists, the first line stays
"ไม่พบรายการที่ต้องแก้ในชีตจากแชทที่ผ่านมา".

**Unchanged behaviour.** Nothing about confirming, checkpoints or log trimming changes: these lists are information
only and are not confirmable. A correction ("แก้ข้อ ...") redraws them with the new proposal.

## Calls made by Claude (check these)

- Status values in reasons use the same raw words the proposal already shows (`completed`, `todo`), not Thai names.
- The model's list is capped at 10 entries.
- A request dropped for an empty title or an unknown kind stays silent.

## Left to the builder

Type names, where the reason text constants live, and test layout, following `server/__tests__/sheetProposals.test.ts`
and `server/__tests__/groupSheetUpdates.test.ts`.
