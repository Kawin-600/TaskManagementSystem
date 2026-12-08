import type { WorkspaceRepository } from './workspaceRepository';

const connectionError = 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาเริ่ม MongoDB และเปิดแอปด้วย npm run dev หรือ docker compose up แล้วเข้า http://localhost:3000';

export const mongoRepository = new Proxy({} as WorkspaceRepository, {
  get(_target, method: string) {
    return async (...args: unknown[]) => {
      let response: Response;
      try {
        response = await fetch(`/api/workspace/${encodeURIComponent(method)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ args }),
        });
      } catch {
        throw new Error(connectionError);
      }
      let body: { error?: string; result?: unknown };
      try {
        body = await response.json();
        if (!body || typeof body !== 'object' || (!('result' in body) && !('error' in body))) throw new Error();
      } catch {
        throw new Error(connectionError);
      }
      if (!response.ok) throw new Error(body.error || connectionError);
      return body.result;
    };
  },
});
