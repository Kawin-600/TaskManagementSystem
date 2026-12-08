import { STORAGE_KEYS } from '../src/config/appConfig';
import type { ToolDef } from './aiToolLoop';
import type { SheetTaskRow } from './sheetGrid';
import { describeItem, SKIP_TEXT, validateProposal } from './sheetProposals';

/** One task as the group AI's tools show it. `ref` is the sheet row (e.g. R57) for sheet tasks. */
export type ToolTask = {
  project: string; ref?: string; module?: string; feature?: string; title: string; owner?: string;
  status?: unknown; startDate?: unknown; dueDate?: unknown; note?: string;
};

const MAX_RESULTS = 30;
const key = (value: unknown) => (typeof value === 'string' ? value.trim().toLocaleLowerCase() : '');
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

/** A sheet row as a tool task, under `project`. */
export function sheetRowTask(project: string, r: SheetTaskRow): ToolTask {
  return {
    project, ref: r.ref, module: text(r.module), feature: text(r.feature), title: r.title, owner: text(r.owner),
    status: r.status, startDate: r.start ?? undefined, dueDate: r.end ?? undefined, note: text(r.note),
  };
}

/** The linked projects' tasks: live sheet rows where given, database tasks otherwise. Unlinked projects are never included. */
export function groupToolTasks(snapshot: Record<string, unknown>, projectIds: string[], sheetRows?: Map<string, SheetTaskRow[]>): ToolTask[] {
  const list = (k: string) => (Array.isArray(snapshot[k]) ? snapshot[k] as Record<string, unknown>[] : []);
  const users = list(STORAGE_KEYS.users);
  const projects = list(STORAGE_KEYS.projects).filter((p) => typeof p.id === 'string' && projectIds.includes(p.id));
  const out: ToolTask[] = [];
  for (const project of projects) {
    const name = String(project.name ?? '');
    const rows = sheetRows?.get(project.id as string);
    if (rows) {
      out.push(...rows.map((r) => sheetRowTask(name, r)));
      continue;
    }
    for (const t of list(STORAGE_KEYS.tasks).filter((task) => task.projectId === project.id)) {
      const assignee = users.find((u) => u.id === t.assigneeId)?.name;
      out.push({
        project: name, module: text(t.module), feature: text(t.feature), title: String(t.title ?? ''),
        owner: text(t.sheetOwner) ?? text(assignee), status: t.status, startDate: t.startDate, dueDate: t.dueDate, note: text(t.description),
      });
    }
  }
  return out;
}

/** search_tasks and get_task over `tasks`; both only read. */
export function taskTools(tasks: ToolTask[]): ToolDef[] {
  return [
    {
      name: 'search_tasks',
      description: 'ค้นหางานของโครงการที่ผูกกับกลุ่มนี้ คืนไม่เกิน 30 งาน พร้อม total ทุกเงื่อนไขไม่สนตัวพิมพ์เล็กใหญ่ เว้นว่างได้ทุกช่อง',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'คำที่อยู่ในชื่องาน Module Feature หรือหมายเหตุ' },
          owner: { type: 'string', description: 'ชื่อผู้รับผิดชอบ (ชื่อเล่นตามชีต)' },
          status: { type: 'string', enum: ['todo', 'in_progress', 'review', 'completed'] },
          module: { type: 'string' },
        },
      },
      run(args) {
        const q = key(args.query); const owner = key(args.owner); const status = key(args.status); const module = key(args.module);
        const hits = tasks.filter((t) => (!q || [t.title, t.module, t.feature, t.note].some((f) => key(f).includes(q)))
          && (!owner || key(t.owner).includes(owner))
          && (!status || key(t.status) === status)
          && (!module || key(t.module).includes(module)));
        return { total: hits.length, tasks: hits.slice(0, MAX_RESULTS) };
      },
    },
    {
      name: 'get_task',
      description: 'ดูงานจากชีตทีละแถวด้วยชื่อโครงการและ ref (เช่น R57) รวมหมายเหตุ',
      parameters: { type: 'object', properties: { project: { type: 'string' }, ref: { type: 'string' } }, required: ['project', 'ref'] },
      run(args) {
        const found = tasks.find((t) => t.ref && key(t.ref) === key(args.ref) && key(t.project) === key(args.project));
        if (!found) throw new Error(`ไม่พบงาน ${String(args.ref)} ในโครงการ ${String(args.project)}`);
        return found;
      },
    },
  ];
}

const ALREADY = [SKIP_TEXT.already_exists, 'อยู่แล้ว'];

/**
 * check_proposal: runs the real validator on each draft item and says, per input index, `ok`, `already_set` (the sheet
 * already has it: keep the item, the reply shows it under ไม่ต้องแก้) or `fix` with the reason. Reads only.
 */
export function proposalCheckTool(input: Parameters<typeof validateProposal>[1]): ToolDef {
  return {
    name: 'check_proposal',
    description: 'ตรวจรายการที่จะเสนอ (รูปแบบเดียวกับ items ในคำตอบ JSON) ก่อนตอบ คืนผลทีละรายการตามลำดับ (index): ok = เสนอได้, already_set = ชีตเป็นค่านั้นอยู่แล้ว ให้คงไว้, fix = ต้องแก้ตาม reason',
    parameters: { type: 'object', properties: { items: { type: 'array', items: { type: 'object' } } }, required: ['items'] },
    run(args) {
      const items = Array.isArray(args.items) ? args.items : [];
      return {
        results: items.map((item, index) => {
          let result: ReturnType<typeof validateProposal>;
          try { result = validateProposal(JSON.stringify({ items: [item], skipped: [] }), input); } catch { return { index, status: 'fix', reason: 'รูปแบบรายการไม่ถูกต้อง' }; }
          const [proposed] = result.items;
          if (proposed) return proposed.flag
            ? { index, status: 'fix', about: describeItem(proposed), reason: proposed.flag }
            : { index, status: 'ok', about: describeItem(proposed) };
          const [skip] = result.unchanged;
          if (skip) return { index, status: ALREADY.some((t) => skip.reason.includes(t)) ? 'already_set' : 'fix', about: skip.about, reason: skip.reason };
          return { index, status: 'fix', reason: 'รูปแบบรายการไม่ถูกต้อง' };
        }),
      };
    },
  };
}
