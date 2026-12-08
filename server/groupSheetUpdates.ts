import { randomUUID } from 'node:crypto';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { SheetAccessError, spreadsheetIdFromUrl, type GoogleSheets } from './googleSheets';
import type { ChatMessage } from './groupChat';
import { FINAL_NOTE, runToolLoop, type ToolDef } from './aiToolLoop';
import { chatComplete, type AiConfig } from './aiClient';
import { proposalCheckTool, sheetRowTask, taskTools } from './groupTools';
import type { GroupChatLog } from './groupChatLog';
import { buildSheetRequests, hasTask, parseTaskGrid, type SheetAdd, type SheetChange, type SheetTaskRow } from './sheetGrid';
import {
  buildSummaryMessages, formatNothing, formatProposal, formatResult, parseConfirm, validateProposal,
  type ProposalItem, type ProposalSheet,
} from './sheetProposals';

export const TEXT_NOT_CONFIGURED = 'ยังไม่ได้ตั้งค่าการแก้ไข Google Sheet ของบอท';
export const TEXT_LINK_FIRST = 'กรุณาเชื่อมบัญชีกับ TaskFlow ก่อนสั่งสรุป';
export const TEXT_SUMMARY_NOT_ALLOWED = 'เฉพาะหัวหน้างานและผู้ดูแลระบบเท่านั้นที่สั่งสรุปเพื่อแก้ชีตได้';
export const TEXT_CONFIRM_NOT_ALLOWED = 'เฉพาะผู้ที่สั่งสรุปหรือผู้ดูแลระบบเท่านั้นที่ยืนยันหรือยกเลิกได้';
export const TEXT_APOLOGY = 'ขออภัย ตอนนี้สรุปหรือแก้ชีตไม่ได้ กรุณาลองใหม่อีกครั้ง';
export const TEXT_NOTHING_WAITING = 'ไม่มีรายการที่รอยืนยัน';
export const TEXT_OUT_OF_RANGE = 'ไม่มีหมายเลขนี้ในรายการ กรุณาตรวจหมายเลขแล้วยืนยันใหม่';
export const TEXT_NOTHING_CONFIRMABLE = 'ไม่มีรายการที่ยืนยันได้ ตอบ "ยกเลิก" เพื่อปิด';
export const TEXT_CANCELLED = 'ยกเลิกแล้ว ไม่มีการแก้ไขชีต';
export const TEXT_NO_SHEET_PROJECTS = 'กลุ่มนี้ยังไม่มีโปรเจคที่ผูกกับ Google Sheet';
export const TEXT_NO_NEW_MESSAGES = 'ยังไม่มีข้อความใหม่ให้สรุป';
export const TEXT_PROPOSAL_CHANGED = 'รายการเปลี่ยนแล้ว กรุณาดูรายการล่าสุดก่อนยืนยัน';
export const TEXT_STILL_OPEN = 'รายการยังรอยืนยันอยู่ แก้ปัญหาแล้วตอบ "ยืนยัน" อีกครั้ง หรือ "ยกเลิก"';
/** Nothing written and confirming again cannot help (the sheet changed): start over. */
export const TEXT_RESUMMARY = 'ชีตเปลี่ยนไปจากตอนที่เสนอ ตอบ "ยกเลิก" แล้วสั่ง /summary อีกครั้งเพื่อสรุปใหม่';
/** A confirm/cancel word that did not parse while a proposal is open. */
export const TEXT_CONFIRM_USAGE = 'ตอบ "ยืนยัน" เพื่อเขียนทุกข้อ, "ยืนยัน 1,3" เพื่อเลือกบางข้อ, "แก้ข้อ 2 ..." เพื่อแก้ข้อเสนอ หรือ "ยกเลิก"';
export const TEXT_AMEND_EMPTY = 'แก้ตามที่ขอแล้วไม่เหลือรายการที่เขียนลงชีตได้ ข้อเสนอเดิมยังรอยืนยันอยู่ ตอบ "ยกเลิก" ถ้าไม่ต้องการแล้ว';
/** After a confirm of a proposal that did not show every item. */
export const TEXT_MORE_HIDDEN = 'ยังมีรายการที่ไม่ได้แสดง สั่ง /summary อีกครั้งเพื่อดูที่เหลือ';
/** Skip reason for a sheet write that failed unexpectedly after other items were written (the proposal is closed). */
export const REASON_WRITE_FAILED = 'เขียนชีตไม่สำเร็จ กรุณาแก้ในชีตเอง';
/** The same failure when nothing was written: the proposal stays open and confirming again retries it. */
export const REASON_WRITE_RETRY = 'เขียนชีตไม่สำเร็จ';

