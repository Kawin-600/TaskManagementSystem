// @vitest-environment node
import { expect, it } from 'vitest';
import { parseGroupFile, serializeGroupFile } from '../telegramGroupStore';

it('reads new, old object and array formats', () => {
  expect([...parseGroupFile({ '-1': { name: 'A', projectIds: ['p1', 7, 'p2', 'p1'] } })]).toEqual([['-1', { name: 'A', projectIds: ['p1', 'p2'] }]]);
  expect([...parseGroupFile({ '-2': 'Old' })]).toEqual([['-2', { name: 'Old', projectIds: [] }]]);
  expect([...parseGroupFile(['-3', 'x'])]).toEqual([['-3', { name: '', projectIds: [] }]]);
  expect([...parseGroupFile({ abc: 'x', '-4': 5 })]).toEqual([]);
  expect([...parseGroupFile(null)]).toEqual([]);
});

it('writes env groups only when they have links', () => {
  const groups = new Map([['-1', { name: 'A', projectIds: [] }], ['-9', { name: 'Env', projectIds: [] }], ['-8', { name: 'Env2', projectIds: ['p1'] }]]);
  expect(serializeGroupFile(groups, new Set(['-9', '-8']))).toEqual({ '-1': { name: 'A', projectIds: [] }, '-8': { name: 'Env2', projectIds: ['p1'], fromEnv: true } });
});

it('keeps the env marker when reading', () => {
  expect([...parseGroupFile({ '-8': { name: 'E', projectIds: ['p1'], fromEnv: true } })]).toEqual([['-8', { name: 'E', projectIds: ['p1'], fromEnv: true }]]);
});

it('parseGroupFile accepts LINE ids with a validator', () => {
  const lineId = 'C' + 'a'.repeat(32);
  const groups = parseGroupFile({ [lineId]: { name: 'x', projectIds: ['p1'] }, '-1': 'tg' }, (id) => /^C[0-9a-f]{32}$/.test(id));
  expect(groups.size).toBe(1);
  expect(groups.get(lineId)?.projectIds).toEqual(['p1']);
});
