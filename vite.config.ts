/// <reference types="vitest" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { deepseekAssistant } from './server/deepseekAssistant';
import { taskNotifications } from './server/taskNotifications';
import { oneDriveImport } from './server/oneDriveImport';

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    oneDriveImport(),
    deepseekAssistant(loadEnv(mode, process.cwd(), 'DEEPSEEK_').DEEPSEEK_API_KEY),
    taskNotifications(loadEnv(mode, process.cwd(), ['TELEGRAM_', 'LINE_'])),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    globals: true,
    css: true,
    testTimeout: 15000,
  },
}));
