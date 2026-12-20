import { useLayoutEffect, useRef, type DragEvent as ReactDragEvent } from 'react';

export function useKanbanDragPreview() {
  const cleanup = useRef<(() => void) | null>(null);
  useLayoutEffect(() => () => cleanup.current?.(), []);

  return function startPreview(event: ReactDragEvent<HTMLDivElement>) {
    cleanup.current?.();
    if (!event.dataTransfer?.setDragImage) return;

    // Browsers fade native drag images. Let the browser move only a blank pixel.
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    event.dataTransfer.setDragImage(pixel, 0, 0);

    const source = event.currentTarget;
    const rect = source.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const image = source.cloneNode(true) as HTMLDivElement;
    image.removeAttribute('data-testid');
    image.removeAttribute('data-task-id');
    image.removeAttribute('data-insert');
    image.draggable = false;
    image.inert = true;
    image.setAttribute('aria-hidden', 'true');
    image.classList.add('kanban-drag-image');
    image.style.width = `${rect.width}px`;
    image.style.transformOrigin = `${x}px ${y}px`;

    function follow({ clientX, clientY }: Pick<DragEvent, 'clientX' | 'clientY'>) {
      image.style.translate = `${clientX - x}px ${clientY - y}px`;
    }

    function stop() {
      document.removeEventListener('dragover', follow, true);
      document.removeEventListener('drop', stop, true);
      document.removeEventListener('dragend', stop, true);
      window.removeEventListener('pagehide', stop);
      image.remove();
      cleanup.current = null;
    }

    follow(event);
    document.body.appendChild(image);
    document.addEventListener('dragover', follow, true);
    document.addEventListener('drop', stop, true);
    document.addEventListener('dragend', stop, true);
    window.addEventListener('pagehide', stop);
    cleanup.current = stop;
  };
}
