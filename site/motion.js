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
