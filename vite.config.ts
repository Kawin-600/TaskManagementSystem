/// <reference types="vitest" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
// import { aiAssistant } from './server/aiAssistant';
// import { aiConfigFromEnv } from './server/aiClient';
import { taskNotifications } from './server/taskNotifications';
import { oneDriveImport } from './server/oneDriveImport';

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    oneDriveImport(),
    // aiAssistant(aiConfigFromEnv(loadEnv(mode, process.cwd(), 'AIMIAN_'))),
    taskNotifications(loadEnv(mode, process.cwd(), ['TELEGRAM_', 'LINE_', 'AIMIAN_'])),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    globals: true,
    css: true,
    testTimeout: 15000,
  },
}));
