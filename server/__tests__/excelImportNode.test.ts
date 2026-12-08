// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Vitest resolves `xlsx` differently from the server's tsx runtime, so the server's sheet refresh is checked in a real Node process.
describe('parseProjectExcel under the server runtime', () => {
  it('reads dates without crashing when xlsx is loaded as Node ESM', () => {
    const tsx = resolve('node_modules/tsx/dist/cli.mjs');
    const out = execFileSync(process.execPath, [tsx, resolve('server/__tests__/helpers/parseExcelInNode.mts')], { encoding: 'utf8' });
    expect(JSON.parse(out.trim())).toEqual([[['T', 'New', '2025-12-09', '2025-12-10']]]);
  }, 30000);
});
