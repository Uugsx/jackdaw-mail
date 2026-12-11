/* Jackdaw Mail — живое окно программы в первом экране и анимации при прокрутке.
   Всё движение отключается при prefers-reduced-motion. */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lang = () => (root.lang === 'en' ? 'en' : 'ru');

  const TEXT = {
    ru: {
      title: 'Входящие — a.sokolova@severstroy.ru',
      side: [['cap', 'Почта'], ['on', 'Входящие', '12'], ['', 'Ждут ответа', '4'], ['', 'Отправленные'], ['', 'Черновики', '2'], ['cap', 'Ещё'], ['', 'Календарь'], ['', 'Контакты'], ['', 'Отчёт о сроках']],
      list: 'Входящие', sort: 'по сроку ответа',
      left: 'Осталось', late: 'Просрочено', done: 'Отвечено в срок',
      deadline: 'Срок ответа', actions: ['Ответить', 'Позвонить', 'Переслать'],
      reader: { av: 'ПК', name: 'Павел Ким', mail: 'p.kim@vektor-group.ru · 11:05', subject: 'Re: Смета на второй квартал', body: 'Анна, добрый день. Посмотрел смету, по третьему разделу есть вопросы к объёмам бетона. Можем созвониться до четверга? Приложил свои расчёты.' },
      mails: [['Анна Орлова', 'Договор поставки: правки до обеда'], ['Павел Ким', 'Re: Смета на второй квартал'], ['ООО «Северстрой»', 'Счёт № 418 на оплату'], ['Бухгалтерия', 'Акт сверки за ноябрь'], ['Игорь Левин', 'Пропуск на объект для подрядчика'], ['Марина Чен', 'Согласование графика отпусков']],
      incoming: [['Дмитрий Волков', 'Срочно: замечания заказчика по проекту'], ['Ольга Зайцева', 'Протокол встречи от 9 декабря']],
    },
    en: {
      title: 'Inbox — a.sokolova@northbuild.com',
      side: [['cap', 'Mail'], ['on', 'Inbox', '12'], ['', 'Awaiting reply', '4'], ['', 'Sent'], ['', 'Drafts', '2'], ['cap', 'More'], ['', 'Calendar'], ['', 'Contacts'], ['', 'Response report']],
      list: 'Inbox', sort: 'by reply deadline',
      left: 'Due in', late: 'Overdue', done: 'Replied on time',
      deadline: 'Reply due', actions: ['Reply', 'Call', 'Forward'],
      reader: { av: 'PK', name: 'Paul Kim', mail: 'p.kim@vector-group.com · 11:05', subject: 'Re: Q2 cost estimate', body: 'Hi Anna, I went through the estimate and have questions about the concrete volumes in section three. Can we have a call before Thursday? My numbers are attached.' },
      mails: [['Anna Orlova', 'Supply contract: edits before lunch'], ['Paul Kim', 'Re: Q2 cost estimate'], ['Northbuild Ltd', 'Invoice 418 for payment'], ['Accounting', 'November reconciliation statement'], ['Igor Levin', 'Site pass for the contractor'], ['Marina Chen', 'Vacation schedule approval']],
      incoming: [['Dmitry Volkov', 'Urgent: client comments on the project'], ['Olga Zaitseva', 'Minutes of the December 9 meeting']],
    },
  };

  const SECONDS = [null, 4307, 11893, 20652, 24971, 27833];
  const LATE_SECONDS = 1460;
  const INCOMING_SECONDS = [3600, 14400];
  const STEP_MS = 4200;
  const OUT_DELAY_MS = 1600;
  const REMOVE_DELAY_MS = 2200;
  const MAX_ROWS = 7;

  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (s) => {
    const v = Math.max(0, s);
    return `${Math.floor(v / 3600)}:${pad(Math.floor((v / 60) % 60))}:${pad(v % 60)}`;
  };
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /* ── Окно программы ── */
  const win = document.getElementById('app-window');
  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const every = (fn, ms) => timers.push(setInterval(fn, ms));

  function buildWindow() {
    if (!win) return;
    timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    timers = [];
    const t = TEXT[lang()];

    const bar = el('div', 'aw-bar');
    bar.append(el('b'), el('b'), el('b'), el('span', '', t.title));

    const side = el('div', 'aw-side');
    t.side.forEach(([cls, label, count]) => {
      const item = el('div', cls === 'cap' ? 'cap' : cls, cls === 'cap' ? label : undefined);
      if (cls !== 'cap') {
        item.append(el('span', '', label));
        if (count) item.append(el('small', '', count));
      }
      side.append(item);
    });

    const list = el('div', 'aw-list');
    const head = el('div', 'aw-lh', t.list);
    head.append(el('span', '', t.sort));
    const rows = el('div');
    list.append(head, rows);

    const r = t.reader;
    const read = el('div', 'aw-read');
    const who = el('div', 'aw-who');
    const meta = el('div');
    meta.append(el('div', 'aw-nm', r.name), el('div', 'aw-ml', r.mail));
    who.append(el('div', 'aw-av', r.av), meta);
    const sla = el('div', 'aw-sla');
    const slaTime = el('b', '', fmt(SECONDS[1]));
    sla.append(el('span', '', t.deadline), el('i'), slaTime);
    sla.style.setProperty('--p', '0.62');
    const act = el('div', 'aw-act');
    t.actions.forEach((a) => act.append(el('span', '', a)));
    read.append(who, el('h3', '', r.subject), sla, el('p', '', r.body), act);

    const app = el('div', 'aw-app');
    app.append(side, list, read);
    win.replaceChildren(bar, app);

    let mails = t.mails.map(([from, subject], i) => ({ from, subject, left: SECONDS[i], late: i === 0 ? LATE_SECONDS : null, sel: i === 1 }));
    const incoming = t.incoming.map(([from, subject], i) => ({ from, subject, left: INCOMING_SECONDS[i], late: null }));

    const chipOf = (m) => {
      if (m.done) return ['ok', t.done];
      if (m.late !== null) return ['late', `${t.late} ${fmt(m.late).slice(0, -3)}`];
      return ['', `${t.left} ${fmt(m.left)}`];
    };
    const paintChip = (m) => {
      const [cls, text] = chipOf(m);
      m.chip.className = `aw-chip ${cls}`;
      m.chip.textContent = text;
    };
    const render = () => {
      rows.replaceChildren(...mails.map((m) => {
        const row = el('div', `aw-row${m.sel ? ' sel' : ''}${m.isNew ? ' new' : ''}`);
        m.chip = el('span', 'aw-chip');
        row.append(el('span', 'fr', m.from), m.chip, el('span', 'su', m.subject));
        m.row = row;
        m.isNew = false;
        paintChip(m);
        return row;
      }));
    };
    render();
    if (reduced) return;

    every(() => {
      mails.forEach((m) => {
        if (m.done) return;
        if (m.late !== null) m.late += 1; else m.left -= 1;
        paintChip(m);
      });
      const selected = mails.find((m) => m.sel);
      if (selected) slaTime.textContent = fmt(selected.left);
    }, 1000);

    let step = 0;
    every(() => {
      step += 1;
      if (step % 2) {
        const next = incoming.shift();
        if (!next) return;
        next.isNew = true;
        mails.splice(1, 0, next);
        mails = mails.slice(0, MAX_ROWS);
        render();
        return;
      }
      const answered = mails.find((m) => m.late !== null && !m.done) || mails.find((m) => !m.sel && !m.done);
      if (!answered) return;
      answered.done = true;
      answered.late = null;
      paintChip(answered);
      later(() => answered.row.classList.add('out'), OUT_DELAY_MS);
      later(() => { mails = mails.filter((m) => m !== answered); render(); }, REMOVE_DELAY_MS);
    }, STEP_MS);
  }

  /* ── Главная мысль: слова загораются по очереди ── */
  const tagline = document.getElementById('tagline-text');
  let words = [];
  const splitting = new WeakSet();

  function splitTagline() {
    if (!tagline) return;
    tagline.querySelectorAll('[data-i18n]').forEach((part) => {
      if (splitting.has(part)) return;
      splitting.add(part);
      const text = part.textContent;
      part.replaceChildren(...text.split(/(\s+)/).map((w) => (/\S/.test(w) ? el('span', 'w', w) : document.createTextNode(w))));
      splitting.delete(part);
    });
    words = [...tagline.querySelectorAll('.w')];
    updateWords();
  }

  function updateWords() {
    const line = window.innerHeight * 0.72;
    words.forEach((w) => w.classList.toggle('on', reduced || w.getBoundingClientRect().top < line));
  }

  let frame = 0;
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; updateWords(); });
  }, { passive: true });

  /* ── Разделы появляются один раз при прокрутке ── */
  /* Переход по ссылке с якорем (#plans и т. п.) показывает страницу сразу, без скрытых разделов */
  if (!reduced && !window.location.hash && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      });
    }, { rootMargin: '0px 0px -10% 0px' });
    document.querySelectorAll('main > .section, main > .showcase').forEach((s) => {
      if (s.getBoundingClientRect().top > window.innerHeight) {
        s.classList.add('reveal');
        io.observe(s);
      }
    });
  }

  /* Перестроить при смене языка: app.js меняет текст в data-i18n и lang у <html> */
  new MutationObserver(() => { buildWindow(); splitTagline(); }).observe(root, { attributes: true, attributeFilter: ['lang'] });

  buildWindow();
  splitTagline();
})();