const EXPIRY_MS = 30 * 60 * 1000;
const REFRESH_DELAY_MS = 2000;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
const SUMMARY_ROLES = ['admin', 'supervisor'];

export type SheetUpdateRequester = { platformUserId: string; taskflowUserId: string | null };
export type SheetUpdateDeps = {
  /** `tools`: read-only tools the AI may call before it answers. */
  sheets: GoogleSheets | null; ai?: (messages: ChatMessage[], tools?: ToolDef[]) => Promise<string>;
  loadWorkspace: () => Promise<Record<string, unknown>>;
  refresh: (sheetUrl: string, projectIds: string[]) => Promise<void>;
  log: GroupChatLog; now?: () => number;
  /** Waits before the TaskFlow refresh so the sheet export shows the write; injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Called after a confirmed write lands in a spreadsheet, so cached reads of it can be dropped. */
  onSheetWritten?: (spreadsheetId: string) => void;
};
export interface SheetUpdateService {
  record(key: string, entry: { speaker: string; text: string; bot?: true }): Promise<void>;
  /** Drops the group's chat log and any open proposal. */
  forget(key: string): Promise<void>;
  canSummarize(taskflowUserId: string | null): Promise<boolean>;
  summarize(ctx: { key: string; groupName: string; projectIds: string[]; requester: SheetUpdateRequester }): Promise<string>;
  /**
   * null when the text is not a confirm/cancel command — the caller then treats the message as normal Q&A.
   * A confirm/cancel with no open (or an expired) proposal gets TEXT_NOTHING_WAITING; while one is open, text that
   * starts with ยืนยัน/ยกเลิก but does not parse gets TEXT_CONFIRM_USAGE.
   */
  confirm(ctx: { key: string; projectIds: string[]; requester: SheetUpdateRequester; text: string; speaker?: string }): Promise<string | null>;
}

type LinkedProject = { id: string; name: string; sheetUrl: string };
type Proposal = {
  id: string; key: string; requester: SheetUpdateRequester; createdAt: number; upToSeq: number;
  items: ProposalItem[];
  groupName: string;
  /** The text shown for this proposal, given back to the AI when someone asks to change it. */
  shown: string;
  /** Confirmable items that were not shown; while > 0 a confirm keeps the log so /summary can show them. */
  hidden: number;
  /** Lower-cased trimmed project name → project as linked when the proposal was made. */
  projectsByName: Map<string, LinkedProject>;
};
type Skip = { item: ProposalItem; reason: string; email?: string };

const nameKey = (name: string) => name.trim().toLowerCase();
const list = (snapshot: Record<string, unknown>, key: string) =>
  (Array.isArray(snapshot[key]) ? snapshot[key] : []) as Record<string, unknown>[];
const str = (value: unknown) => (typeof value === 'string' ? value : '');

