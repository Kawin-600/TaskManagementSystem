import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LocalStorageRepository } from '../../services/workspaceRepository';
import { LocalAuthService } from '../../services/authService';
import { ToastProvider } from '../../state/ToastContext';
import { AuthProvider } from '../../state/AuthContext';
import { WorkspaceProvider } from '../../state/WorkspaceContext';
import { recordMove, replayMove } from '../../components/workspace/kanbanView';
import { ProjectWorkspacePage } from '../ProjectWorkspacePage';

async function mountBoard() {
  localStorage.clear();
  const repo = new LocalStorageRepository(() => '2026-11-20');
  const auth = new LocalAuthService(repo);
  await auth.loginAsDemoUser('u1');
  await repo.updateTask('t102', { module: 'API', checklist: [{ id: 'a', title: 'Docs', done: true }] });
  await repo.updateTask('t105', { module: 'api' });
  render(<MemoryRouter initialEntries={['/projects/p1']}>
    <ToastProvider><AuthProvider authService={auth}><WorkspaceProvider repository={repo}>
      <Routes><Route path="/projects/:projectId" element={
        <ProjectWorkspacePage onOpenCreateTask={vi.fn()} onOpenEditProject={vi.fn()}
          onOpenMembers={vi.fn()} onOpenTaskDetail={vi.fn()} />
      } /></Routes>
    </WorkspaceProvider></AuthProvider></ToastProvider>
  </MemoryRouter>);
  await screen.findByTestId('kanban-card-t102');
  return repo;
}

afterEach(() => { Reflect.deleteProperty(document, 'elementFromPoint'); });

it('groups module names once across statuses, keeps uncategorized cards, and switches detail and grouping', async () => {
  await mountBoard();
  const row = screen.getByRole('button', { name: /API เสร็จแล้ว 0\/2/i });
  expect(screen.getByText('ไม่ได้ระบุ Module')).toBeInTheDocument();
  fireEvent.click(row);
  expect(screen.queryByTestId('kanban-card-t102')).toBeNull();
  expect(screen.queryByTestId('kanban-card-t105')).toBeNull();
  expect(screen.getByTestId('kanban-card-t103')).toBeInTheDocument();
  fireEvent.click(row);
  fireEvent.change(screen.getByLabelText('จัดกลุ่ม Module'), { target: { value: 'columns' } });
  expect(screen.getAllByRole('button', { name: /API เสร็จแล้ว 0\/2/i })).toHaveLength(2);
  const card = within(screen.getByTestId('kanban-card-t102'));
  fireEvent.change(screen.getByLabelText('รายละเอียดการ์ด'), { target: { value: 'detailed' } });
  expect(card.getByText('1/1')).toBeInTheDocument();
  expect(card.getByText('ด่วนที่สุด')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('รายละเอียดการ์ด'), { target: { value: 'compact' } });
  expect(card.queryByText('ด่วนที่สุด')).toBeNull();
  expect(card.queryByText('1/1')).toBeNull();
});

it('drops into an empty lane cell without borrowing anchors from another status, then undoes and redoes', async () => {
  const repo = await mountBoard();
  const card = screen.getByTestId('kanban-card-t105');
  const cell = card.closest('[data-module]')!.querySelector('[data-column="completed"]')!;
  card.setPointerCapture = vi.fn();
  card.hasPointerCapture = () => false;
  document.elementFromPoint = () => cell;
  function point(type: string, x: number) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    fireEvent(card, event);
  }
  point('pointerdown', 0);
  point('pointermove', 100);
  expect(screen.getByTestId('kanban-card-t102')).not.toHaveAttribute('data-insert');
  point('pointerup', 100);
  const task = async () => (await repo.loadAll()).tasks.find(item => item.id === 't105');
  const undo = await screen.findByText('ย้อนการย้าย');
  expect(await task()).toMatchObject({ module: 'api', status: 'completed' });
  fireEvent.click(undo);
  const redo = await screen.findByText('ทำซ้ำการย้าย');
  expect((await task())?.status).toBe('todo');
  fireEvent.click(redo);
  await waitFor(async () => expect((await task())?.status).toBe('completed'));
});

it('keeps fullscreen and board settings open when Escape is handled by a picker', async () => {
  await mountBoard();
  fireEvent.click(screen.getByLabelText('บอร์ดเต็มจอ'));
  const priority = screen.getByLabelText('กรองความสำคัญ');
  fireEvent.keyDown(within(priority).getByRole('option', { name: 'สูง' }), { key: 'Escape' });
  expect(screen.getByLabelText('ออกจากโหมดเต็มจอ')).toBeVisible();
  fireEvent.keyDown(priority, { key: 'Escape' });
  expect(screen.getByLabelText('บอร์ดเต็มจอ')).toBeVisible();

  fireEvent.click(screen.getByLabelText('ตั้งค่าบอร์ด'));
  const dialog = screen.getByRole('dialog');
  fireEvent.keyDown(within(dialog).getByRole('option', { name: 'มาตรฐาน' }), { key: 'Escape' });
  expect(dialog).toBeVisible();
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('enforces the board limit before filtering and creates tasks directly in the selected status', async () => {
  const repo = await mountBoard();
  fireEvent.click(screen.getByLabelText('ตั้งค่าบอร์ด'));
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '2' } });
  fireEvent.click(screen.getByText('ดูบอร์ด'));
  expect(screen.getByLabelText('กรองผู้รับผิดชอบ')).toBeVisible();
  fireEvent.change(screen.getByLabelText('กรองความสำคัญ'), { target: { value: 'low' } });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByTestId('kanban-card-t102')).toBeNull();
  expect(screen.getByLabelText('เพิ่มงานด่วนในกำลังทำ')).toBeDisabled();
  fireEvent.contextMenu(screen.getByTestId('kanban-card-t105'));
  expect(screen.getByText('ย้ายไปกำลังทำ')).toBeDisabled();
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(screen.getByLabelText('เพิ่มงานด่วนในรอตรวจสอบ'));
  fireEvent.change(screen.getByLabelText('ชื่องาน'), { target: { value: 'New API' } });
  fireEvent.click(screen.getByText('บันทึกงาน'));
  await waitFor(async () => expect((await repo.loadAll()).tasks.find(task => task.title === 'New API'))
    .toMatchObject({ status: 'review', projectId: 'p1' }));
});

it('rejects undo after a changed status, module or permission and respects the return-for-revision flow', async () => {
  localStorage.clear();
  const { tasks, users, projects } = await new LocalStorageRepository(() => '2026-11-20').loadAll();
  const project = projects.find(item => item.id === 'p1')!;
  const user = users.find(item => item.id === 'u1')!;
  const task = tasks.find(item => item.id === 't105')!;
  const change = recordMove(tasks, task, { status: 'in_progress' });
  expect(replayMove(tasks, user, project, change, false)).toBeUndefined();
  task.status = 'in_progress';
  expect(replayMove(tasks, user, project, change, false)?.status).toBe('todo');
  expect(replayMove(tasks, { ...user, role: 'executive' }, project, change, false)).toBeUndefined();
  task.module = 'Different';
  expect(replayMove(tasks, user, project, change, false)).toBeUndefined();
  const review = recordMove(tasks, task, { status: 'review' });
  task.status = 'review';
  expect(replayMove(tasks, user, project, review, false)).toBeUndefined();
});
