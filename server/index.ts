import { preferIpv4 } from './network';
preferIpv4(); // before the server opens any connection
import express from 'express';
import { MongoClient } from 'mongodb';
import { resolve } from 'node:path';
import { createSheetRefresher, createWorkspaceQueue, respondWorkspace } from './workspaceQueue';
import { GroupChatLog } from './groupChatLog';
import { googleSheetsFromEnv } from './googleSheets';
import { createSheetTaskReader } from './sheetTaskReader';
import { aiConfigFromEnv } from './aiClient';
import { createSheetUpdateService, createSummaryAi } from './groupSheetUpdates';
import { createJsonWriter } from './jsonFileQueue';
import { createDailySheetSync } from './dailySheetSync';
import { aiAssistant } from './aiAssistant';
import { facebookAssistant } from './facebookAssistant';
import { taskNotifications } from './taskNotifications';
import { downloadSheetXlsx, oneDriveImport } from './oneDriveImport';
import type { Plugin } from 'vite';
import { MongoWorkspaceStore } from './mongoWorkspaceStore';
import { lineAssistant } from './lineAssistant';
import { authRouter } from './authRoutes';
import { runWorkspaceMethod } from './workspaceRpc';
import { createRegistration } from './registration';
import { createUserIdCounter } from './userIdCounter';
import { createEmailService, emailConfigFromEnv } from './emailService';
import { MongoInviteCodeStore } from './inviteCodeStore';
import { createInviteCodeService } from './inviteCodeService';
import { inviteRouter } from './inviteRoutes';
import { STORAGE_KEYS } from '../src/config/appConfig';
import type { User } from '../src/types/models';

const app = express();
const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017');
await client.connect();
const store = new MongoWorkspaceStore(client.db(process.env.MONGODB_DB || 'taskflow'));
await store.initialize();
const methods = new Set(['loadAll', 'updateExcelAlias', 'createProject', 'updateProject', 'updateProjectMembers', 'deleteProject', 'importProjects', 'createTask', 'updateTask', 'deleteTask', 'addComment', 'submitTask', 'returnTask', 'saveCollaboratorDetail', 'createMilestone', 'updateMilestone', 'deleteMilestone', 'createUser', 'updateUserRole', 'deleteUser', 'resetSampleData']);
const runWorkspace = createWorkspaceQueue(store);
const chatLog = new GroupChatLog(resolve('.taskflow-notifications/group-chat-log.json'), createJsonWriter(resolve('.taskflow-notifications')));
await chatLog.load();
const sheetRefresher = createSheetRefresher({ run: runWorkspace, download: downloadSheetXlsx });
// Every night from 00:00 Bangkok time, every project imported from a Google Sheet is replaced from its sheet.
const dailySheetSync = createDailySheetSync({
  loadWorkspace: () => store.load(), refresh: sheetRefresher,
  statePath: resolve('.taskflow-notifications/sheet-sync.json'), writeJson: createJsonWriter(resolve('.taskflow-notifications')),
});
setInterval(() => { void dailySheetSync.tick(); }, 60_000);
const googleSheets = googleSheetsFromEnv(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
// Group answers read the live sheet (cached 30 s); a confirmed bot write drops that sheet's cache.
const sheetReader = googleSheets ? createSheetTaskReader({ sheets: googleSheets }) : null;
const readSheetRows = sheetReader ? sheetReader.rows : undefined;
const sheetUpdates = createSheetUpdateService({
  sheets: googleSheets, ai: createSummaryAi(aiConfigFromEnv(process.env)),
  loadWorkspace: () => store.load(), refresh: sheetRefresher, log: chatLog, onSheetWritten: sheetReader?.forget,
});
// Open pages poll this and reload only when the saved data changed (bot sheet writes, nightly sync, other users).
app.get('/api/workspace-version', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json({ version: await store.version() }); } catch { res.status(500).json({ error: 'version_unavailable' }); }
});
// Email self-registration, invite ID generator, and server-side login.
const db = client.db(process.env.MONGODB_DB || 'taskflow');
const findUserByEmail = async (email: string): Promise<User | null> => {
  const loaded = await store.load();
  const users = (loaded[STORAGE_KEYS.users] ?? []) as User[];
  return users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) ?? null;
};
const isInviteCodeUsedByUser = async (code: string): Promise<boolean> => {
  const loaded = await store.load();
  const users = (loaded[STORAGE_KEYS.users] ?? []) as User[];
  const normalized = code.trim().toUpperCase();
  return users.some((u) => u.inviteCode?.toUpperCase() === normalized);
};
const emailService = createEmailService(emailConfigFromEnv(process.env));
const inviteStore = new MongoInviteCodeStore(db);
await inviteStore.initialize();
const inviteService = createInviteCodeService({
  store: inviteStore,
  emailService,
  findUserByEmail,
  isInviteCodeUsedByUser,
});
const requireInviteCode = String(process.env.REQUIRE_INVITE_CODE ?? '').trim().toLowerCase() === 'true';
const requireAdmin = async (userId: string): Promise<boolean> => {
  const loaded = await store.load();
  const users = (loaded[STORAGE_KEYS.users] ?? []) as User[];
  const user = users.find((u) => u.id === userId);
  return user?.role === 'admin';
};
app.use(inviteRouter({ inviteService, requireAdmin }));
app.use(authRouter({
  registration: createRegistration({
    findUserByEmail,
    insertUser: (input) => runWorkspace((repository) => repository.createUser(input)),
    nextUserId: createUserIdCounter(db),
    inviteService,
    requireInviteCode,
  }),
  findUserByEmail,
  updateUserPassword: (id, hash) => runWorkspace((repository) => repository.updateUserPasswordHash(id, hash)),
}));
app.post('/api/workspace/:method', express.json({ limit: '25mb' }), (req, res) => {
  const method = req.params.method;
  if (!methods.has(method) || !Array.isArray(req.body?.args)) { res.status(400).json({ error: 'Invalid request' }); return; }
  void respondWorkspace(runWorkspaceMethod(runWorkspace, method, req.body.args), res);
});

// Reuse the existing Node middleware for integrations in both development and Docker.
for (const plugin of [lineAssistant(process.env, { loadWorkspace: () => store.load(), sheetUpdates, readSheetRows }), facebookAssistant(process.env, { loadWorkspace: () => store.load() }), oneDriveImport(), aiAssistant(aiConfigFromEnv(process.env), { dockerLocal: process.env.TASKFLOW_DOCKER_LOCAL === '1' }), taskNotifications(process.env, { groupAssistant: true, loadWorkspace: () => store.load(), sheetUpdates, readSheetRows })] as Plugin[]) {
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
