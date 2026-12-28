import { useLayoutEffect, useRef } from 'react';
import { gsap } from 'gsap';

export function useLoginMotion(error: string | null) {
  const page = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const root = page.current;
    if (!root || !window.matchMedia) return;
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      // The form stays interactive while the planner finishes assembling.
      gsap.from('.login-intro, .login-card form > *, .login-card > p, .login-card > section', {
        y: 12, opacity: 0.35, stagger: 0.045, duration: 0.38, ease: 'power2.out',
        clearProps: 'transform,opacity',
      });
      gsap.timeline({ defaults: { ease: 'power3.out', duration: 0.6 } })
        .from('.login-wordmark, .login-story > *', { opacity: 0, y: 16, stagger: 0.07 }, 0)
        .from('.planner-sheet', { y: 32, rotation: -6, opacity: 0 }, 0.04)
        .from('.planner-calendar', { x: -40, y: 12, opacity: 0 }, 0.18)
        .from('.planner-trail', { strokeDashoffset: 66, opacity: 0, duration: 0.95 }, 0.2)
        .from('.planner-plane', { x: -145, y: 87, rotation: -16, opacity: 0, duration: 0.96 }, 0.24)
        .from('.planner-badge', { scale: 0, transformOrigin: '50% 50%', ease: 'back.out(1.7)' }, 0.46)
        .fromTo('.planner-tick', { strokeDasharray: 1, strokeDashoffset: 1 },
          { strokeDashoffset: 0, duration: 0.32 }, 0.76)
        .from('.planner-stars', { scale: 0.8, transformOrigin: 'center', opacity: 0 }, 0.55);
    }, root);

    media.add('(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)', () => {
      const brand = root.querySelector<HTMLElement>('.login-brand')!;
      const art = root.querySelector<HTMLElement>('.login-art')!;
      const x = gsap.quickTo(art, 'x', { duration: 0.55, ease: 'power2.out' });
      const y = gsap.quickTo(art, 'y', { duration: 0.55, ease: 'power2.out' });
      const move = (event: PointerEvent) => {
        const rect = brand.getBoundingClientRect();
        x(((event.clientX - rect.left) / rect.width - 0.5) * 22);
        y(((event.clientY - rect.top) / rect.height - 0.5) * 16);
      };
      const reset = () => { x(0); y(0); };
      brand.addEventListener('pointermove', move);
      brand.addEventListener('pointerleave', reset);
      return () => {
        brand.removeEventListener('pointermove', move);
        brand.removeEventListener('pointerleave', reset);
      };
    });
    return () => media.revert();
  }, []);

  useLayoutEffect(() => {
    const alert = page.current?.querySelector('[role="alert"]');
    if (!error || !alert || !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return;
    const feedback = gsap.from(alert, { y: -5, opacity: 0.5, duration: 0.2, clearProps: 'transform,opacity' });
    return () => { feedback.revert(); };
  }, [error]);

  return page;
}
