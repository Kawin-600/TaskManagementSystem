import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FacebookSettings } from '../FacebookSettings';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function stubApi(status: { configured: boolean; botConfigured: boolean; pending?: boolean }, connect?: Response, test = 'accepted') {
  const calls: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, body, headers: init.headers });
    if (body.action === 'connect') return connect ?? new Response(JSON.stringify({ url: 'https://m.me/teampage?ref=abc', code: 'K7P2QX' }));
    if (body.action === 'test') return new Response(JSON.stringify({ result: test }));
    if (body.action === 'clear') { status.configured = false; return new Response(JSON.stringify({ configured: false })); }
    return new Response(JSON.stringify({ pending: false, ...status }));
  }));
  return calls;
}

describe('FacebookSettings', () => {
  it('opens the m.me link for this user when connecting', async () => {
    const calls = stubApi({ configured: false, botConfigured: true });
    const tab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    render(<FacebookSettings userId="u1" />);
    expect(await screen.findByText('ยังไม่ได้เชื่อมต่อ Facebook Messenger')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'เชื่อมต่อ Facebook Messenger' }));
    await waitFor(() => expect(tab.location.href).toBe('https://m.me/teampage?ref=abc'));
    const connect = calls.find((c) => c.body.action === 'connect');
    expect(connect.url).toBe('/api/facebook/settings');
    expect(connect.body.userId).toBe('u1');
    expect(connect.headers['X-TaskFlow-Workspace']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('shows a QR code for the m.me link without opening a tab, and hides it once linked', async () => {
    const status = { configured: false, botConfigured: true };
    stubApi(status);
    const open = vi.spyOn(window, 'open');
    render(<FacebookSettings userId="u1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'สแกน QR Code' }));
    const qr = await screen.findByTitle('QR Code เชื่อมต่อ Facebook Messenger');
    expect(qr.closest('svg')).not.toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByText(/สแกน QR Code ด้วยมือถือ/)).toBeInTheDocument();
    expect(screen.getByText('K7P2QX')).toBeInTheDocument(); // the typed code, for when Messenger drops the link
    status.configured = true;
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('เชื่อมต่อ Facebook Messenger แล้ว'), { timeout: 5000 });
    expect(screen.queryByTitle('QR Code เชื่อมต่อ Facebook Messenger')).toBeNull();
  }, 10000);

  it('disables the QR button when the server is not set up', async () => {
    stubApi({ configured: false, botConfigured: false });
    render(<FacebookSettings userId="u1" />);
    await screen.findByText(/ผู้ดูแลต้องตั้งค่า Facebook/);
    expect(screen.getByRole('button', { name: 'สแกน QR Code' })).toBeDisabled();
  });

  it('has the same buttons as LINE once linked: another account, QR, test and disconnect', async () => {
    stubApi({ configured: true, botConfigured: true });
    render(<FacebookSettings userId="u1" />);
    expect(await screen.findByRole('button', { name: 'เชื่อมต่อบัญชีอื่น' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'สแกน QR Code' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'ยกเลิกการเชื่อมต่อ' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'ส่งข้อความทดสอบ' }));
    expect(await screen.findByText('ส่งข้อความทดสอบแล้ว ดูใน Messenger')).toBeInTheDocument();
  });

  it('explains a refused test message', async () => {
    stubApi({ configured: true, botConfigured: true }, undefined, 'failed');
    render(<FacebookSettings userId="u1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'ส่งข้อความทดสอบ' }));
    expect(await screen.findByText(/24 ชั่วโมง/)).toBeInTheDocument();
  });

  it('keeps the QR code up while linking another account is still pending', async () => {
    const status = { configured: true, botConfigured: true, pending: true };
    stubApi(status);
    render(<FacebookSettings userId="u1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'สแกน QR Code' }));
    expect(await screen.findByTitle('QR Code เชื่อมต่อ Facebook Messenger')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 3500));
    expect(screen.getByTitle('QR Code เชื่อมต่อ Facebook Messenger')).toBeInTheDocument();
    status.pending = false;
    await waitFor(() => expect(screen.queryByTitle('QR Code เชื่อมต่อ Facebook Messenger')).toBeNull(), { timeout: 5000 });
  }, 15000);

  it('shows a linked account and can disconnect it', async () => {
    stubApi({ configured: true, botConfigured: true });
    render(<FacebookSettings userId="u1" />);
    expect(await screen.findByText('เชื่อมต่อ Facebook Messenger แล้ว')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ยกเลิกการเชื่อมต่อ' }));
    expect(await screen.findByText('ยังไม่ได้เชื่อมต่อ Facebook Messenger')).toBeInTheDocument();
  });

  it('says FACEBOOK_PAGE_ID must be set when the server cannot find the page', async () => {
    stubApi({ configured: false, botConfigured: true }, new Response(JSON.stringify({ error: 'page_unknown' }), { status: 502 }));
    const tab = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    render(<FacebookSettings userId="u1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'เชื่อมต่อ Facebook Messenger' }));
    expect(await screen.findByText(/FACEBOOK_PAGE_ID/)).toBeInTheDocument();
    expect(tab.close).toHaveBeenCalled();
  });

  it('tells the user the server is not set up and disables connecting', async () => {
    stubApi({ configured: false, botConfigured: false });
    render(<FacebookSettings userId="u1" />);
    expect(await screen.findByText(/ผู้ดูแลต้องตั้งค่า Facebook/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'เชื่อมต่อ Facebook Messenger' })).toBeDisabled();
  });
});
