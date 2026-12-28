import { useLayoutEffect, useRef } from 'react';
import { gsap } from 'gsap';

type PageMotion = {
  header?: string;
  cards?: string;
  fade?: string;
  bars?: string;
  view?: string;
};

// Bound the stagger and tween count even on lists with hundreds of tasks.
function targets(root: HTMLElement, selector?: string) {
  return selector ? Array.from(root.querySelectorAll<HTMLElement>(selector)).slice(0, 12) : [];
}

export function usePageMotion({
  header, cards, fade, bars, view,
}: PageMotion = { cards: ':scope > *' }) {
  const root = useRef<HTMLDivElement>(null);
  const previous = useRef(view);
  useLayoutEffect(() => {
    const page = root.current;
    if (!page || !window.matchMedia) return;
    const switched = previous.current !== view;
    previous.current = view;
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const timeline = gsap.timeline({ defaults: { ease: 'power3.out' } });
      const lead = switched ? [] : targets(page, header);
      const panels = targets(page, cards);
      const stationary = targets(page, fade);
      const measures = targets(page, bars);
      const start = lead.length ? 0.07 : 0;

      if (lead.length) timeline.from(lead, {
        y: 9, opacity: 0.4, duration: 0.34, stagger: 0.035, clearProps: 'opacity,transform',
      }, 0);
      if (panels.length) timeline.from(panels, {
        y: switched ? 6 : 14, opacity: 0.35, duration: switched ? 0.25 : 0.44,
        stagger: Math.min(0.045, 0.22 / panels.length), clearProps: 'opacity,transform',
      }, start);
      // Drag surfaces and sticky headers must keep their original coordinates.
      if (stationary.length) timeline.from(stationary, {
        opacity: 0.45, duration: switched ? 0.22 : 0.34,
        stagger: Math.min(0.035, 0.15 / stationary.length), clearProps: 'opacity',
      }, start);
      if (measures.length) timeline.from(measures, {
        scaleX: 0, transformOrigin: 'left center', duration: 0.62, stagger: 0.025,
        clearProps: 'transform,transformOrigin',
      }, start + 0.07);

      const arc = page.querySelector<SVGCircleElement>('[data-completion-arc]');
      if (arc) timeline.from(arc, {
        strokeDashoffset: Number(arc.dataset.completionArc),
        duration: 0.8, clearProps: 'strokeDashoffset',
      }, 0.12);
    });
    return () => media.revert();
  }, [header, cards, fade, bars, view]);
  return root;
}
