import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { assignImportedOwners, parseProjectExcel, splitOwnerNames } from '../excelProjectImport';

describe('parseProjectExcel', () => {
  it('splits multiple owners while preserving spaces in names and their order', () => {
    expect(splitOwnerNames('Alice Smith, Bob; Charlie / David\nEve')).toEqual(['Alice Smith', 'Bob', 'Charlie', 'David', 'Eve']);
    expect(splitOwnerNames('')).toEqual([]);
  });
  it('imports feature-only rows when Task is empty', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['ประเภท', 'Module', 'Feature', 'Task'],
      ['ลอยกระทง', 'เว็บแอปพลิเคชัน', 'ออกแบบเว็บ', ''],
      ['', '', 'ออกแบบกระทงกระดาษ', ''],
      ['', '', '', ''],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Tasks');
    const preview = await parseProjectExcel(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
    expect(preview.projects[0]).toMatchObject({ name: 'ลอยกระทง', tasks: [
      { title: 'ออกแบบเว็บ', feature: 'ออกแบบเว็บ', module: 'เว็บแอปพลิเคชัน' },
      { title: 'ออกแบบกระทงกระดาษ', feature: 'ออกแบบกระทงกระดาษ', module: 'เว็บแอปพลิเคชัน' },
    ] });
    expect(preview.rowCount).toBe(2);
  });
  it('assigns a merged Feature to every task it spans without filling unrelated blank cells', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['ประเภท', 'Module', 'Feature', 'Task'],
      ['Project', 'Module', 'Feature A', 'Task 1'],
      ['', '', '', 'Task 2'],
      ['', '', '', 'Task without feature'],
      ['', '', 'Feature B', 'Task 3'],
    ]);
    sheet['!merges'] = [{ s: { r: 1, c: 2 }, e: { r: 2, c: 2 } }];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Tasks');
    const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const preview = await parseProjectExcel(buffer);
    expect(preview.projects[0].tasks.map(({ feature, title }) => ({ feature, title }))).toEqual([
      { feature: 'Feature A', title: 'Task 1' },
      { feature: 'Feature A', title: 'Task 2' },
      { feature: '', title: 'Task without feature' },
      { feature: 'Feature B', title: 'Task 3' },
    ]);
  });
  it('maps category to project and fills down category/module for following rows', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['ประเภท', 'Module', 'Feature', 'Task', 'Status', 'Start', 'End'],
      ['โปรเจค A', 'Module A', 'Feature A', 'รายละเอียด 1', 'Done', new Date(2569, 6, 20), new Date(2569, 6, 25)],
      ['', '', 'Feature B', 'รายละเอียด 2', 'Doing', new Date(2026, 6, 21), new Date(2026, 6, 26)],
      ['โปรเจค B', 'Module B', '', 'รายละเอียด 3', 'Todo', '', ''],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Task-Work');
    const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const preview = await parseProjectExcel(buffer);

    expect(preview.projects).toHaveLength(2);
    expect(preview.projects[0]).toMatchObject({
      name: 'โปรเจค A',
      tasks: [
        { module: 'Module A', feature: 'Feature A', title: 'รายละเอียด 1', status: 'completed', startDate: '2026-07-20' },
        { module: 'Module A', feature: 'Feature B', title: 'รายละเอียด 2', status: 'in_progress' },
      ],
    });
    expect(preview.rowCount).toBe(3);
    expect(preview.projects[1]).toMatchObject({
      name: 'โปรเจค B',
      tasks: [{ module: 'Module B', feature: '', title: 'รายละเอียด 3', status: 'todo' }],
    });
  });

  it('reads a two-digit Buddhist year that Sheets took as 19xx as that BE year', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['ประเภท', 'Module', 'Feature', 'Task', 'Status', 'Start', 'End'],
      ['โปรเจค A', 'Module A', '', 'รื้อถอน', 'Todo', new Date(1969, 10, 25), new Date(1969, 10, 26)],
    ]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Task-Work');
    const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const preview = await parseProjectExcel(buffer);
    expect(preview.projects[0].tasks[0]).toMatchObject({ startDate: '2026-11-25', dueDate: '2026-11-26' });
  });

  it('rejects sheets without the required headers', async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['ชื่อ', 'งาน']]), 'Sheet1');
    const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    await expect(parseProjectExcel(buffer)).rejects.toThrow('ประเภท, Module และ Task');
  });
});

describe('assignImportedOwners', () => {
  const user = (id: string, excelAlias: string) => ({ id, name: id, excelAlias, email: '', role: 'staff' as const, avatar: '', color: '' });
  const task = (ownerName: string) => ({ title: 't', ownerName, feature: '', description: '', status: 'todo' as const, startDate: '2026-01-01', dueDate: '2026-01-02' });

  it('maps the first owner to assignee and the rest to collaborators by alias', () => {
    const [result] = assignImportedOwners([task('Nest, New')], [user('u1', 'nest'), user('u2', 'New')], 'fallback');
    expect(result.assigneeId).toBe('u1');
    expect(result.collaboratorIds).toEqual(['u2']);
  });
  it('falls back for unknown or ambiguous aliases and for no owner', () => {
    const users = [user('u1', 'dup'), user('u2', 'DUP')];
    const [a, b] = assignImportedOwners([task('dup, nobody'), task('')], users, 'fallback');
    expect(a).toMatchObject({ assigneeId: 'fallback', collaboratorIds: ['fallback'] });
    expect(b).toMatchObject({ assigneeId: 'fallback', collaboratorIds: [] });
  });
});
