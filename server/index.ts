import express from 'express';
import { MongoClient } from 'mongodb';
import { resolve } from 'node:path';
import { createSheetRefresher, createWorkspaceQueue } from './workspaceQueue';
import { GroupChatLog } from './groupChatLog';
import { createGoogleSheets } from './googleSheets';
import { createSheetUpdateService, createSummaryAi } from './groupSheetUpdates';
import { createJsonWriter } from './jsonFileQueue';
import { deepseekAssistant } from './deepseekAssistant';
import { taskNotifications } from './taskNotifications';
import { downloadSheetXlsx, oneDriveImport } from './oneDriveImport';
import type { Plugin } from 'vite';
import { MongoWorkspaceStore } from './mongoWorkspaceStore';
import { lineAssistant } from './lineAssistant';

const app = express();
const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017');
await client.connect();
const store = new MongoWorkspaceStore(client.db(process.env.MONGODB_DB || 'taskflow'));
await store.initialize();
const methods = new Set(['loadAll', 'updateExcelAlias', 'createProject', 'updateProject', 'updateProjectMembers', 'deleteProject', 'importProjects', 'createTask', 'updateTask', 'deleteTask', 'addComment', 'submitTask', 'returnTask', 'saveCollaboratorDetail', 'createMilestone', 'updateMilestone', 'deleteMilestone', 'createUser', 'updateUserRole', 'deleteUser', 'resetSampleData']);
const runWorkspace = createWorkspaceQueue(store);
const chatLog = new GroupChatLog(resolve('.taskflow-notifications/group-chat-log.json'), createJsonWriter(resolve('.taskflow-notifications')));
await chatLog.load();
const sheetUpdates = createSheetUpdateService({
  sheets: createGoogleSheets(process.env.GOOGLE_SERVICE_ACCOUNT_JSON), ai: createSummaryAi(process.env.DEEPSEEK_API_KEY),
  loadWorkspace: () => store.load(), refresh: createSheetRefresher({ run: runWorkspace, download: downloadSheetXlsx }), log: chatLog,
});
app.post('/api/workspace/:method', express.json({ limit: '25mb' }), (req, res) => {
  const method = req.params.method;
  if (!methods.has(method) || !Array.isArray(req.body?.args)) { res.status(400).json({ error: 'Invalid request' }); return; }
  runWorkspace(async (repository) => {
    const operation = (repository as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[method];
    return operation.apply(repository, req.body.args);
  }).then((result) => { res.json({ result: result ?? null }); }, (error: unknown) => {
    console.error('Workspace request failed:', error);
    if (!res.headersSent) res.status(500).json({ error: error instanceof Error ? error.message : 'Database error' });
  });
});

// Reuse the existing Node middleware for integrations in both development and Docker.
for (const plugin of [lineAssistant(process.env, { loadWorkspace: () => store.load(), sheetUpdates }), oneDriveImport(), deepseekAssistant(process.env.DEEPSEEK_API_KEY, { dockerLocal: process.env.TASKFLOW_DOCKER_LOCAL === '1' }), taskNotifications(process.env, { groupAssistant: true, loadWorkspace: () => store.load(), sheetUpdates })] as Plugin[]) {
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



