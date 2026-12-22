import { fireEvent } from '@testing-library/react';

// jsdom has no layout, so supply the hit test while exercising real pointer handlers.
export function pointerDrag(source: Element, target: Element, clientX = 60, pointerType = 'mouse') {
  const original = document.elementFromPoint;
  document.elementFromPoint = () => target;
  try {
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      const event = new MouseEvent(type, { bubbles: true, clientX: type === 'pointerdown' ? 0 : clientX });
      Object.assign(event, { pointerId: 1, pointerType });
      fireEvent(source, event);
    }
  } finally {
    if (original) document.elementFromPoint = original;
    else Reflect.deleteProperty(document, 'elementFromPoint');
  }
}
