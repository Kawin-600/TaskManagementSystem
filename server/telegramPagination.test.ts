import { expect, it } from 'vitest';
import { pageItems } from './telegramPagination';

it('shows every project in pages and clamps stale pages', () => {
  const projects = Array.from({ length: 33 }, (_, i) => i);
  expect(pageItems(projects, 0).items).toEqual([0, 1, 2, 3, 4]);
  expect(pageItems(projects, 6).items).toEqual([30, 31, 32]);
  expect(pageItems(projects.slice(0, 3), 6)).toEqual({ items: [0, 1, 2], page: 0, pages: 1 });
  expect(pageItems([], 0)).toEqual({ items: [], page: 0, pages: 1 });
});
