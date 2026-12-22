import { useLayoutEffect } from 'react';

function findTarget(id: string) {
  // The fullscreen board is rendered in a portal. A calendar task may span several weeks.
  const targets = Array.from(document.querySelectorAll<HTMLElement>(
    '.project-workspace [data-task-id], .kanban-fullscreen [data-task-id]',
  )).filter(el => el.dataset.taskId === id && el.getClientRects().length);
  return targets.find(el => el.contains(document.activeElement)) ?? targets[0];
}

export function useTaskReveal(
  taskId: string | null,
  tab: string,
  switchTab: (tab: 'kanban') => void,
  onRevealed?: (id: string) => void,
) {
  useLayoutEffect(() => {
    if (!taskId || !onRevealed) return;
    const target = findTarget(taskId);
    if (!target) {
      // A search result may be outside the current month, list filter or assignment lane.
      if (tab !== 'kanban') switchTab('kanban');
      else onRevealed(taskId);
      return;
    }

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const board = target.closest('.kanban-scroll')?.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const outside = board && (rect.top < board.top || rect.bottom > board.bottom ||
      rect.left < board.left || rect.right > board.right);
    target.scrollIntoView({
      behavior: reduced ? 'instant' : 'smooth',
      block: outside ? 'center' : 'nearest',
      inline: outside ? 'center' : 'nearest',
    });

    let frame = 0;
    let timer = 0;
    const mark = () => {
      target.dataset.taskSpotlight = 'true';
      timer = window.setTimeout(() => onRevealed(taskId), reduced ? 140 : 380);
    };

    // Nested scrollers can finish on different frames. Wait for the card itself to settle.
    const started = performance.now();
    let previous = rect;
    let stable = 0;
    const settle = (time: number) => {
      const next = target.getBoundingClientRect();
      stable = next.top === previous.top && next.left === previous.left ? stable + 1 : 0;
      previous = next;
      if (stable >= 3 || time - started > 800) mark();
      else frame = requestAnimationFrame(settle);
    };
    if (reduced) mark();
    else frame = requestAnimationFrame(settle);

    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      delete target.dataset.taskSpotlight;
    };
  }, [taskId, tab, switchTab, onRevealed]);
}
