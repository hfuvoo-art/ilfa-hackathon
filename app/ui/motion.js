// Моушн для сайта «Ильфа» на библиотеке Motion (наследник Framer Motion для обычного JS, лицензия MIT).
// Библиотека лежит в app/ui/static/motion.min.js, Streamlit отдаёт её по адресу /app/static/ (enableStaticServing).
// Streamlit перезапускает Home.py при каждом действии, поэтому скрипт ставится один раз (флаг window.__ilfaMotion),
// а новые элементы страницы подхватывает MutationObserver.
// Анимируем только transform и opacity. При prefers-reduced-motion скрипт ничего не делает.
// Важно: не писать в этом файле HTML-теги внутри строк и комментариев: Streamlit тогда вырезает весь скрипт.
(() => {
  if (window.__ilfaMotion) return;
  window.__ilfaMotion = true;

  // ===== Все числа анимаций: меняйте здесь =====
  const M = {
    ease: [0.22, 1, 0.36, 1],                               // главная кривая: быстрый старт, мягкое торможение
    spring: { type: 'spring', stiffness: 260, damping: 24 }, // пружина для появления и подъёма карточек
    bouncy: { type: 'spring', stiffness: 420, damping: 14 }, // упругая пружина: кнопка возвращается на место
    preloaderDraw: 0.9,     // с, зуб рисуется линией
    preloaderCurtain: 0.6,  // с, экран уезжает вверх, как штора
    revealRise: 40,         // px, на сколько выезжают карточки снизу
    revealStagger: 0.08,    // с, задержка между карточками в «волне»
    cardLift: -8,           // px, подъём карточки при наведении
    counterTime: 1.5,       // с, «накрутка» чисел в метриках
    cursorSpring: { type: 'spring', stiffness: 380, damping: 30, mass: 0.5 }, // как круг курсора догоняет точку
    magnetPull: 0.3,        // доля смещения кнопки к курсору (магнит)
    pressScale: 0.97,       // масштаб кнопки при нажатии
    pageCover: 0.35,        // с, плашка заезжает снизу при переходе между страницами
    pageUncover: 0.45,      // с, плашка уезжает вверх
  };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktop = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 768px)').matches;
  if (reduced) return;
  const doc = window.parent && window.parent !== window ? window.parent.document : document;
  const root = doc.documentElement;

  // ---- Прелоадер (один раз за сессию, 1,5 с): контур зуба рисуется линией, затем экран уезжает вверх ----
  // Делаем его до загрузки библиотеки (на встроенном Web Animations API), чтобы он появился сразу
  if (!sessionStorage.getItem('ilfaPreloaded')) {
    sessionStorage.setItem('ilfaPreloaded', '1');
    const pre = doc.createElement('div');
    pre.className = 'ilfa-preloader';
    // SVG собираем через createElementNS: если вставить разметку строкой, Streamlit вырезает весь скрипт
    const NS = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(NS, 'svg');
    const path = doc.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 120 120');
    svg.setAttribute('width', '96');
    svg.setAttribute('height', '96');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('pathLength', '1');
    path.setAttribute('d', 'M60 22c-9-7-22-8-31-2-10 6-12 20-8 33 3 9 5 17 6 27 1 9 3 18 9 19 6 1 8-8 10-17 2-7 4-12 14-12s12 5 14 12c2 9 4 18 10 17 6-1 8-10 9-19 1-10 3-18 6-27 4-13 2-27-8-33-9-6-22-5-31 2z');
    svg.appendChild(path);
    pre.appendChild(svg);
    doc.body.appendChild(pre);
    const ease = `cubic-bezier(${M.ease.join(',')})`;
    path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: M.preloaderDraw * 1000, easing: ease, fill: 'forwards' });
    svg.animate([{ transform: 'scale(.85)' }, { transform: 'scale(1)' }], { duration: M.preloaderDraw * 1000, easing: ease, fill: 'forwards' });
    pre.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }],
      { duration: M.preloaderCurtain * 1000, delay: M.preloaderDraw * 1000, easing: ease, fill: 'forwards' })
      .onfinish = () => pre.remove();
  }

  // ---- Загружаем Motion. Если файл не загрузился, сайт остаётся со стилями без скрипта ----
  const lib = doc.createElement('script');
  lib.src = '/app/static/motion.min.js';
  lib.onload = () => start(doc.defaultView.Motion);
  doc.head.appendChild(lib);

  function start({ animate, inView, scroll, hover, press, stagger }) {
    root.classList.add('ilfa-motion');

    // ---- Полоска прогресса прокрутки сверху экрана ----
    const bar = doc.createElement('div');
    bar.className = 'ilfa-progress';
    doc.body.appendChild(bar);
    let scrollStop;
    const watchScroll = () => {
      const main = doc.querySelector('[data-testid="stMain"]');
      if (!main || main.__ilfaScroll) return;
      main.__ilfaScroll = true;
      if (scrollStop) scrollStop();
      scrollStop = scroll(animate(bar, { scaleX: [0, 1] }, { ease: 'linear' }), { container: main });
    };

    // ---- Появление при скролле: карточки, метрики и графики выезжают волной на пружине ----
    const CARDS = '[data-testid="stLayoutWrapper"] > [data-testid="stVerticalBlock"], [data-testid="stMetric"], [data-testid="stPlotlyChart"], [data-testid="stExpander"]';
    let batch = [], batchTimer;
    const flush = () => {
      // элементы, попавшие в экран одновременно, выезжают по очереди (волна сверху вниз, слева направо)
      animate(batch, { opacity: [0, 1], y: [M.revealRise, 0], scale: [0.97, 1] },
        { ...M.spring, opacity: { duration: 0.5, ease: M.ease }, delay: stagger(M.revealStagger) });
      batch = [];
    };
    const reveal = (el) => {
      el.classList.add('ilfa-reveal');
      inView(el, () => {
        batch.push(el);
        clearTimeout(batchTimer);
        batchTimer = setTimeout(flush, 30);
      }, { amount: 0.12 });
      // карточка при наведении поднимается на пружине
      if (desktop) hover(el, () => {
        animate(el, { y: M.cardLift }, M.spring);
        return () => animate(el, { y: 0 }, M.spring);
      });
    };

    // ---- Счётчики: число в метрике «накручивается» от 0 до значения ----
    const counted = new WeakSet();
    const countUp = (el) => {
      const node = [...el.querySelectorAll('*'), el].flatMap((n) => [...n.childNodes]).find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
      if (!node || counted.has(node)) return;
      counted.add(node);
      const text = node.nodeValue;
      const m = text.match(/\d[\d\s  ]*(?:[.,]\d+)?/);
      if (!m) return;
      const raw = m[0];
      const decimals = (raw.split(/[.,]/)[1] || '').length;
      const target = parseFloat(raw.replace(/[\s  ]/g, '').replace(',', '.'));
      const sep = (raw.match(/[\s  ]/) || [' '])[0];
      const fmt = (v) => {
        const [i, d] = v.toFixed(decimals).split('.');
        return i.replace(/\B(?=(\d{3})+(?!\d))/g, sep) + (d ? (raw.includes(',') ? ',' : '.') + d : '');
      };
      let mine = text;
      animate(0, target, {
        duration: M.counterTime, ease: M.ease,
        onUpdate: (v) => {
          if (node.nodeValue !== mine) return; // Streamlit обновил значение сам: не мешаем
          node.nodeValue = mine = text.replace(raw, fmt(v));
        },
        onComplete: () => { if (node.nodeValue === mine) node.nodeValue = text; },
      });
    };

    // ---- Кнопки: заливка заходит с той стороны, откуда пришла мышь; магнит и упругое нажатие ----
    const BTN = '[data-testid^="stBaseButton-primary"], [data-testid^="stBaseButton-secondary"]';
    const setupButton = (b) => {
      b.classList.add('ilfa-btn');
      b.addEventListener('pointerenter', (e) => {
        const r = b.getBoundingClientRect();
        b.style.setProperty('--fx', `${e.clientX - r.left}px`);
        b.style.setProperty('--fy', `${e.clientY - r.top}px`);
      });
      press(b, () => {
        animate(b, { scale: M.pressScale }, { duration: 0.12, ease: M.ease });
        return () => animate(b, { scale: 1 }, M.bouncy);
      });
      if (!desktop) return;
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        animate(b, {
          x: (e.clientX - r.left - r.width / 2) * M.magnetPull,
          y: (e.clientY - r.top - r.height / 2) * M.magnetPull,
        }, M.spring);
      });
      b.addEventListener('pointerleave', () => animate(b, { x: 0, y: 0 }, M.bouncy));
    };

    // ---- Подхватываем новые элементы после каждого перезапуска Streamlit ----
    const once = (el, key) => (el[key] ? false : (el[key] = true));
    const scan = () => {
      watchScroll();
      doc.querySelectorAll(CARDS).forEach((el) => once(el, '__ilfaSeen') && reveal(el));
      doc.querySelectorAll('[data-testid="stMetricValue"]').forEach((el) => once(el, '__ilfaCount') && inView(el, () => countUp(el), { amount: 0.5 }));
      doc.querySelectorAll(BTN).forEach((b) => once(b, '__ilfa') && setupButton(b));
    };
    let scheduled = false;
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => { scheduled = false; scan(); });
    }).observe(doc.body, { childList: true, subtree: true });
    scan();

    // ---- Пункты меню слева выезжают по очереди при первом открытии ----
    const nav = doc.querySelectorAll('[data-testid="stSidebarNavLink"]');
    if (nav.length) animate(nav, { opacity: [0, 1], x: [-16, 0] }, { ...M.spring, delay: stagger(0.05, { startDelay: 0.2 }) });

    // ---- Переход между страницами: цветная плашка заезжает снизу и уезжает вверх ----
    doc.addEventListener('click', (e) => {
      const link = e.target.closest('[data-testid="stSidebarNavLink"]');
      if (!link || link.getAttribute('aria-current') === 'page') return;
      const cover = doc.createElement('div');
      cover.className = 'ilfa-cover';
      doc.body.appendChild(cover);
      const total = M.pageCover + M.pageUncover;
      animate(cover, { y: ['100%', '0%', '-100%'] }, { duration: total, ease: M.ease, times: [0, M.pageCover / total, 1] })
        .then(() => cover.remove());
    }, true);

    // ---- Свой курсор (только компьютер): точка и круг, который догоняет её на пружине ----
    if (!desktop) return;
    root.classList.add('ilfa-cursor-on');
    const dot = doc.createElement('div');
    const ring = doc.createElement('div');
    dot.className = 'ilfa-cursor-dot';
    ring.className = 'ilfa-cursor-ring';
    doc.body.append(ring, dot);
    let first = true;
    doc.addEventListener('pointermove', (e) => {
      dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      // при первом движении круг ставим сразу на место, иначе он прилетит из угла экрана
      animate(ring, { x: e.clientX, y: e.clientY }, first ? { duration: 0 } : M.cursorSpring);
      if (first) { first = false; root.classList.add('ilfa-cursor-live'); }
      const t = e.target;
      // над ссылками и кнопками круг увеличивается, над текстом и полями ввода превращается в вертикальную линию
      ring.dataset.mode = t.closest('a, button, [role="button"], [role="option"], [data-baseweb="select"], label')
        ? 'link'
        : t.closest('input, textarea, p, li, h1, h2, h3, [data-testid="stCode"]') ? 'text' : '';
    });
  }
})();