export function createSheetUpdateService(deps: SheetUpdateDeps): SheetUpdateService {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const proposals = new Map<string, Proposal>();
  const generations = new Map<string, number>();
  const chains = new Map<string, Promise<unknown>>();

  /**
   * Runs work for one lock key one at a time. Group keys (`line:`/`telegram:`) serialise summaries and
   * applies per group; `sheet:<spreadsheetId>` serialises read-build-write per spreadsheet across groups,
   * because row indexes go stale once another group inserts rows.
   */
  function serial<T>(key: string, work: () => Promise<T>): Promise<T> {
    const result = (chains.get(key) ?? Promise.resolve()).then(work, work);
    const tail = result.catch(() => undefined);
    chains.set(key, tail);
    void tail.then(() => { if (chains.get(key) === tail) chains.delete(key); });
    return result;
  }

  const generation = (key: string) => generations.get(key) ?? 0;

  const roleIn = (snapshot: Record<string, unknown>, taskflowUserId: string | null) =>
    (taskflowUserId ? str(list(snapshot, STORAGE_KEYS.users).find((u) => u.id === taskflowUserId)?.role) : '') || null;

  async function roleOf(taskflowUserId: string | null): Promise<string | null> {
    if (!taskflowUserId) return null;
    return roleIn(await deps.loadWorkspace(), taskflowUserId);
  }

  function openProposal(key: string): Proposal | null {
    const proposal = proposals.get(key);
    if (!proposal) return null;
    if (now() - proposal.createdAt > EXPIRY_MS) {
      proposals.delete(key);
      return null;
    }
    return proposal;
  }

  async function summarize(ctx: {
    key: string; groupName: string; projectIds: string[]; requester: SheetUpdateRequester;
    correction?: { proposalId: string; speaker: string; request: string };
  }): Promise<string> {
    const { sheets, ai } = deps;
    if (!sheets || !ai) return TEXT_NOT_CONFIGURED;
    if (!ctx.requester.taskflowUserId) return TEXT_LINK_FIRST;
    let snapshot: Record<string, unknown>;
    try { snapshot = await deps.loadWorkspace(); } catch { return TEXT_APOLOGY; }
    const role = str(list(snapshot, STORAGE_KEYS.users).find((u) => u.id === ctx.requester.taskflowUserId)?.role);
    if (!SUMMARY_ROLES.includes(role)) return TEXT_SUMMARY_NOT_ALLOWED;

    const linked: LinkedProject[] = [];
    const noSheet: string[] = [];
    for (const project of list(snapshot, STORAGE_KEYS.projects)) {
      if (typeof project.id !== 'string' || !ctx.projectIds.includes(project.id)) continue;
      const name = str(project.name).trim();
      const sheetUrl = str(project.sourceSheetUrl);
      if (sheetUrl && spreadsheetIdFromUrl(sheetUrl)) linked.push({ id: project.id, name, sheetUrl });
      else noSheet.push(name);
    }
    if (!linked.length) {
      return noSheet.length ? `${TEXT_NO_SHEET_PROJECTS}\nโปรเจคที่ยังไม่ได้ผูกชีต: ${noSheet.join(', ')}` : TEXT_NO_SHEET_PROJECTS;
    }

    return serial(ctx.key, async () => {
      const startGeneration = generation(ctx.key);
      const before = openProposal(ctx.key);
      if (ctx.correction && before?.id !== ctx.correction.proposalId) return TEXT_PROPOSAL_CHANGED;
      const window = deps.log.window(ctx.key);
      if (!window.entries.length) return TEXT_NO_NEW_MESSAGES;
      const upToSeq = window.entries[window.entries.length - 1].seq;

      // One read per spreadsheet; only rows of this group's projects are shown to the AI.
      const bySpreadsheet = new Map<string, LinkedProject[]>();
      for (const project of linked) {
        const id = spreadsheetIdFromUrl(project.sheetUrl)!;
        bySpreadsheet.set(id, [...(bySpreadsheet.get(id) ?? []), project]);
      }
      const proposalSheets: ProposalSheet[] = [];
      const unreadable: string[] = [];
      try {
        for (const [spreadsheetId, projects] of bySpreadsheet) {
          let grid;
          try { grid = await sheets.readTaskSheet(spreadsheetId); } catch (error) {
            if (!(error instanceof SheetAccessError)) throw error;
            unreadable.push(...projects.map((p) => p.name));
            continue;
          }
          const names = new Set(projects.map((p) => nameKey(p.name)));
          proposalSheets.push({
            spreadsheetId, sheetUrl: projects[0].sheetUrl, projects: projects.map(({ id, name }) => ({ id, name })),
            rows: parseTaskGrid(grid).rows.filter((row) => names.has(nameKey(row.project))),
          });
        }
      } catch { return TEXT_APOLOGY; }
      const accessNote = unreadable.length
        ? `บอทเปิดชีตของ ${unreadable.join(', ')} ไม่ได้ กรุณาแชร์ชีตให้ ${sheets.clientEmail} เป็นผู้แก้ไข`
        : '';
      if (!proposalSheets.length) return accessNote;

      const users = list(snapshot, STORAGE_KEYS.users);
      const people = users.flatMap((u) => (str(u.excelAlias).trim() ? [{ name: str(u.name), excelAlias: str(u.excelAlias).trim() }] : []));
      const today = new Date(now() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
      let validated: ReturnType<typeof validateProposal>;
      try {
        const correction = ctx.correction && before ? { previousProposal: before.shown, speaker: ctx.correction.speaker, request: ctx.correction.request } : undefined;
        const checkInput = { sheets: proposalSheets, aliases: people.map((p) => p.excelAlias), today };
        const tools = [...taskTools(proposalSheets.flatMap((s) => s.rows.map((row) => sheetRowTask(row.project, row)))), proposalCheckTool(checkInput)];
        const raw = await ai(buildSummaryMessages({ groupName: ctx.groupName, today, entries: window.entries, sheets: proposalSheets, people, correction }), tools);
        validated = validateProposal(raw, checkInput);
      } catch { return TEXT_APOLOGY; }
      if (generation(ctx.key) !== startGeneration) return TEXT_APOLOGY; // the group was reset meanwhile

      const withNote = (text: string) => (accessNote ? `${text}\n${accessNote}` : text);
      const summary = { coveredUntil: upToSeq, remaining: window.remaining, noSheet };
      if (!validated.items.length) {
        // A correction that leaves nothing keeps the proposal it was meant to fix.
        if (ctx.correction) return TEXT_AMEND_EMPTY;
        proposals.delete(ctx.key);
        // While a proposal was waiting, its chat is still needed: only a summary with nothing open moves the checkpoint.
        if (!before) await deps.log.trimThrough(ctx.key, upToSeq);
        return withNote(formatNothing({ ...summary, unchanged: validated.unchanged, unsure: validated.unsure }));
      }
      const shown = withNote(formatProposal({
        ...summary, items: validated.items, hidden: validated.hidden, dropped: window.dropped, unchanged: validated.unchanged, unsure: validated.unsure,
      }));
      proposals.set(ctx.key, {
        id: randomUUID(), key: ctx.key, requester: { ...(ctx.correction && before ? before.requester : ctx.requester) }, createdAt: now(), upToSeq,
        items: validated.items, groupName: ctx.groupName, shown,
        hidden: validated.hidden, projectsByName: new Map(linked.map((p) => [nameKey(p.name), p])),
      });
      return shown;
    });
  }

  async function apply(proposal: Proposal, selected: ProposalItem[], projectIds: string[], snapshot: Record<string, unknown>): Promise<string> {
    const sheets = deps.sheets!;
    const startGeneration = generation(proposal.key);
    const applied = new Set<ProposalItem>();
    /** Items that reached the sheet: the applied ones and adds written but not found where expected. */
    const written = new Set<ProposalItem>();
    const skipped = new Map<ProposalItem, Skip>();
    const skip = (item: ProposalItem, reason: string, email?: string) => skipped.set(item, { item, reason, ...(email ? { email } : {}) });
    const projectOf = (item: ProposalItem) => proposal.projectsByName.get(nameKey(item.change.project));

    // Each project's sheet as it is now: a project deleted or pointed at another sheet since the proposal is skipped.
    const sheetUrlNow = new Map(list(snapshot, STORAGE_KEYS.projects).map((p) => [p.id, str(p.sourceSheetUrl)]));
    const bySpreadsheet = new Map<string, ProposalItem[]>();
    for (const item of selected) {
      const project = projectOf(item);
      if (!project || !projectIds.includes(project.id) || !sheetUrlNow.has(project.id)) { skip(item, 'project_unlinked'); continue; }
      if (sheetUrlNow.get(project.id) !== project.sheetUrl) { skip(item, 'sheet_changed'); continue; }
      bySpreadsheet.set(item.spreadsheetId, [...(bySpreadsheet.get(item.spreadsheetId) ?? []), item]);
    }

    let failed = 0;
    for (const [spreadsheetId, items] of bySpreadsheet) {
      try {
        const itemOf = new Map<SheetChange, ProposalItem>(items.map((item) => [item.change, item]));
        const result = await serial(`sheet:${spreadsheetId}`, async () => {
          const grid = await sheets.readTaskSheet(spreadsheetId);
          const built = buildSheetRequests(grid, items.map((item) => item.change));
          let missing: SheetAdd[] = [];
          if (built.requests.length) {
            await sheets.batchUpdate(spreadsheetId, built.requests);
            deps.onSheetWritten?.(spreadsheetId);
            // Check each new task landed under its project and module; nothing is undone when one did not.
            const adds = built.applied.filter((change): change is SheetAdd => change.kind === 'add');
            if (adds.length) {
              let rows: SheetTaskRow[] | null = null;
              try { rows = parseTaskGrid(await sheets.readTaskSheet(spreadsheetId)).rows; } catch { /* written, just not checkable */ }
              if (rows) missing = adds.filter((add) => !hasTask(rows, add));
            }
          }
          return { ...built, missing };
        });
        for (const change of result.applied) {
          const item = itemOf.get(change)!;
          written.add(item);
          if (change.kind === 'add' && result.missing.includes(change)) skip(item, 'verify_failed');
          else applied.add(item);
        }
        for (const { change, reason } of result.skipped) skip(itemOf.get(change)!, reason);
      } catch (error) {
        if (error instanceof SheetAccessError) items.forEach((item) => skip(item, 'no_access', sheets.clientEmail));
        else {
          failed += items.length;
          items.forEach((item) => skip(item, REASON_WRITE_FAILED));
        }
      }
    }
    // Nothing reached the sheet because of an unexpected error: keep the proposal and the log so it can be retried.
    if (failed === selected.length) return TEXT_APOLOGY;
    let refreshed = true;
    const result = () => formatResult({
      applied: selected.filter((item) => applied.has(item)),
      skipped: selected.flatMap((item) => (skipped.has(item) ? [skipped.get(item)!] : [])),
      refreshed,
    });
    // Nothing written: keep the checkpoint and the proposal. Confirming again helps only after a fixable failure
    // (an unshared sheet, a failed write); when the sheet itself changed the advice is to cancel and summarise again.
    if (written.size === 0) {
      for (const entry of skipped.values()) if (entry.reason === REASON_WRITE_FAILED) entry.reason = REASON_WRITE_RETRY;
      const retry = [...skipped.values()].some((entry) => entry.reason === 'no_access' || entry.reason === REASON_WRITE_RETRY);
      return `${result()}\n\n${retry ? TEXT_STILL_OPEN : TEXT_RESUMMARY}`;
    }

    // Refresh TaskFlow for the projects that got writes, grouped by their sheet URL.
    const writtenBySheet = new Map<string, string[]>();
    for (const item of written) {
      const project = projectOf(item)!;
      const ids = writtenBySheet.get(project.sheetUrl) ?? [];
      if (!ids.includes(project.id)) ids.push(project.id);
      writtenBySheet.set(project.sheetUrl, ids);
    }
    if (writtenBySheet.size) {
      await sleep(REFRESH_DELAY_MS);
      for (const [sheetUrl, ids] of writtenBySheet) {
        try { await deps.refresh(sheetUrl, ids); } catch {
          try { await deps.refresh(sheetUrl, ids); } catch { refreshed = false; }
        }
      }
    }

    if (proposals.get(proposal.key) === proposal) proposals.delete(proposal.key);
    // After forget() the log's seq restarts, so trimming would drop new messages.
    // With hidden items the log is kept, so the next /summary shows them (written items then drop out as done).
    if (generation(proposal.key) === startGeneration && proposal.hidden === 0) await deps.log.trimThrough(proposal.key, proposal.upToSeq);
    return proposal.hidden > 0 ? `${result()}\n\n${TEXT_MORE_HIDDEN}` : result();
  }

  return {
    record: (key, entry) => deps.log.append(key, entry),

    async forget(key) {
      generations.set(key, generation(key) + 1);
      proposals.delete(key);
      await deps.log.forget(key);
    },

    async canSummarize(taskflowUserId) {
      try { return SUMMARY_ROLES.includes((await roleOf(taskflowUserId)) ?? ''); } catch { return false; }
    },

    summarize,

    async confirm(ctx) {
      const command = parseConfirm(ctx.text.trim());
      const open = openProposal(ctx.key);
      if (!command && open && /^แก้/.test(ctx.text.trim())) {
        // Same rule as confirming: the requester while still a supervisor or admin, anyone else only as an admin.
        let role = '';
        try { role = (await roleOf(ctx.requester.taskflowUserId)) ?? ''; } catch { return TEXT_APOLOGY; }
        const isRequester = ctx.requester.platformUserId === open.requester.platformUserId;
        if (isRequester ? !SUMMARY_ROLES.includes(role) : role !== 'admin') return TEXT_CONFIRM_NOT_ALLOWED;
        return summarize({
          key: ctx.key, groupName: open.groupName, projectIds: ctx.projectIds, requester: ctx.requester,
          correction: { proposalId: open.id, speaker: ctx.speaker ?? '', request: ctx.text.trim() },
        });
      }
      if (!command) {
        // A confirm/cancel word that did not parse gets the usage while a proposal is open; anything else is Q&A.
        return /^(ยืนยัน|ยกเลิก)/.test(ctx.text.trim()) && openProposal(ctx.key) ? TEXT_CONFIRM_USAGE : null;
      }
      // The proposal the confirmer could have seen; a summary still running may replace it before our turn.
      const seenId = openProposal(ctx.key)?.id ?? null;
      return serial(ctx.key, async () => {
        const proposal = openProposal(ctx.key);
        if (!proposal) return TEXT_NOTHING_WAITING;
        if (proposal.id !== seenId) return TEXT_PROPOSAL_CHANGED;
        // Roles are read now, not when the proposal was made: the requester must still be a supervisor or admin
        // to write (cancelling their own proposal is always allowed); anyone else must be an admin.
        const isRequester = ctx.requester.platformUserId === proposal.requester.platformUserId;
        let snapshot: Record<string, unknown> = {};
        if (!isRequester || command.action === 'confirm') {
          try { snapshot = await deps.loadWorkspace(); } catch { return TEXT_APOLOGY; }
          const role = roleIn(snapshot, ctx.requester.taskflowUserId) ?? '';
          if (isRequester ? !SUMMARY_ROLES.includes(role) : role !== 'admin') return TEXT_CONFIRM_NOT_ALLOWED;
        }
        if (command.action === 'cancel') {
          proposals.delete(ctx.key);
          return TEXT_CANCELLED;
        }
        const numbered = proposal.items.filter((item) => item.n > 0);
        if (!numbered.length) return TEXT_NOTHING_CONFIRMABLE;
        if (command.numbers !== 'all' && command.numbers.some((n) => !numbered.some((item) => item.n === n))) return TEXT_OUT_OF_RANGE;
        const selected = command.numbers === 'all' ? numbered : numbered.filter((item) => (command.numbers as number[]).includes(item.n));
        try { return await apply(proposal, selected, ctx.projectIds, snapshot); } catch { return TEXT_APOLOGY; }
      });
    },
  };
}

/** JSON-mode AI call used for summaries, through the configured provider; undefined when AI is not configured. */
export function createSummaryAi(config: AiConfig | null): SheetUpdateDeps['ai'] {
  if (!config) return undefined;
  const complete = chatComplete(config, { temperature: 0.2, max_tokens: 4000, json: true });
  return async (messages, tools) => {
    const content = await runToolLoop({ complete, messages, tools: tools ?? [], finalNote: `${FINAL_NOTE} ตอบเป็น JSON ตามรูปแบบในกฎข้อ 10` });
    if (!content.trim()) throw new Error('Empty AI response');
    return content;
  };
}
