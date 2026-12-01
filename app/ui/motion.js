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
    cursorSpring: { type: 'spring', stiffness: 1200, damping: 60, mass: 0.4 }, // как круг курсора догоняет точку (догоняет за ~0,1 с)
    magnetPull: 0.3,        // доля смещения кнопки к курсору (магнит)
    pressScale: 0.97,       // масштаб кнопки при нажатии
    pageCover: 0.35,        // с, плашка заезжает снизу при переходе между страницами
    pageUncover: 0.45,      // с, плашка уезжает вверх
    toothTilt: 12,          // градусов, наклон большого зуба за мышью на экране входа
    toothJump: 34,          // px, высота прыжка зуба по нажатию
    toothJumpTime: 0.8,     // с, длительность прыжка
    toothSparks: 10,        // сколько искр разлетается по нажатию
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

  function start({ animate, inView, scroll, hover, press, stagger, motionValue, springValue, styleEffect }) {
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
      // пружина плавно догоняет цель; новая анимация на каждое движение мыши копила скорость и уводила кнопку
      const tx = motionValue(0), ty = motionValue(0);
      styleEffect(b, { x: springValue(tx, M.bouncy), y: springValue(ty, M.bouncy) });
      b.addEventListener('pointermove', (e) => {
        const r = b.getBoundingClientRect();
        tx.set((e.clientX - r.left - r.width / 2) * M.magnetPull);
        ty.set((e.clientY - r.top - r.height / 2) * M.magnetPull);
      });
      b.addEventListener('pointerleave', () => { tx.set(0); ty.set(0); });
    };

    // ---- Большой зуб на экране входа: наклоняется за мышью, по нажатию подпрыгивает и разбрасывает искры ----
    const setupTooth = (tooth) => {
      const body = tooth.querySelector('.ilfa-tooth-body');
      if (desktop) {
        const rx = motionValue(0), ry = motionValue(0);
        styleEffect(tooth, { rotateX: springValue(rx, M.spring), rotateY: springValue(ry, M.spring) });
        doc.addEventListener('pointermove', (e) => {
          if (!tooth.isConnected) return;
          const r = tooth.getBoundingClientRect();
          // смещение мыши от центра зуба в долях экрана, наклон не больше M.toothTilt градусов
          const dx = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / (innerWidth / 2)));
          const dy = Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / (innerHeight / 2)));
          rx.set(-dy * M.toothTilt);
          ry.set(dx * M.toothTilt);
        });
      }
      tooth.addEventListener('click', () => {
        // прыжок с «приседанием»: сжимается, взлетает с поворотом, мягко приземляется
        animate(body, {
          scaleX: [1, 1.12, 0.94, 1.04, 1],
          scaleY: [1, 0.86, 1.1, 0.97, 1],
          y: [0, 8, -M.toothJump, 0, 0],
          rotate: [0, 0, -10, 4, 0],
        }, { duration: M.toothJumpTime, ease: M.ease, times: [0, 0.18, 0.5, 0.8, 1] });
        // волна и искры разлетаются из центра зуба
        const ring = doc.createElement('span');
        ring.className = 'ilfa-burst ring';
        tooth.appendChild(ring);
        animate(ring, { scale: [0.4, 1.5], opacity: [0.6, 0] }, { duration: 0.7, ease: M.ease }).then(() => ring.remove());
        for (let i = 0; i < M.toothSparks; i++) {
          const s = doc.createElement('span');
          s.className = 'ilfa-burst';
          tooth.appendChild(s);
          const a = (i / M.toothSparks) * Math.PI * 2 + Math.random() * 0.4;
          const d = 90 + Math.random() * 50;
          animate(s, { x: [0, Math.cos(a) * d], y: [0, Math.sin(a) * d], scale: [0, 1.2, 0], opacity: [1, 1, 0] },
            { duration: 0.8, ease: M.ease, delay: 0.12 }).then(() => s.remove());
        }
      });
    };

    // ---- Подхватываем новые элементы после каждого перезапуска Streamlit ----
    const once = (el, key) => (el[key] ? false : (el[key] = true));
    const scan = () => {
      watchScroll();
      doc.querySelectorAll(CARDS).forEach((el) => once(el, '__ilfaSeen') && reveal(el));
      doc.querySelectorAll('[data-testid="stMetricValue"]').forEach((el) => once(el, '__ilfaCount') && inView(el, () => countUp(el), { amount: 0.5 }));
      doc.querySelectorAll(BTN).forEach((b) => once(b, '__ilfa') && setupButton(b));
      doc.querySelectorAll('.ilfa-tooth').forEach((t) => once(t, '__ilfa') && setupTooth(t));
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
    // круг привязан пружиной к положению мыши (одна пружина на всё время, а не новая анимация на каждое движение:
    // так он не копит скорость и не улетает за край экрана)
    const mx = motionValue(0), my = motionValue(0);
    const sx = springValue(mx, M.cursorSpring), sy = springValue(my, M.cursorSpring);
    styleEffect(ring, { x: sx, y: sy });
    let first = true;
    doc.addEventListener('pointermove', (e) => {
      dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      mx.set(e.clientX);
      my.set(e.clientY);
      // при первом движении круг ставим сразу на место, иначе он прилетит из угла экрана
      if (first) { first = false; sx.jump(e.clientX); sy.jump(e.clientY); root.classList.add('ilfa-cursor-live'); }
      const t = e.target;
      // над ссылками и кнопками круг увеличивается, над текстом и полями ввода превращается в вертикальную линию
      ring.dataset.mode = t.closest('a, button, [role="button"], [role="option"], [data-baseweb="select"], label, .ilfa-tooth')
        ? 'link'
        : t.closest('input, textarea, p, li, h1, h2, h3, [data-testid="stCode"]') ? 'text' : '';
      root.classList.add('ilfa-cursor-live');
    });
    doc.addEventListener('mouseout', (e) => { if (!e.relatedTarget) root.classList.remove('ilfa-cursor-live'); });
  }
})();
