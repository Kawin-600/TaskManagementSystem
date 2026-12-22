import { describe, it, expect, beforeEach } from 'vitest';
import { compareKanbanOrder } from '../../domain/kanban';
import { STORAGE_KEYS } from '../../config/appConfig';
import { isTaskOverdue } from '../../domain/dates';
import { reviewSender } from '../../domain/taskReview';
import { LocalStorageRepository } from '../workspaceRepository';
import type { ImportProjectTaskInput } from '../../types/models';

const sheetRow = (title: string): ImportProjectTaskInput => ({
  title,
  module: 'Payments',
  feature: '',
  description: '',
  status: 'todo',
  startDate: '2026-11-01',
  dueDate: '2026-11-02',
  assigneeId: 'u3',
});
const refresh = (repo: LocalStorageRepository, ...tasks: ImportProjectTaskInput[]) =>
  repo.importProjects({
    supervisorId: 'u2',
    sourceName: 'Google Sheets',
    syncSheets: true,
    projects: [{ name: 'Linked', sourceSheetUrl: 'https://docs.google.com/spreadsheets/d/test/edit', tasks }],
  });

describe('LocalStorageRepository', () => {
  it('does not misdate an already completed imported row', async () => {
    const repo = new LocalStorageRepository();
    await refresh(repo, { ...sheetRow('Already done'), status: 'completed' });
    const task = (await repo.loadAll()).tasks.find((t) => t.title === 'Already done')!;
    expect(task.status).toBe('completed');
    expect(task.history ?? []).toEqual([]);
  });

  it('uses only the latest review cycle to identify its sender', async () => {
    const repo = new LocalStorageRepository();
    const submitted = await repo.submitTask('t102', 'u1', 'ส่งงานเพื่อตรวจสอบ\nครั้งแรก');
    expect(reviewSender(submitted)).toBe('u1');
    await repo.returnTask('t102', 'u2', 'ปรับแก้');
    const moved = await repo.updateTask('t102', { status: 'review' });
    expect(reviewSender(moved)).toBe('u3');
  });
  it('persists a new board card in its column and records changes and task metadata', async () => {
    const repo = new LocalStorageRepository();
    const card = await repo.createTask({
      projectId: 'p1',
      title: 'Board',
      status: 'in_progress',
      priority: 'medium',
      description: '',
      assigneeId: 'u3',
      startDate: '2026-12-01',
      dueDate: '2026-12-10',
    });
    expect(card.status).toBe('in_progress');
    const checklist = [{ id: 'one', title: 'First', done: false }];
    await repo.updateTask(card.id, { status: 'review', checklist, dependsOn: ['t101'], estimate: 4 });
    const saved = (await repo.loadAll()).tasks.find((t) => t.id === card.id)!;
    expect(saved).toMatchObject({ checklist, dependsOn: ['t101'], estimate: 4 });
    expect(saved.history?.slice(-1)[0]?.status).toBe('review');
    await expect(repo.updateTask('t101', { dependsOn: [card.id] })).rejects.toThrow();
  });
  beforeEach(() => {
    localStorage.clear();
  });

  it('creates one follow-up on completion', async () => {
    const repo = new LocalStorageRepository();
    const original = (await repo.loadAll()).tasks.find((t) => t.id === 't103')!;
    await repo.updateTask(original.id, { recurrence: 'weekly', status: 'completed' });
    await repo.updateTask(original.id, { status: 'completed' });
    const snap = await repo.loadAll();
    expect(snap.tasks.filter((t) => t.previousOccurrence === original.id)).toHaveLength(1);
  });

  it('ignores retired copy and archive fields from older clients', async () => {
    const repo = new LocalStorageRepository();
    const before = await repo.loadAll();
    const legacyCreate = { ...before.projects[0], name: 'New', copyFrom: before.projects[0].id };
    const project = await repo.createProject(legacyCreate);
    const legacyUpdate = { name: 'Renamed', archived: true };
    await repo.updateProject(project.id, legacyUpdate);
    const after = await repo.loadAll();
    expect(after.tasks).toEqual(before.tasks);
    expect(after.milestones).toEqual(before.milestones);
    expect(after.projects.find((p) => p.id === project.id)).toEqual({ ...project, name: 'Renamed' });
  });

  it('persists Kanban placement within a module without reordering the source rows', async () => {
    const repo = new LocalStorageRepository();
    const original = (await repo.loadAll()).tasks.map((task) => task.id);
    for (const id of ['t101', 't102', 't103']) {
      await repo.updateTask(id, { module: 'API', status: 'todo' });
    }
    const read = async () =>
      (await new LocalStorageRepository().loadAll()).tasks
        .filter((task) => task.module === 'API')
        .sort(compareKanbanOrder)
        .map((task) => task.id);
    await repo.updateTask('t103', { kanbanPlacement: { anchorId: 't101', edge: 'after' } });
    expect(await read()).toEqual(['t101', 't103', 't102']);
    await repo.updateTask('t102', { kanbanPlacement: { anchorId: 't101', edge: 'before' } });
    expect(await read()).toEqual(['t102', 't101', 't103']);
    await repo.updateTask('t104', { module: 'API', status: 'review' });
    await repo.updateTask('t104', { status: 'todo', kanbanPlacement: { anchorId: 't103', edge: 'before' } });
    expect(await read()).toEqual(['t102', 't101', 't104', 't103']);
    await expect(
      repo.updateTask('t105', { status: 'todo', kanbanPlacement: { anchorId: 't101', edge: 'after' } }),
    ).rejects.toThrow(/ตำแหน่งการ์ด/);
    expect((await repo.loadAll()).tasks.map((task) => task.id)).toEqual(original);
  });

  it('discards the old column order on submission and return', async () => {
    const repo = new LocalStorageRepository();
    await repo.updateTask('t103', { kanbanPlacement: { anchorId: 't102', edge: 'before' } });
    expect((await repo.submitTask('t103', 'u3', 'เสร็จแล้ว')).kanbanOrder).toBeUndefined();
    await repo.updateTask('t103', { kanbanPlacement: { anchorId: 't104', edge: 'after' } });
    expect((await repo.returnTask('t103', 'u2', 'ปรับสี')).kanbanOrder).toBeUndefined();
  });

  it('records when all project tasks become complete and resets when work reopens', async () => {
    let today = '2026-11-20';
    const repo = new LocalStorageRepository(() => today);
    const snapshot = await repo.loadAll();
    const tasks = snapshot.tasks.filter((task) => task.projectId === 'p1');
    for (const task of tasks) await repo.updateTask(task.id, { status: 'completed' });
    expect((await repo.loadAll()).projects.find((project) => project.id === 'p1')?.completedSince).toBe(
      today,
    );
    today = '2026-11-28';
    await repo.updateTask(tasks[0].id, { title: 'Changed' });
    expect((await repo.loadAll()).projects.find((project) => project.id === 'p1')?.completedSince).toBe(
      '2026-11-20',
    );
    await repo.updateTask(tasks[0].id, { status: 'in_progress' });
    expect(
      (await repo.loadAll()).projects.find((project) => project.id === 'p1')?.completedSince,
    ).toBeUndefined();
    await repo.updateTask(tasks[0].id, { status: 'completed' });
    expect((await repo.loadAll()).projects.find((project) => project.id === 'p1')?.completedSince).toBe(
      today,
    );
  });

  it('replaces only projects linked to the same sheet during sync', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();
    const task = {
      title: 'Before',
      feature: '',
      description: '',
      status: 'todo' as const,
      startDate: '2026-11-01',
      dueDate: '2026-11-02',
    };
    const sourceSheetUrl = 'https://docs.google.com/spreadsheets/d/example/edit';
    await repo.importProjects({
      supervisorId: 'u2',
      sourceName: 'sheet',
      projects: [{ name: 'Sheet project', sourceSheetUrl, tasks: [task] }],
    });
    const first = (await repo.loadAll()).projects.find((p) => p.name === 'Sheet project')!;
    await repo.importProjects({
      supervisorId: 'u2',
      sourceName: 'sheet',
      syncSheets: true,
      projects: [{ name: 'Sheet project', sourceSheetUrl, tasks: [{ ...task, title: 'After' }] }],
    });
    const updated = await repo.loadAll();
    expect(updated.projects.find((p) => p.name === 'Sheet project')?.id).toBe(first.id);
    expect(updated.tasks.filter((t) => t.projectId === first.id).map((t) => t.title)).toEqual(['After']);
    const result = await repo.importProjects({
      supervisorId: 'u2',
      sourceName: 'other',
      syncSheets: true,
      projects: [{ name: 'Sheet project', sourceSheetUrl: 'different', tasks: [task] }],
    });
    expect(result.skippedProjectNames).toEqual(['Sheet project']);
    expect((await repo.loadAll()).tasks.filter((t) => t.projectId === first.id).map((t) => t.title)).toEqual([
      'After',
    ]);
  });

  it('keeps local metadata and surviving dependencies as unique Sheet rows change order and values', async () => {
    const repo = new LocalStorageRepository();
    await refresh(repo, sheetRow('Design'), sheetRow('Removed'), { ...sheetRow('Ship'), ownerName: 'Old' });
    const original = await repo.loadAll();
    const project = original.projects.find((p) => p.name === 'Linked')!;
    const [design, removed, ship] = original.tasks.filter((task) => task.projectId === project.id);
    localStorage.setItem(
      STORAGE_KEYS.projects,
      JSON.stringify(original.projects.map((p) => p.id === project.id ? { ...p, archived: true } : p)),
    );
    const extras = {
      estimate: 4,
      checklist: [{ id: 'a', title: 'Test', done: true }],
      customFields: [{ name: 'Code', value: '123' }],
      priority: 'urgent' as const,
    };
    const saved = await repo.updateTask(ship.id, {
      ...extras,
      dependsOn: [removed.id, design.id],
      kanbanPlacement: { anchorId: design.id, edge: 'before' },
    });
    await repo.addComment(ship.id, 'u2', 'Local comment');
    const changed = {
      ...sheetRow(' SHIP '),
      status: 'review' as const,
      dueDate: '2026-12-02',
      description: 'Change',
      feature: 'Checkout',
      assigneeId: 'u4',
      collaboratorIds: ['u3'],
    };
    await refresh(repo, changed, sheetRow('Design'));
    const updated = await repo.loadAll();
    expect(updated.projects.find((p) => p.id === project.id)).not.toHaveProperty('archived');
    const tasks = updated.tasks.filter((task) => task.projectId === project.id);
    expect(tasks.map((task) => task.id)).toEqual([ship.id, design.id]);
    expect(tasks[0]).toMatchObject({
      ...changed,
      ...extras,
      title: 'SHIP',
      dependsOn: [design.id],
      comments: [{ text: 'Local comment' }],
    });
    expect(tasks[0].sheetOwner).toBeUndefined();
    expect(tasks[0].kanbanOrder).toBeUndefined();
    expect(tasks[0].history?.slice(0, -1)).toEqual(saved.history);
    expect(tasks[0].history?.slice(-1)[0].changes).toContain('status');
    await refresh(repo, changed, sheetRow('Design'));
    expect((await repo.loadAll()).tasks.find((t) => t.id === ship.id)?.history).toEqual(tasks[0].history);
  });

  it('does not transfer IDs or private local data when old or incoming Sheet titles repeat', async () => {
    const repo = new LocalStorageRepository();
    const read = async () => (await repo.loadAll()).tasks.filter((task) => task.module === 'Payments');
    await refresh(repo, sheetRow('Ship'));
    const [single] = await read();
    await repo.updateTask(single.id, { estimate: 8 });
    await refresh(repo, sheetRow('Ship'), sheetRow(' SHIP '));
    const duplicates = await read();
    expect(duplicates).toHaveLength(2);
    expect(duplicates.every((task) => task.id !== single.id && !task.estimate)).toBe(true);
    for (const task of duplicates) await repo.updateTask(task.id, { estimate: 5 });
    await refresh(repo, sheetRow('Ship'));
    const [newSingle] = await read();
    expect(duplicates.map((task) => task.id)).not.toContain(newSingle.id);
    expect(newSingle.estimate).toBeUndefined();
  });

  it('blocks recurrence writes and legacy automatic follow-ups in linked projects', async () => {
    const repo = new LocalStorageRepository();
    await refresh(repo, sheetRow('Ship'));
    const snapshot = await repo.loadAll();
    const task = snapshot.tasks.find((item) => item.title === 'Ship')!;
    await expect(repo.createTask({ ...task, title: 'New', recurrence: 'weekly' })).rejects.toThrow(/Sheets/);
    await expect(repo.updateTask(task.id, { recurrence: 'daily' })).rejects.toThrow(/Sheets/);
    task.recurrence = 'daily';
    localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(snapshot.tasks));
    expect((await repo.updateTask(task.id, { status: 'completed' })).recurrence).toBeUndefined();
    expect((await repo.loadAll()).tasks.some((item) => item.previousOccurrence === task.id)).toBe(false);
  });

  it('keeps submission and return feedback with each status change', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const snap = await repo.loadAll();
    const task = snap.tasks.find((item) => item.status === 'in_progress')!;
    await repo.submitTask(task.id, task.assigneeId, 'ส่งงานเพื่อตรวจสอบ\nผลงาน', 'data:image/png;base64,abc');
    await expect(repo.returnTask(task.id, 'u2', '  ')).rejects.toThrow();
    await repo.returnTask(task.id, 'u2', 'แก้ไขภาพ', 'data:image/png;base64,feedback');
    const saved = (await repo.loadAll()).tasks.find((item) => item.id === task.id)!;
    expect(saved.status).toBe('in_progress');
    expect(saved.comments.slice(-2)).toMatchObject([
      { image: 'data:image/png;base64,abc' },
      { text: 'ส่งกลับแก้ไข\nแก้ไขภาพ', userId: 'u2', image: 'data:image/png;base64,feedback' },
    ]);
  });

  it('adds imported collaborators to the project and avoids duplicate or invalid assignments', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();
    await repo.importProjects({
      supervisorId: 'u2',
      sourceName: 'test.xlsx',
      projects: [
        {
          name: 'Multiple owners',
          tasks: [
            {
              title: 'Task',
              feature: '',
              description: '',
              assigneeId: 'u3',
              collaboratorIds: ['u4', 'u4', 'u3', 'invalid'],
              status: 'todo',
              startDate: '2026-11-01',
              dueDate: '2026-11-02',
            },
          ],
        },
      ],
    });
    const snapshot = await repo.loadAll();
    const project = snapshot.projects.find((item) => item.name === 'Multiple owners')!;
    expect(project.memberIds).toEqual(['u2', 'u3', 'u4']);
    expect(snapshot.tasks.find((task) => task.projectId === project.id)).toMatchObject({
      assigneeId: 'u3',
      collaboratorIds: ['u4'],
    });
  });

  it('saves a user Excel alias and assigns imported tasks to the selected owner', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();
    await repo.updateExcelAlias('u3', '  Nest  ');
    await repo.importProjects({
      supervisorId: 'u2',
      sourceName: 'test.xlsx',
      projects: [
        {
          name: 'Imported owner test',
          tasks: [
            {
              title: 'Task',
              module: 'Module',
              feature: '',
              description: '',
              ownerName: 'Nest',
              assigneeId: 'u3',
              status: 'todo',
              startDate: '2026-11-01',
              dueDate: '2026-11-02',
            },
          ],
        },
      ],
    });
    const snapshot = await repo.loadAll();
    const project = snapshot.projects.find((item) => item.name === 'Imported owner test')!;
    expect(snapshot.users.find((user) => user.id === 'u3')?.excelAlias).toBe('Nest');
    expect(project.memberIds).toContain('u3');
    expect(snapshot.tasks.find((task) => task.projectId === project.id)?.assigneeId).toBe('u3');
  });

  it('keeps milestone dates covering linked tasks as dates and links change', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();
    const input = {
      projectId: 'p1',
      module: 'Date range module',
      feature: '',
      description: '',
      assigneeId: 'u2',
      priority: 'medium' as const,
    };
    const first = await repo.createTask({
      ...input,
      title: 'First',
      startDate: '2026-11-05',
      dueDate: '2026-11-10',
    });
    const second = await repo.createTask({
      ...input,
      title: 'Second',
      startDate: '2026-11-01',
      dueDate: '2026-11-15',
    });
    expect(second.milestoneId).toBe(first.milestoneId);
    const range = async () => (await repo.loadAll()).milestones.find((m) => m.id === first.milestoneId);
    expect(await range()).toMatchObject({ startDate: '2026-11-01', endDate: '2026-11-15' });
    await repo.updateTask(second.id, { startDate: '2026-11-06', dueDate: '2026-11-12' });
    expect(await range()).toMatchObject({ startDate: '2026-11-05', endDate: '2026-11-12' });
    await repo.deleteTask(second.id);
    expect(await range()).toMatchObject({ startDate: '2026-11-05', endDate: '2026-11-10' });
  });

  it('seeds 4 Thai users, 3 member-scoped projects, and 12 dynamic-date tasks anchored around today', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const snap = await repo.loadAll();

    expect(snap.users).toHaveLength(4);
    expect(snap.users.map((u) => u.role)).toEqual(['admin', 'supervisor', 'staff', 'staff']);
    expect(snap.projects).toHaveLength(3);
    expect(snap.tasks).toHaveLength(12);

    // Distinct member sets: Project 3 excludes supervisor u2
    const p3 = snap.projects.find((p) => p.id === 'p3');
    expect(p3?.memberIds).not.toContain('u2');
    expect(p3?.supervisorId).not.toBe('u2');

    // Dynamic dates yield active overdue, review, in_progress, and completed tasks
    expect(snap.tasks.some((t) => isTaskOverdue(t, '2026-11-20'))).toBe(true);
    expect(snap.tasks.some((t) => t.status === 'review')).toBe(true);
    expect(snap.tasks.some((t) => t.status === 'in_progress')).toBe(true);
    expect(snap.tasks.some((t) => t.status === 'completed')).toBe(true);
  });

  it('falls back cleanly to seed data when localStorage contains malformed JSON or non-array data (Review Focus #1)', async () => {
    localStorage.setItem(STORAGE_KEYS.users, '{broken');
    localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify({ not: 'an array' }));
    localStorage.setItem(STORAGE_KEYS.tasks, 'null');

    const repo = new LocalStorageRepository(() => '2026-11-20');
    const snap = await repo.loadAll();

    expect(snap.users).toHaveLength(4);
    expect(snap.projects).toHaveLength(3);
    expect(snap.tasks).toHaveLength(12);
  });

  it('always includes supervisorId in memberIds without duplicates on createProject', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();

    const created = await repo.createProject({
      name: 'ERP คลังสินค้า',
      description: 'จัดการสต็อก',
      color: '#4f46e5',
      supervisorId: 'u2',
      memberIds: ['u3', 'u3'],
    });

    expect(created.memberIds).toEqual(['u2', 'u3']);
  });

  it('keeps supervisor in memberIds and reassigns removed members tasks to supervisor (Review Focus #4)', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const initial = await repo.loadAll();
    const p1TasksOwnedByU3 = initial.tasks.filter((t) => t.projectId === 'p1' && t.assigneeId === 'u3');
    expect(p1TasksOwnedByU3.length).toBeGreaterThan(0);

    // Attempt to remove both supervisor u2 and staff u3
    const result = await repo.updateProjectMembers('p1', ['u4']);
    expect(result.project.memberIds).toContain('u2');
    expect(result.project.memberIds).not.toContain('u3');
    expect(result.reassignedTaskCount).toBe(p1TasksOwnedByU3.length);

    const after = await repo.loadAll();
    expect(after.tasks.filter((t) => t.projectId === 'p1' && t.assigneeId === 'u3')).toHaveLength(0);
    for (const moved of p1TasksOwnedByU3) {
      const updated = after.tasks.find((t) => t.id === moved.id);
      expect(updated?.assigneeId).toBe('u2');
    }
  });

  it('atomically transfers supervised projects to acting Admin on demotion and keeps demoted user in memberIds (Review Focus #4)', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();

    // Self-demotion blocked
    await expect(repo.updateUserRole('u1', 'staff', 'u1')).rejects.toThrow();

    const res = await repo.updateUserRole('u2', 'staff', 'u1');
    expect(res.user.role).toBe('staff');
    expect(res.transferredProjectIds).toEqual(['p1', 'p2']);

    const after = await repo.loadAll();
    for (const pid of ['p1', 'p2']) {
      const proj = after.projects.find((p) => p.id === pid)!;
      expect(proj.supervisorId).toBe('u1');
      expect(proj.memberIds).toContain('u1');
      expect(proj.memberIds).toContain('u2');
      expect(new Set(proj.memberIds).size).toBe(proj.memberIds.length);
    }
  });

  it('cascades user deletion cleanly across supervised projects, memberIds, and assigned tasks (Review Focus #4)', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();

    // Self-delete blocked
    await expect(repo.deleteUser('u1', 'u1')).rejects.toThrow();

    const res = await repo.deleteUser('u2', 'u1');
    expect(res.transferredProjectIds).toEqual(['p1', 'p2']);

    const after = await repo.loadAll();
    expect(after.users.some((u) => u.id === 'u2')).toBe(false);
    expect(after.projects.every((p) => p.supervisorId !== 'u2' && !p.memberIds.includes('u2'))).toBe(true);
    expect(after.tasks.every((t) => t.assigneeId !== 'u2')).toBe(true);
  });

  it('falls back to seed data when stored arrays contain null or partial malformed records (Important #2 / Review Focus #1)', async () => {
    localStorage.setItem(STORAGE_KEYS.users, JSON.stringify([null, { id: 'u1' }]));
    localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify([{ id: 'p1', name: 'Broken' }]));
    localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify([{ id: 't1', title: 'Missing dates' }]));

    const repo = new LocalStorageRepository(() => '2026-11-20');
    const snap = await repo.loadAll();

    expect(snap.users).toHaveLength(4);
    expect(snap.users.every((u) => typeof u.email === 'string' && typeof u.role === 'string')).toBe(true);
    expect(snap.projects.every((p) => Array.isArray(p.memberIds))).toBe(true);
    expect(snap.tasks.every((t) => Array.isArray(t.comments) && Boolean(t.startDate && t.dueDate))).toBe(
      true,
    );
  });

  it('updateProject reassigns tasks of removed members and addComment appends comments (Important #8)', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();

    await repo.updateProject('p1', { memberIds: ['u2', 'u4'] });
    const afterProject = await repo.loadAll();
    expect(afterProject.tasks.filter((t) => t.projectId === 'p1' && t.assigneeId === 'u3')).toHaveLength(0);

    const commented = await repo.addComment('t104', 'u2', 'ตรวจแล้วผ่านครับ');
    expect(commented.comments.some((c) => c.text === 'ตรวจแล้วผ่านครับ' && c.userId === 'u2')).toBe(true);
  });

  it('syncs linked milestone progress when a task is completed or reopened', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const created = await repo.createTask({
      projectId: 'p1',
      title: 'งานที่ผูกกับ Phase',
      description: '',
      assigneeId: 'u3',
      collaboratorIds: [],
      priority: 'medium',
      startDate: '2026-11-20',
      dueDate: '2026-11-30',
    });

    await repo.updateTask(created.id, { status: 'completed' });
    let snapshot = await repo.loadAll();
    expect(snapshot.milestones.find((milestone) => milestone.id === created.milestoneId)?.progress).toBe(100);

    await repo.updateTask(created.id, { status: 'in_progress' });
    snapshot = await repo.loadAll();
    expect(snapshot.milestones.find((milestone) => milestone.id === created.milestoneId)?.progress).toBe(0);
  });

  it('calculates progress from every task in the same phase', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const first = await repo.createTask({
      projectId: 'p1',
      title: 'งานแรกใน Phase',
      description: '',
      assigneeId: 'u3',
      collaboratorIds: [],
      priority: 'medium',
      startDate: '2026-11-20',
      dueDate: '2026-11-30',
    });
    const second = await repo.createTask({
      projectId: 'p1',
      title: 'งานที่สองใน Phase',
      description: '',
      assigneeId: 'u3',
      collaboratorIds: [],
      priority: 'medium',
      startDate: '2026-11-20',
      dueDate: '2026-11-30',
    });

    await repo.updateMilestone(first.milestoneId!, { phase: 1 });
    await repo.updateMilestone(second.milestoneId!, { phase: 1 });
    await repo.updateTask(first.id, { status: 'completed' });

    let snapshot = await repo.loadAll();
    expect(snapshot.milestones.find((milestone) => milestone.id === first.milestoneId)?.progress).toBe(50);
    expect(snapshot.milestones.find((milestone) => milestone.id === second.milestoneId)?.progress).toBe(50);

    await repo.updateTask(second.id, { status: 'completed' });
    snapshot = await repo.loadAll();
    expect(snapshot.milestones.find((milestone) => milestone.id === first.milestoneId)?.progress).toBe(100);
    expect(snapshot.milestones.find((milestone) => milestone.id === second.milestoneId)?.progress).toBe(100);
  });

  it('imports projects and tasks atomically and skips duplicate project names', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const result = await repo.importProjects({
      supervisorId: 'u2',
      sourceName: 'work-plan.xlsx',
      projects: [
        {
          name: 'โปรเจคนำเข้า',
          tasks: [
            {
              title: 'Module A',
              feature: 'Feature A',
              description: 'รายละเอียดงาน',
              status: 'completed',
              startDate: '2026-11-01',
              dueDate: '2026-11-10',
            },
          ],
        },
        { name: 'ปรับปรุงระบบ Mobile Banking 3.0', tasks: [] },
      ],
    });

    expect(result).toMatchObject({ projectCount: 1, taskCount: 1 });
    expect(result.skippedProjectNames).toContain('ปรับปรุงระบบ Mobile Banking 3.0');
    const snapshot = await repo.loadAll();
    const project = snapshot.projects.find((item) => item.name === 'โปรเจคนำเข้า');
    const task = snapshot.tasks.find((item) => item.projectId === project?.id);
    expect(project).toMatchObject({ supervisorId: 'u2', description: 'นำเข้าจาก Excel: work-plan.xlsx' });
    expect(task).toMatchObject({
      title: 'Module A',
      feature: 'Feature A',
      description: 'รายละเอียดงาน',
      status: 'completed',
    });
    expect(snapshot.milestones.find((item) => item.id === task?.milestoneId)?.progress).toBe(100);
  });

  it('allows duplicate task names but reuses one milestone in the roadmap', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const created = await repo.createTask({
      projectId: 'p1',
      title: 'งานชื่อไม่ซ้ำ',
      feature: '',
      description: '',
      assigneeId: 'u3',
      collaboratorIds: [],
      priority: 'medium',
      startDate: '2026-11-20',
      dueDate: '2026-11-30',
    });
    const duplicate = await repo.createTask({
      projectId: 'p1',
      title: '  งานชื่อไม่ซ้ำ  ',
      feature: '',
      description: 'รายการซ้ำ',
      assigneeId: 'u3',
      collaboratorIds: [],
      priority: 'medium',
      startDate: '2026-11-20',
      dueDate: '2026-11-30',
    });
    expect(duplicate.milestoneId).toBe(created.milestoneId);
    await expect(
      repo.createMilestone({
        projectId: 'p1',
        title: 'งานชื่อไม่ซ้ำ',
        ownerId: 'u3',
        startDate: '2026-11-20',
        endDate: '2026-11-30',
        progress: 0,
      }),
    ).rejects.toThrow('มี Milestone ชื่อนี้');
    const snapshot = await repo.loadAll();
    expect(snapshot.tasks.filter((task) => task.title.trim() === 'งานชื่อไม่ซ้ำ')).toHaveLength(2);
    expect(snapshot.milestones.filter((milestone) => milestone.title === 'งานชื่อไม่ซ้ำ')).toHaveLength(1);

    await repo.deleteTask(created.id);
    const afterDelete = await repo.loadAll();
    expect(afterDelete.tasks.some((task) => task.id === duplicate.id)).toBe(true);
    expect(afterDelete.milestones.some((milestone) => milestone.id === duplicate.milestoneId)).toBe(true);
  });

  it('createUser keeps given id and passwordHash', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await repo.loadAll();
    const user = await repo.createUser({
      id: 'USR-0001',
      name: 'Som',
      email: 'Som@Example.com',
      role: 'staff',
      passwordHash: 'scrypt$aa$bb',
    });
    expect(user.id).toBe('USR-0001');
    expect(user.passwordHash).toBe('scrypt$aa$bb');
    expect(user.password).toBeUndefined();
    expect(user.email).toBe('som@example.com');
  });

  it('createUser throws on a duplicate id', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const snap = await repo.loadAll();
    await expect(
      repo.createUser({
        id: snap.users[0].id,
        name: 'Dup',
        email: 'dup@example.com',
        role: 'staff',
        passwordHash: 'x',
      }),
    ).rejects.toThrow();
  });
});
