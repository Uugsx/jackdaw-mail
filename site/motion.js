/* Jackdaw Mail — блок с главной мыслью: слова загораются по очереди при прокрутке.
   При prefers-reduced-motion текст сразу показан целиком. */
(() => {
  'use strict';

  const tagline = document.getElementById('tagline-text');
  if (!tagline) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TRIGGER_LINE = 0.72;
  let words = [];

  function word(text) {
    const span = document.createElement('span');
    span.className = 'w';
    span.textContent = text;
    return span;
  }

  function updateWords() {
    const line = window.innerHeight * TRIGGER_LINE;
    words.forEach((w) => w.classList.toggle('on', reduced || w.getBoundingClientRect().top < line));
  }

  function splitTagline() {
    tagline.querySelectorAll('[data-i18n]').forEach((part) => {
      const parts = part.textContent.split(/(\s+)/);
      part.replaceChildren(...parts.map((p) => (/\S/.test(p) ? word(p) : document.createTextNode(p))));
    });
    words = [...tagline.querySelectorAll('.w')];
    updateWords();
  }

  let frame = 0;
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; updateWords(); });
  }, { passive: true });

  /* app.js при смене языка меняет lang у <html> и заново пишет текст в data-i18n */
  new MutationObserver(splitTagline).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  splitTagline();
})();

/* Появление блоков при прокрутке, выпрямление снимка в первом экране, шапка и свет под курсором.
   Без поддержки IntersectionObserver или при prefers-reduced-motion всё видно сразу. */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const REVEAL_CLEANUP_MS = 1900;
  const HERO_TRAVEL = 0.7;
  const SCROLLED_AT = 24;

  /* Свет под курсором на карточках */
  document.addEventListener('pointermove', (e) => {
    const card = e.target.closest && e.target.closest('.screen-card, .benefits li');
    if (!card) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${e.clientX - box.left}px`);
    card.style.setProperty('--my', `${e.clientY - box.top}px`);
  }, { passive: true });

  const heroShot = document.querySelector('.hero-shot');

  function onScroll() {
    const max = root.scrollHeight - window.innerHeight;
    root.style.setProperty('--progress', max > 0 ? (window.scrollY / max).toFixed(4) : '0');
    root.classList.toggle('scrolled', window.scrollY > SCROLLED_AT);
    if (heroShot && !reduced) {
      const p = Math.min(1, Math.max(0, window.scrollY / (window.innerHeight * HERO_TRAVEL)));
      heroShot.style.setProperty('--p', p.toFixed(4));
    }
  }

  let frame = 0;
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; onScroll(); });
  }, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();

  if (reduced || !('IntersectionObserver' in window)) return;

  const items = [];
  document.querySelectorAll('main .section').forEach((section) => {
    [...section.children].forEach((child) => {
      if (child.matches('.screens, .benefits')) {
        [...child.children].forEach((item, i) => {
          const step = child.matches('.screens') ? (i === 0 ? 0 : ((i - 1) % 2) * 90) : i * 70;
          item.style.setProperty('--d', `${step}ms`);
          items.push(item);
        });
      } else {
        items.push(child);
      }
    });
  });

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      const el = entry.target;
      observer.unobserve(el);
      el.classList.add('in');
      /* после появления элемент возвращается к обычным стилям, чтобы работало наведение */
      setTimeout(() => {
        el.removeAttribute('data-reveal');
        el.classList.remove('in');
      }, REVEAL_CLEANUP_MS + (parseInt(el.style.getPropertyValue('--d'), 10) || 0));
    });
  }, { rootMargin: '0px 0px -8% 0px' });

  items.forEach((el) => {
    el.setAttribute('data-reveal', '');
    observer.observe(el);
  });
  root.classList.add('motion');
})();
