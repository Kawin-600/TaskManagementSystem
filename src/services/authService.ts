import { ENABLE_DEMO_AUTH, STORAGE_KEYS } from '../config/appConfig';
import type { User } from '../types/models';
import { defaultRepository, type WorkspaceRepository } from './workspaceRepository';

export interface RegistrationInput {
  email: string;
  name: string;
  password: string;
}

const GENERIC_ERROR = 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';

async function postAuth(path: string, body: unknown): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(GENERIC_ERROR);
  }
  if (!res.ok) {
    let message = GENERIC_ERROR;
    try {
      const data: unknown = await res.json();
      if (typeof data === 'object' && data !== null && typeof (data as { error?: unknown }).error === 'string') {
        message = (data as { error: string }).error;
      }
    } catch {
      /* keep generic message */
    }
    throw new Error(message);
  }
  return res;
}

export interface AuthService {
  getSession(): Promise<User | null>;
  login(email: string, password: string): Promise<User>;
  requestRegistration(input: RegistrationInput): Promise<void>;
  verifyRegistration(email: string, otp: string): Promise<User>;
  loginAsDemoUser?(userId: string): Promise<User>;
  logout(): Promise<void>;
}

interface StoredSession {
  userId: string;
}

function readStoredSession(): StoredSession | null {
  const raw = localStorage.getItem(STORAGE_KEYS.session);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'userId' in parsed &&
      typeof (parsed as { userId: unknown }).userId === 'string'
    ) {
      return { userId: (parsed as { userId: string }).userId };
    }
    return null;
  } catch {
    return null;
  }
}

export class LocalAuthService implements AuthService {
  private readonly repository: WorkspaceRepository;

  constructor(repository: WorkspaceRepository = defaultRepository) {
    this.repository = repository;
  }

  async getSession(): Promise<User | null> {
    const session = readStoredSession();
    if (!session) return null;
    const { users } = await this.repository.loadAll();
    const user = users.find((u) => u.id === session.userId) ?? null;
    if (!user) {
      localStorage.removeItem(STORAGE_KEYS.session);
    }
    return user;
  }

  private async startSession(res: Response): Promise<User> {
    const data = (await res.json()) as { userId?: unknown };
    if (typeof data.userId !== 'string') throw new Error(GENERIC_ERROR);
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify({ userId: data.userId }));
    const { users } = await this.repository.loadAll();
    const user = users.find((u) => u.id === data.userId);
    if (!user) {
      localStorage.removeItem(STORAGE_KEYS.session);
      throw new Error(GENERIC_ERROR);
    }
    return user;
  }

  async login(email: string, password: string): Promise<User> {
    const res = await postAuth('/api/auth/login', { email: email.trim().toLowerCase(), password });
    return this.startSession(res);
  }

  async requestRegistration(input: RegistrationInput): Promise<void> {
    await postAuth('/api/auth/register/request', input);
  }

  async verifyRegistration(email: string, otp: string): Promise<User> {
    const res = await postAuth('/api/auth/register/verify', { email, otp });
    return this.startSession(res);
  }

  async loginAsDemoUser(userId: string): Promise<User> {
    if (!ENABLE_DEMO_AUTH) {
      throw new Error('โหมดทดลองเข้าใช้งานถูกปิดอยู่');
    }
    const { users } = await this.repository.loadAll();
    let match = users.find((u) => u.id === userId);
    if (!match && userId === 'demo-executive') {
      match = users.find((u) => u.role === 'executive');
      if (!match) {
        let email = 'executive@taskflow.local';
        let suffix = 1;
        while (users.some((user) => user.email.toLowerCase() === email)) {
          email = `executive${suffix}@taskflow.local`;
          suffix += 1;
        }
        match = await this.repository.createUser({
          name: 'ผู้บริหารตัวอย่าง',
          email,
          role: 'executive',
          password: '1234',
        });
      }
    }
    if (!match) {
      throw new Error('ไม่พบบัญชีตัวอย่างที่เลือก');
    }
    localStorage.setItem(STORAGE_KEYS.session, JSON.stringify({ userId: match.id }));
    return match;
  }

  async logout(): Promise<void> {
    localStorage.removeItem(STORAGE_KEYS.session);
  }
}

export const defaultAuthService = new LocalAuthService(defaultRepository);
