import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

type DragHandlers = {
  label?: string;
  fullCard?: boolean;
  holdOnTouch?: boolean;
  horizontalInset?: number;
  maxWidth?: number;
  start: () => void;
  hover: (element: Element | null, y: number, x: number, preview: HTMLElement) => void;
  finish: (element: Element | null, y: number, x: number) => void;
};

// Keep one preview under the pointer and prevent native drag from cancelling it.
export function useDragPreview() {
  const cleanup = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => cleanup.current?.(), []);

  return function begin(event: ReactPointerEvent<HTMLElement>, handlers: DragHandlers) {
    const origin = event.target as Element;
    if (event.button !== 0 || event.isPrimary === false || cleanup.current) return;
    const handle = origin.closest('[data-grip], [data-card-title]');
    const hold = event.pointerType === 'touch' && (handlers.holdOnTouch || (handlers.fullCard && !handle));
    if (
      !handle &&
      ((event.pointerType === 'touch' && !hold) ||
        origin.closest('button, a, input, select, textarea, [contenteditable]'))
    )
      return;

    const source = event.currentTarget;
    const root = source.closest<HTMLElement>('[data-drag-root]');
    if (!root) return;
    const board = source.closest<HTMLElement>('[data-drag-scroll]') ?? root;
    const scrollPane = source.closest<HTMLElement>('main, [data-drag-pane]') ?? document.scrollingElement;
    const { pointerId, clientX: startX, clientY: startY } = event;
    const rect = source.getBoundingClientRect();
    const width = handlers.label
      ? Math.min(260, innerWidth - 32)
      : handlers.maxWidth
      ? Math.min(rect.width, handlers.maxWidth, innerWidth - 32)
      : rect.width;
    const offsetX = handlers.label ? width / 2 : (startX - rect.left) * (rect.width ? width / rect.width : 1);
    const offsetY = handlers.label ? 54 : handlers.fullCard ? startY - rect.top : Math.min(startY - rect.top, 80);
    const holdUntil = hold ? performance.now() + 220 : 0;
    let image: HTMLElement | undefined;
    let frame = 0;
    let pointer: PointerEvent;

    function hit(e: PointerEvent) {
      const element = document.elementFromPoint(e.clientX, e.clientY);
      const tray = element?.closest<HTMLElement>('[data-drag-tray]');
      if (tray && tray.dataset.dragTray === root?.dataset.dragRoot) return element;
      return root?.contains(element) ? element : null;
    }

    function scroll() {
      frame = 0;
      if (!image) return;
      // A sticky drop target must stay under the pointer, even near the scroll edge.
      const over = hit(pointer);
      if (over?.closest('[data-drag-toolbar]')) return;
      const pane = over?.closest<HTMLElement>('[data-drag-tray]') ?? board;
      const { top, bottom, left, right } = pane.getBoundingClientRect();
      const { clientX: x, clientY: y } = pointer;
      const start = left + (handlers.horizontalInset ?? 0);
      const horizontalOnly = handlers.horizontalInset !== undefined;
      const edge = horizontalOnly ? Math.min(40, (right - start) / 4) : 40;
      // An edge handle can start inside the scroll zone. Dragging inward must not scroll it away.
      const dx = x < start + edge && (!horizontalOnly || x < startX) ? -12
        : x > right - edge && (!horizontalOnly || x > startX) ? 12 : 0;
      const dy = horizontalOnly ? 0
        : y < Math.max(top, 0) + 60 ? -12 : y > Math.min(bottom, innerHeight) - 52 ? 12 : 0;
      const previousTop = pane.scrollTop;
      const previousLeft = pane.scrollLeft;
      const previousPaneTop = scrollPane?.scrollTop;
      pane.scrollLeft += dx;
      pane.scrollTop += dy;
      if (pane === board && scrollPane && previousTop === pane.scrollTop) {
        const bounds = scrollPane.getBoundingClientRect();
        if (y < Math.max(bounds.top, 0) + 52 || y > Math.min(bounds.bottom, innerHeight) - 52)
          scrollPane.scrollTop += dy;
      }
      if (
        previousTop === pane.scrollTop &&
        previousLeft === pane.scrollLeft &&
        previousPaneTop === scrollPane?.scrollTop
      )
        return;
      handlers.hover(hit(pointer), y, x, image);
      frame = requestAnimationFrame(scroll);
    }

    function move(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      if (!image) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 5) return;
        if (hold && performance.now() < holdUntil) {
          stop();
          return;
        }
        // Document listeners also work when the browser cannot transfer capture.
        try {
          source.setPointerCapture?.(pointerId);
        } catch (error) {
          if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error;
        }
        if (handlers.label) {
          image = document.createElement('div');
          image.className = 'drag-label';
          image.textContent = handlers.label;
        } else {
          image = source.cloneNode(true) as HTMLElement;
          // cloneNode copies option attributes but not the current selection.
          if (handlers.fullCard) {
            const original = source.querySelector('select');
            const copy = image.querySelector('select');
            if (original && copy) copy.value = original.value;
          }
        }
        for (const attr of ['data-testid', 'data-task-id', 'data-insert', 'data-movable'])
          image.removeAttribute(attr);
        image.inert = true;
        image.setAttribute('aria-hidden', 'true');
        image.classList.add('kanban-drag-image');
        image.style.width = `${width}px`;
        image.style.transformOrigin = `${offsetX}px ${offsetY}px`;
        document.body.appendChild(image);
        handlers.start();
      }
      pointer = e;
      const left = e.clientX - offsetX;
      const x = Math.max(8, Math.min(left, innerWidth - width - 8));
      const over = hit(e);
      let y = handlers.label && e.clientY < 60 ? e.clientY + 16 : e.clientY - offsetY;
      if (handlers.fullCard) {
        // Keep the member under the finger visible when the mobile tray opens.
        const tray = over?.closest('[data-drag-tray]');
        const bottom = tray ? tray.getBoundingClientRect().top : innerHeight;
        y = Math.max(8, Math.min(y, bottom - image.offsetHeight - 8));
      }
      image.style.translate = `${x}px ${y}px`;
      handlers.hover(over, e.clientY, e.clientX, image);
      if (!frame) frame = requestAnimationFrame(scroll);
    }

    function preventNative(event: Event) {
      event.preventDefault();
    }

    // A swipe on the body scrolls the board. Holding first picks up the card.
    function preventHeldScroll(event: TouchEvent) {
      if (event.cancelable && performance.now() >= holdUntil) event.preventDefault();
    }

    function stop() {
      source.removeEventListener('touchmove', preventHeldScroll);
      source.removeEventListener('dragstart', preventNative);
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', release);
      document.removeEventListener('pointercancel', cancelPointer);
      source.removeEventListener('lostpointercapture', cancelPointer);
      document.removeEventListener('keydown', keydown);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('pagehide', cancel);
      if (source.hasPointerCapture?.(pointerId)) source.releasePointerCapture(pointerId);
      image?.remove();
      cleanup.current = null;
    }

    function cancel() {
      stop();
      if (image) handlers.finish(null, 0, 0);
    }
    function cancelPointer(e: PointerEvent) {
      // Touch initially captures the grip. Its loss bubbles when the card takes over.
      if (e.type === 'lostpointercapture' && e.target !== source) return;
      if (e.pointerId === pointerId) cancel();
    }
    function keydown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      }
    }
    function release(e: PointerEvent) {
      if (e.pointerId !== pointerId) return;
      stop();
      if (!image) return;
      // Suppress the click generated by this pointerup, but keep ordinary clicks.
      const suppress = (click: MouseEvent) => {
        if (!source.contains(click.target as Node) || click.detail === 0) return;
        click.preventDefault();
        click.stopPropagation();
      };
      document.addEventListener('click', suppress, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener('click', suppress, true), 0);
      handlers.finish(hit(e), e.clientY, e.clientX);
    }

    source.addEventListener('dragstart', preventNative);
    if (hold) source.addEventListener('touchmove', preventHeldScroll, { passive: false });
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', cancelPointer);
    source.addEventListener('lostpointercapture', cancelPointer);
    document.addEventListener('keydown', keydown);
    window.addEventListener('blur', cancel);
    window.addEventListener('pagehide', cancel);
    cleanup.current = stop;
  };
}

type ResolveDrop = (element: Element, x: number) => string | undefined;
const dropId: ResolveDrop = (element) => element.closest<HTMLElement>('[data-drop-id]')?.dataset.dropId;

// Scope each operation to its own board, project or list. An empty string
// is a valid destination (e.g. removing the assignee).
export function useDropZone() {
  const begin = useDragPreview();
  const [active, setActive] = useState<string>();
  const [target, setTarget] = useState<string>();

  function source(id: string, preview: string | { fullCard: true }, drop: (to: string) => void, resolve: ResolveDrop = dropId) {
    return {
      draggable: false,
      'data-movable': true,
      'data-drag-origin': active === id || undefined,
      onPointerDown(event: ReactPointerEvent<HTMLElement>) {
        begin(event, {
          ...(typeof preview === 'string' ? { label: preview } : preview),
          start: () => setActive(id),
          hover: (element, _, x) => setTarget(element ? resolve(element, x) : undefined),
          finish(element, _, x) {
            setActive(undefined);
            setTarget(undefined);
            if (!element) return;
            const to = resolve(element, x);
            if (to !== undefined) drop(to);
          },
        });
      },
    };
  }
  return { active, target, source };
}
