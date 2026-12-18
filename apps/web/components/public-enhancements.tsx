'use client';

import { useEffect } from 'react';

export function PublicEnhancements() {
  useEffect(() => {
    const menu = document.querySelector<HTMLDetailsElement>('.site-mobile-menu');
    function closeAfterNavigation(event: MouseEvent) {
      if (event.target instanceof Element && event.target.closest('a') && menu) menu.open = false;
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && menu?.open) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    }
    menu?.addEventListener('click', closeAfterNavigation);
    menu?.addEventListener('keydown', closeOnEscape);

    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let observer: IntersectionObserver | undefined;
    if (!motion.matches && 'IntersectionObserver' in window) {
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('section-entered');
            observer?.unobserve(entry.target);
          }
        }
      }, { threshold: 0.12 });
      document.querySelectorAll('[data-reveal]').forEach(section => observer?.observe(section));
    }
    return () => {
      observer?.disconnect();
      menu?.removeEventListener('click', closeAfterNavigation);
      menu?.removeEventListener('keydown', closeOnEscape);
    };
  }, []);
  return null;
}
