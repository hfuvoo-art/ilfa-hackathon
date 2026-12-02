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
    preloaderDraw: 0.7,     // с, зуб рисуется линией
    preloaderCurtain: 0.45,  // с, экран уезжает вверх, как штора
    revealRise: 40,         // px, на сколько выезжают карточки снизу
    revealStagger: 0.04,    // с, задержка между карточками в «волне»
    counterTime: 0.9,       // с, «накрутка» чисел в метриках
    pressScale: 0.97,       // масштаб кнопки при нажатии
    pageCover: 0.2,         // с, плашка заезжает снизу при переходе между страницами
    pageUncover: 0.3,       // с, плашка уезжает вверх
    // задержка кольца за курсором задаётся в style.css: transition у .ilfa-ring (сейчас 0,15 с)
    toothTilt: 12,          // градусов, наклон большого зуба за мышью на экране входа
    toothJump: 34,          // px, высота прыжка зуба по нажатию
    toothJumpTime: 0.8,     // с, длительность прыжка
    toothSparks: 10,        // сколько искр разлетается по нажатию
  };

  // ---- Русские подсказки вместо английских у встроенных элементов Streamlit (работает и без анимаций) ----
  const RU = {
    'Choose an option': 'Выберите', 'Open': 'Открыть', 'Clear all': 'Очистить', 'Clear value': 'Очистить',
    'Decrement': 'Меньше', 'Increment': 'Больше', 'Show password text': 'Показать пароль',
    'Hide password text': 'Скрыть пароль', 'Fullscreen': 'Во весь экран', 'Close fullscreen': 'Свернуть',
    'Download as CSV': 'Скачать CSV', 'Search': 'Поиск', 'Collapse sidebar': 'Свернуть меню',
    'Expand sidebar': 'Развернуть меню', 'Copy to clipboard': 'Скопировать', 'Press Enter to submit form': 'Нажмите Enter, чтобы отправить',
    'Press Enter to apply': 'Нажмите Enter, чтобы применить', 'No results': 'Ничего не найдено', 'Sidebar': 'Меню', 'App pages': 'Разделы',
    'Link to heading': 'Ссылка на раздел', 'Upload': 'Выбрать файл', 'Browse files': 'Выбрать файл',
    'Drag and drop files here': 'Перетащите файлы сюда', 'Drag and drop a file here': 'Перетащите файл сюда',
  };
  const translate = (box) => {
    box.querySelectorAll('[aria-label],[title],[placeholder]').forEach((el) => {
      for (const a of ['aria-label', 'title', 'placeholder']) {
        const v = el.getAttribute(a);
        if (v && RU[v]) el.setAttribute(a, RU[v]);
      }
    });
    box.querySelectorAll('[data-baseweb="select"] div, [data-testid="InputInstructions"], [data-testid="stFileUploaderDropzone"] *').forEach((el) => {
      if (el.childElementCount !== 0) return;
      const t = el.textContent.trim();
      if (RU[t]) el.textContent = RU[t];
      // подпись загрузчика «200MB per file • XLS»
      else if (/MB per file/.test(t)) el.textContent = t.replace(/(\d+)MB per file/, 'до $1 МБ на файл').replace('XLS', 'формат XLS');
    });
  };
  const ruDoc = window.parent && window.parent !== window ? window.parent.document : document;
  let ruQueued = false;
  new MutationObserver(() => {
    if (ruQueued) return;
    ruQueued = true;
    requestAnimationFrame(() => { ruQueued = false; translate(ruDoc.body); });
  }).observe(ruDoc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'title'] });
  translate(ruDoc.body);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktop = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 768px)').matches;
  if (reduced) return;
  const doc = window.parent && window.parent !== window ? window.parent.document : document;
  const root = doc.documentElement;

  // ---- Прелоадер (один раз за сессию, 1,15 с): контур зуба рисуется линией, затем экран уезжает вверх ----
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

  function start({ animate, inView, scroll, press, stagger, motionValue, springValue, styleEffect }) {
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
      const els = batch;
      batch = [];
      animate(els, { opacity: [0, 1], y: [M.revealRise, 0], scale: [0.97, 1] },
        { ...M.spring, opacity: { duration: 0.5, ease: M.ease }, delay: stagger(M.revealStagger) })
        // после появления отдаём карточку CSS: подъём при наведении идёт на видеокарте, без работы скрипта
        .then(() => els.forEach((el) => el.classList.add('ilfa-shown')));
    };
    const reveal = (el) => {
      el.classList.add('ilfa-reveal');
      inView(el, () => {
        batch.push(el);
        clearTimeout(batchTimer);
        batchTimer = setTimeout(flush, 30);
      }, { amount: 0.12 });
    };

    // ---- Счётчики: число в метрике «накручивается» от 0 до значения ----
    const counted = new WeakSet();
    const countUp = (el) => {
      const node = [...el.querySelectorAll('*'), el].flatMap((n) => [...n.childNodes]).find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
      if (!node || counted.has(node)) return;
      counted.add(node);
      const text = node.nodeValue;
      const m = text.match(/\d+(?:[\s  ]\d{3})*(?:[.,]\d+)?/); // разряды через пробел, но не «1 из 30»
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

    // ---- Кнопки: заливка заходит с той стороны, откуда пришла мышь; упругое нажатие ----
    // Свой курсор и магнит кнопок убраны: они отставали от мыши и подтормаживали страницу (замер 01.12)
    const BTN = '[data-testid^="stBaseButton-primary"], [data-testid^="stBaseButton-secondary"]';
    const setupButton = (b) => {
      b.classList.add('ilfa-btn');
      b.addEventListener('pointerenter', (e) => {
        const r = b.getBoundingClientRect();
        b.style.setProperty('--fx', `${e.clientX - r.left}px`);
        b.style.setProperty('--fy', `${e.clientY - r.top}px`);
      });
      // волна от точки нажатия: создаётся только при клике, поэтому ничего не стоит в остальное время
      b.addEventListener('pointerdown', (e) => {
        const r = b.getBoundingClientRect();
        const w = doc.createElement('span');
        w.className = 'ilfa-wave';
        w.style.left = `${e.clientX - r.left}px`;
        w.style.top = `${e.clientY - r.top}px`;
        b.appendChild(w);
        animate(w, { scale: [0, 1], opacity: [0.5, 0] }, { duration: 0.6, ease: M.ease }).then(() => w.remove());
      });
      press(b, () => {
        animate(b, { scale: M.pressScale }, { duration: 0.12, ease: M.ease });
        return () => animate(b, { scale: 1 }, M.bouncy);
      });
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

    // ---- Уведомление «Сохранено»: въезжает на пружине и выпускает несколько искр ----
    const setupToast = (t) => {
      animate(t, { x: [60, 0], scale: [0.9, 1], opacity: [0, 1] }, M.bouncy);
      const r = t.getBoundingClientRect();
      for (let i = 0; i < 8; i++) {
        const s = doc.createElement('span');
        s.className = 'ilfa-burst ilfa-burst-fixed';
        s.style.left = `${r.left + 24}px`;
        s.style.top = `${r.top + r.height / 2}px`;
        doc.body.appendChild(s);
        const a = (i / 8) * Math.PI * 2;
        animate(s, { x: [0, Math.cos(a) * 46], y: [0, Math.sin(a) * 46], scale: [0, 1, 0], opacity: [1, 1, 0] },
          { duration: 0.7, ease: M.ease, delay: 0.15 }).then(() => s.remove());
      }
    };

    // ---- Подхватываем новые элементы после каждого перезапуска Streamlit ----
    const once = (el, key) => (el[key] ? false : (el[key] = true));
    const scan = () => {
      watchScroll();
      doc.querySelectorAll(CARDS).forEach((el) => once(el, '__ilfaSeen') && reveal(el));
      doc.querySelectorAll('[data-testid="stMetricValue"]').forEach((el) => once(el, '__ilfaCount') && inView(el, () => countUp(el), { amount: 0.5 }));
      doc.querySelectorAll(BTN).forEach((b) => once(b, '__ilfa') && setupButton(b));
      doc.querySelectorAll('.ilfa-tooth').forEach((t) => once(t, '__ilfa') && setupTooth(t));
      doc.querySelectorAll('[data-testid="stToast"]').forEach((t) => once(t, '__ilfa') && setupToast(t));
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
      if (root.classList.contains('ilfa-jaw-on')) return; // переход делает jaw.js (челюсти)
      const cover = doc.createElement('div');
      cover.className = 'ilfa-cover';
      doc.body.appendChild(cover);
      const total = M.pageCover + M.pageUncover;
      animate(cover, { y: ['100%', '0%', '-100%'] }, { duration: total, ease: M.ease, times: [0, M.pageCover / total, 1] })
        .then(() => cover.remove());
    }, true);


    // ---- Кольцо за курсором (только компьютер). Системный курсор остаётся, поэтому сам курсор не отстаёт.
    // Скрипт только ставит координату, плавное догоняние делает CSS-переход на видеокарте.
    // Режим (над кнопкой, над текстом) меняем по pointerover: он срабатывает при входе в элемент, а не на каждое движение ----
    // В Safari кольцо выключено: там оно улетало в сторону, а проверить Safari в нашей среде нечем (только Chrome)
    const safari = /^((?!chrome|chromium|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent);
    // Выключено перед защитой: на проекторе и тачпаде кольцо отвлекает. Включить — CURSOR_RING = true
    const CURSOR_RING = false;
    if (!CURSOR_RING || !desktop || safari) return;
    const ring = doc.createElement('div');
    ring.className = 'ilfa-ring';
    doc.body.appendChild(ring);
    doc.addEventListener('pointermove', (e) => {
      ring.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      root.classList.add('ilfa-ring-on');
    }, { passive: true });
    doc.addEventListener('pointerover', (e) => {
      const t = e.target;
      ring.dataset.mode = t.closest('a, button, [role="button"], [role="option"], [role="tab"], [data-baseweb="select"], label, .ilfa-tooth')
        ? 'link'
        : t.closest('input, textarea') ? 'text' : '';
    }, { passive: true });
    doc.addEventListener('mouseout', (e) => { if (!e.relatedTarget) root.classList.remove('ilfa-ring-on'); });
  }
})();
