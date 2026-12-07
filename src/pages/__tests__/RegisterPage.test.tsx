import { describe, it, expect, vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../state/AuthContext';
import type { AuthService } from '../../services/authService';
import type { User } from '../../types/models';
import { RegisterPage } from '../RegisterPage';

const user = { id: 'USR-0001', name: 'สมชาย', email: 'a@b.co', role: 'staff' } as User;

function setup(overrides: Partial<AuthService> = {}) {
  const service = {
    getSession: vi.fn().mockResolvedValue(null),
    login: vi.fn(),
    logout: vi.fn(),
    register: vi.fn().mockResolvedValue(user),
    ...overrides,
  } as unknown as AuthService;
  render(
    <MemoryRouter initialEntries={['/register']}>
      <AuthProvider authService={service}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/" element={<div>home-page</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  return service;
}

async function fillAndSubmit(confirm = 'password1') {
  await act(async () => {});
  fireEvent.change(screen.getByLabelText('ชื่อ'), { target: { value: 'สมชาย' } });
  fireEvent.change(screen.getByLabelText('อีเมล'), { target: { value: 'a@b.co' } });
  fireEvent.change(screen.getByLabelText(/^รหัสผ่าน/), { target: { value: 'password1' } });
  fireEvent.change(screen.getByLabelText('ยืนยันรหัสผ่าน'), { target: { value: confirm } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'สมัครสมาชิก' }));
  });
}

describe('RegisterPage', () => {
  it('registers and navigates home', async () => {
    const service = setup();
    await fillAndSubmit();
    expect(service.register).toHaveBeenCalledWith({ email: 'a@b.co', name: 'สมชาย', password: 'password1' });
    expect(screen.getByText('home-page')).toBeInTheDocument();
  });

  it('password mismatch blocks submit', async () => {
    const service = setup();
    await fillAndSubmit('different');
    expect(screen.getByText('รหัสผ่านไม่ตรงกัน')).toBeInTheDocument();
    expect(service.register).not.toHaveBeenCalled();
  });

  it('shows the server error and stays on the page', async () => {
    setup({ register: vi.fn().mockRejectedValue(new Error('อีเมลนี้มีอยู่ในระบบแล้ว')) });
    await fillAndSubmit();
    expect(screen.getByRole('alert')).toHaveTextContent('อีเมลนี้มีอยู่ในระบบแล้ว');
    expect(screen.queryByText('home-page')).not.toBeInTheDocument();
  });
});
