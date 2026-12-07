import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../../state/AuthContext';
import type { AuthService } from '../../services/authService';
import type { User } from '../../types/models';
import { RegisterPage } from '../RegisterPage';

const user = { id: 'USR001', name: 'สมชาย', email: 'a@b.co', role: 'staff' } as User;

function setup(overrides: Partial<AuthService> = {}) {
  const service = {
    getSession: vi.fn().mockResolvedValue(null),
    login: vi.fn(),
    logout: vi.fn(),
    requestRegistration: vi.fn().mockResolvedValue(undefined),
    verifyRegistration: vi.fn().mockResolvedValue(user),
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
  fireEvent.change(screen.getByLabelText('รหัสผ่าน'), { target: { value: 'password1' } });
  fireEvent.change(screen.getByLabelText('ยืนยันรหัสผ่าน'), { target: { value: confirm } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'ขอรหัส OTP' }));
  });
}

describe('RegisterPage', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows otp step after submit', async () => {
    const service = setup();
    await fillAndSubmit();
    expect(service.requestRegistration).toHaveBeenCalledWith({
      email: 'a@b.co',
      name: 'สมชาย',
      password: 'password1',
    });
    expect(screen.getByLabelText('รหัส OTP')).toBeInTheDocument();
  });

  it('password mismatch blocks submit', async () => {
    const service = setup();
    await fillAndSubmit('different');
    expect(screen.getByText('รหัสผ่านไม่ตรงกัน')).toBeInTheDocument();
    expect(service.requestRegistration).not.toHaveBeenCalled();
  });

  it('resend disabled for 60s', async () => {
    setup();
    await fillAndSubmit();
    const resend = screen.getByRole('button', { name: /ส่งรหัสอีกครั้ง/ });
    expect(resend).toBeDisabled();
    await act(async () => {
      vi.advanceTimersByTime(59_000);
    });
    expect(screen.getByRole('button', { name: /ส่งรหัสอีกครั้ง/ })).toBeDisabled();
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByRole('button', { name: /ส่งรหัสอีกครั้ง/ })).toBeEnabled();
  });

  it('successful otp navigates home', async () => {
    const service = setup();
    await fillAndSubmit();
    fireEvent.change(screen.getByLabelText('รหัส OTP'), { target: { value: '123456' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'ยืนยันและสมัครสมาชิก' }));
    });
    expect(service.verifyRegistration).toHaveBeenCalledWith('a@b.co', '123456');
    expect(screen.getByText('home-page')).toBeInTheDocument();
  });
});
