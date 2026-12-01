import express from 'express';
import { MongoClient } from 'mongodb';
import { LocalStorageRepository } from '../src/services/workspaceRepository';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { deepseekAssistant } from './deepseekAssistant';
import { taskNotifications } from './taskNotifications';
import { oneDriveImport } from './oneDriveImport';
import type { Plugin } from 'vite';
import { MongoWorkspaceStore } from './mongoWorkspaceStore';
import { canCreateTaskInProject, getAssignableMembers } from '../src/domain/rbac';
import type { CreateTaskInput, Project, User } from '../src/types/models';

const app = express();
const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017');
await client.connect();
const store = new MongoWorkspaceStore(client.db(process.env.MONGODB_DB || 'taskflow'));
await store.initialize();
const keys = [STORAGE_KEYS.users, STORAGE_KEYS.projects, STORAGE_KEYS.tasks, STORAGE_KEYS.milestones];
const methods = new Set(['loadAll', 'updateExcelAlias', 'createProject', 'updateProject', 'updateProjectMembers', 'deleteProject', 'importProjects', 'createTask', 'updateTask', 'deleteTask', 'addComment', 'submitTask', 'returnTask', 'saveCollaboratorDetail', 'createMilestone', 'updateMilestone', 'deleteMilestone', 'createUser', 'updateUserRole', 'deleteUser', 'resetSampleData']);
let queue = Promise.resolve();
function runWorkspaceOperation(method: string, args: unknown[], validate?: (saved: Record<string, unknown>) => void): Promise<unknown> {
  const work = queue.then(async () => {
    const saved = await store.load();
    validate?.(saved);
    const values = new Map(Object.entries(saved).map(([key, value]) => [key, JSON.stringify(value)]));
    // The existing domain repository uses the Storage interface; each request gets
    // an isolated in-memory copy, committed only after the operation succeeds.
    globalThis.localStorage = {
      get length() { return values.size; },
      clear: () => values.clear(),
      getItem: (key) => values.get(key) ?? null,
      key: (index) => Array.from(values.keys())[index] ?? null,
      removeItem: (key) => { values.delete(key); },
      setItem: (key, value) => { values.set(key, String(value)); },
    };
    const repository = new LocalStorageRepository();
    const operation = (repository as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[method];
    const result = await operation.apply(repository, args);
    const persisted = Object.fromEntries(keys.flatMap((key) => values.has(key) ? [[key, JSON.parse(values.get(key)!)]] : []));
    if (JSON.stringify(persisted) !== JSON.stringify(saved)) await store.save(persisted);
    return result;
  });
  queue = work.then(() => undefined, () => undefined);
  return work;
}
app.post('/api/workspace/:method', express.json({ limit: '25mb' }), (req, res) => {
  const method = req.params.method;
  if (!methods.has(method) || !Array.isArray(req.body?.args)) { res.status(400).json({ error: 'Invalid request' }); return; }
  void runWorkspaceOperation(method, req.body.args).then(result => res.json({ result: result ?? null })).catch((error: unknown) => {
    console.error('Workspace request failed:', error);
    if (!res.headersSent) res.status(500).json({ error: error instanceof Error ? error.message : 'Database error' });
  });
});

// Reuse the existing Node middleware for integrations in both development and Docker.
for (const plugin of [oneDriveImport(), deepseekAssistant(process.env.DEEPSEEK_API_KEY, { dockerLocal: process.env.TASKFLOW_DOCKER_LOCAL === '1' }), taskNotifications(process.env, async () => {
  const saved = await store.load();
  return Array.isArray(saved[STORAGE_KEYS.tasks]) ? saved[STORAGE_KEYS.tasks] : [];
}, {
  async options(userId) {
    const saved = await store.load();
    const users = (saved[STORAGE_KEYS.users] || []) as User[];
    const user = users.find(item => item.id === userId);
    return user ? ((saved[STORAGE_KEYS.projects] || []) as Project[]).filter(project => canCreateTaskInProject(user, project)).map(project => ({ id: project.id, name: project.name, assignees: getAssignableMembers(user, project, users).map(member => ({ id: member.id, name: member.name })) })) : [];
  },
  async create(userId, input: CreateTaskInput) {
    await runWorkspaceOperation('createTask', [input], saved => {
      const users = (saved[STORAGE_KEYS.users] || []) as User[];
      const user = users.find(item => item.id === userId);
      const project = ((saved[STORAGE_KEYS.projects] || []) as Project[]).find(item => item.id === input.projectId);
      if (!user || !project || !canCreateTaskInProject(user, project) || !getAssignableMembers(user, project, users).some(member => member.id === input.assigneeId)) throw new Error('Permission changed');
    });
  },
})] as Plugin[]) {
  const hook = plugin.configureServer;
  if (typeof hook === 'function') hook({ middlewares: app } as never);
}
if (process.env.NODE_ENV === 'production' || process.argv.includes('--production')) {
  app.use(express.static('dist'));
  app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: 'dist' }));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT || 3000);
app.listen(port, '0.0.0.0', () => console.log(`TaskFlow listening on port ${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { void client.close().then(() => process.exit(0)); });



