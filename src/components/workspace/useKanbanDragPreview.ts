import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';

// Keep native drag/drop and scrolling. Only replace the browser's static drag image.
function liftCard(event: DragEvent<HTMLDivElement>) {
  const source = event.currentTarget;
  const rect = source.getBoundingClientRect();
  const grabX = event.clientX - rect.left;
  const grabY = event.clientY - rect.top;
  const preview = source.cloneNode(true) as HTMLDivElement;
  preview.removeAttribute('data-testid');
  preview.draggable = false;
  preview.inert = true;
  preview.setAttribute('aria-hidden', 'true');
  preview.classList.add('kanban-preview');
  preview.style.width = `${rect.width}px`;
  preview.style.transformOrigin = `${grabX}px ${grabY}px`;

  const follow = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
    preview.style.translate = `${clientX - grabX}px ${clientY - grabY}px`;
  };
  follow(event);
  document.body.appendChild(preview);
  const blank = document.createElement('canvas');
  blank.width = blank.height = 1;
  event.dataTransfer.setDragImage(blank, 0, 0);
  document.addEventListener('dragover', follow, true);

  function stopFollowing() {
    document.removeEventListener('dragover', follow, true);
    delete source.dataset.dropPending;
  }

  return {
    source,
    dropped: false,
    release() {
      stopFollowing();
      this.dropped = true;
      source.dataset.dropPending = 'true';
      preview.classList.add('is-released');
    },
    land(target: HTMLDivElement) {
      stopFollowing();
      const dest = target.getBoundingClientRect();
      const pose = getComputedStyle(preview);
      if (dest.bottom < 0 || dest.top > window.innerHeight || !target.isConnected || pose.opacity === '0') {
        preview.remove();
        return;
      }
      const animation = preview.animate([
        { translate: preview.style.translate, transform: pose.transform, opacity: pose.opacity },
        { translate: `${dest.left}px ${dest.top}px`, transform: 'none', opacity: 0 },
      ], { duration: 220, easing: 'cubic-bezier(.2,.75,.3,1)', fill: 'forwards' });
      animation.onfinish = animation.oncancel = () => preview.remove();
    },
    remove() {
      stopFollowing();
      preview.remove();
    },
  };
}

export function useKanbanDragPreview() {
  const active = useRef<ReturnType<typeof liftCard> | null>(null);
  const destination = useRef<HTMLDivElement>(null);
  const [landingId, setLandingId] = useState<string | null>(null);

  useLayoutEffect(() => () => {
    active.current?.remove();
    active.current = null;
  }, []);

  // Resolve the actual card position after React has rendered the updated column.
  useLayoutEffect(() => {
    if (!landingId) return;
    const drag = active.current;
    if (drag) {
      drag.land(destination.current ?? drag.source);
      active.current = null;
    }
    setLandingId(null);
  }, [landingId]);

  function start(event: DragEvent<HTMLDivElement>) {
    active.current?.remove();
    active.current = null;
    if (!event.dataTransfer?.setDragImage || !event.currentTarget.animate ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    active.current = liftCard(event);
  }

  function end() {
    const drag = active.current;
    if (!drag || drag.dropped) return;
    drag.land(drag.source);
    active.current = null;
  }

  function drop(taskId: string) {
    const drag = active.current;
    if (!drag) return;
    drag.release();
    return () => {
      if (active.current === drag) setLandingId(taskId);
    };
  }

  return { start, end, drop, landingId, destination };
}
