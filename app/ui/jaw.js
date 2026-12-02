// Переход между страницами «челюсть» для сайта «Ильфа».
// Клик по пункту меню: челюсти выглядывают, замахиваются, быстро смыкаются, «бьют» друг о друга,
// по зубам пробегает волна, на зубах вспыхивает блеск. За закрытыми челюстями Streamlit меняет страницу,
// потом челюсти мягко раскрываются, а новая страница выезжает снизу. Анимация — Motion, только transform и opacity.
// Слой с челюстями создаётся один раз и в покое скрыт. Все числа и цвета — в объекте J ниже.
// Отладка: добавьте к адресу ?jawdebug=1 — всё пойдёт в 5 раз медленнее.
// Важно: не писать в этом файле HTML-теги внутри строк и комментариев: Streamlit тогда вырезает весь скрипт.
(() => {
  if (window.__ilfaJaw) return;
  window.__ilfaJaw = true;
  const win = window.parent && window.parent !== window ? window.parent : window;
  const doc = win.document, root = doc.documentElement;
  root.classList.add('ilfa-jaw-on'); // по этому классу motion.js не показывает свою старую плашку перехода

  // ===== Все настройки перехода: меняйте здесь =====
  const J = {
    slow: /[?&]jawdebug=1(&|$)/.test(win.location.search) ? 5 : 1, // ?jawdebug=1 — в 5 раз медленнее
    enter: 0.12,              // с, челюсти выглядывают из-за краёв экрана
    peek: 0.9,                // насколько выглядывают: доля высоты ряда зубов
    anticipation: 0.08,       // с, замах: челюсти чуть расходятся перед укусом
    anticipationPx: 12,       // px, на сколько расходятся
    close: 0.22,              // с, быстрое смыкание с разгоном
    closeEase: [0.55, 0, 0.9, 0.4],
    impact: 0.12,             // с, удар: челюсти сжимаются ещё сильнее и возвращаются
    impactPx: 7,              // px, на сколько сжимаются
    open: 0.36,               // с, мягкое раскрытие
    openEase: [0.22, 1, 0.36, 1],
    wave: true,               // волна по зубам в момент удара
    wavePx: 2.5,              // px, на сколько подпрыгивает зуб
    waveStagger: 0.015,       // с, задержка между соседними зубами
    sparkle: true,            // блеск на зубах
    sparkleTime: 0.25,        // с
    quick: { enter: 0, anticipation: 0, close: 0.16, impact: 0.08, open: 0.26 }, // быстрая версия (частые переходы, «назад»)
    quickWithin: 3000,        // мс: новый переход раньше этого после прошлого — быстрая версия
    maxWait: 1500,            // мс, дольше челюсти закрытыми не держим, даже если страница ещё строится
    revealPx: 12,             // px, новая страница выезжает снизу
    revealTime: 0.35,         // с
    revealStagger: 0.04,      // с, задержка между первыми блоками
    revealFirst: 6,           // сколько первых блоков идут по очереди, остальные появляются сразу
    pillTime: 0.35,           // с, подсветка активного пункта меню переезжает на новый пункт
    toothWidth: 140,          // px, примерная ширина зуба: на широком экране зубов больше, чтобы они не растягивались
    teethMin: 8, teethMax: 16, // сколько зубов в верхнем ряду (в нижнем на один больше: прикус со сдвигом)
    teethHeight: 'clamp(64px, 10vw, 132px)', // высота ряда зубов
    overlap: 3,               // px, челюсти заходят друг на друга: посередине нет щели
    colors: {
      light: { gum: '#A8C7E8', gumLight: '#CFE1F3', gumEdge: '#8FB3D9', back: '#D6E4F2', tooth: '#FFFFFF',
        toothBase: '#DCEAF5', edge: '#A8C7E8', shine: '#FFFFFF', mouth: '#2E4A68', mouthDeep: '#162A40', sparkle: '#FFFFFF' },
      dark: { gum: '#2A3644', gumLight: '#3A4A5C', gumEdge: '#4C6683', back: '#1C242E', tooth: '#DCE3EA',
        toothBase: '#A9BBCD', edge: '#6F8AA6', shine: '#F4F7FA', mouth: '#0E1620', mouthDeep: '#060A10', sparkle: '#E6E9EE' },
    },
  };
  // Уменьшение движения в системе или слабый процессор: без челюстей, только быстрое проявление страницы
  const lite = win.matchMedia('(prefers-reduced-motion: reduce)').matches || (navigator.hardwareConcurrency || 4) <= 2;
  const phone = win.innerWidth <= 768;
  const LINK = '[data-testid="stSidebarNavLink"]';
  const NS = 'http://www.w3.org/2000/svg';
  const frame = () => new Promise((r) => win.requestAnimationFrame(r));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const t = (s) => s * J.slow; // секунды с учётом режима отладки

  // ---- Зубы. Форма по месту в ряду: в центре резцы, дальше клыки острее, по краям моляры шире и ниже ----
  const TYPES = {
    incisor: { w: 1.15, h: 92, tip: 0.35 },
    lateral: { w: 0.95, h: 86, tip: 0.35 },
    canine: { w: 0.92, h: 97, tip: 0.9 },
    premolar: { w: 1.0, h: 80, tip: 0.3 },
    molar: { w: 1.22, h: 72, tip: 0.08 },
  };
  const SIDE = ['lateral', 'canine', 'premolar'];
  // верхний ряд: два центральных резца по бокам от середины; нижний: резец ровно посередине — зубы входят в щели
  function row(bottom, n) {
    const kinds = (k) => Array.from({ length: k }, (_, i) => (i === 0 ? 'incisor' : SIDE[i - 1] || 'molar'));
    const half = kinds(bottom ? n / 2 + 1 : n / 2);
    const list = bottom ? [...half.slice(1).reverse(), ...half] : [...half.slice().reverse(), ...half];
    const total = list.reduce((s, k) => s + TYPES[k].w, 0);
    let x = 0;
    return list.map((k) => { const w = (TYPES[k].w / total) * 1000; const tooth = { ...TYPES[k], x, w }; x += w; return tooth; });
  }
  const svgEl = (tag, attrs) => {
    const el = doc.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  };
  // Одна челюсть: подложка до середины экрана (+overlap), десна (div) и ряд зубов (SVG: зубы, блики, край десны)
  function jaw(bottom) {
    const el = doc.createElement('div');
    el.className = 'ilfa-jaw ' + (bottom ? 'ilfa-jaw-b' : 'ilfa-jaw-t');
    const fill = doc.createElement('div');
    fill.className = 'ilfa-jaw-fill';
    const gum = doc.createElement('div');
    gum.className = 'ilfa-gum';
    const svg = svgEl('svg', { viewBox: '0 0 1000 100', preserveAspectRatio: 'none' });
    const id = bottom ? 'ilfa-tb' : 'ilfa-tt';
    // заливка зуба: у основания голубоватая, к кончику белая (обычный градиент без прозрачности)
    const defs = svgEl('defs', {});
    const grad = svgEl('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 });
    grad.append(svgEl('stop', { offset: 0, style: 'stop-color: var(--jaw-tooth-base)' }),
      svgEl('stop', { offset: 0.38, style: 'stop-color: var(--jaw-tooth)' }));
    defs.appendChild(grad);
    svg.appendChild(defs);
    const g = svgEl('g', bottom ? { transform: 'matrix(1 0 0 -1 0 100)' } : {});
    const teeth = [];
    let gumPath = 'M0 0L0 16';
    const n = Math.max(J.teethMin, Math.min(J.teethMax, 2 * Math.round(win.innerWidth / J.toothWidth / 2)));
    row(bottom, n).forEach((d) => {
      const x0 = d.x + 3, x1 = d.x + d.w - 3, m = d.x + d.w / 2, w = d.w, h = d.h, c = w * (0.42 - 0.3 * d.tip);
      const tooth = svgEl('g', { class: 'ilfa-tooth' });
      tooth.append(
        svgEl('path', { class: 'tooth', fill: `url(#${id})`,
          d: `M${x0} 0V${h * 0.42}C${x0} ${h * 0.8} ${m - c} ${h} ${m} ${h}C${m + c} ${h} ${x1} ${h * 0.8} ${x1} ${h * 0.42}V0Z` }),
        // блик: тонкая светлая полоска на левой стороне коронки
        svgEl('rect', { class: 'shine', x: x0 + w * 0.17, y: h * 0.2, width: w * 0.11, height: h * 0.34, rx: w * 0.055 }),
      );
      g.appendChild(tooth);
      teeth.push({ el: tooth, x: m });
      gumPath += `Q${m} -2 ${d.x + d.w} 16`; // десна дугой над каждым зубом, между зубами опускается ниже
    });
    gumPath += 'L1000 0Z';
    g.append(svgEl('path', { class: 'gum', d: gumPath }),
      svgEl('path', { class: 'gum-edge', d: gumPath.replace(/^M0 0L0 16/, 'M0 16').replace(/L1000 0Z$/, '') }));
    svg.appendChild(g);
    el.append(fill, gum, svg);
    return { el, teeth };
  }

  let layer, mouth, top, bot, sparks = [];
  if (!lite) {
    layer = doc.createElement('div');
    layer.className = 'ilfa-jaws';
    layer.setAttribute('aria-hidden', 'true');
    const c = J.colors[root.dataset.theme === 'dark' ? 'dark' : 'light'];
    const vars = { gum: c.gum, 'gum-light': c.gumLight, 'gum-edge': c.gumEdge, back: c.back, tooth: c.tooth, 'tooth-base': c.toothBase,
      edge: c.edge, shine: c.shine, mouth: c.mouth, 'mouth-deep': c.mouthDeep, sparkle: c.sparkle, teeth: J.teethHeight, overlap: J.overlap + 'px' };
    Object.entries(vars).forEach(([k, v]) => layer.style.setProperty('--jaw-' + k, v));
    mouth = doc.createElement('div');
    mouth.className = 'ilfa-mouth';
    top = jaw(false);
    bot = jaw(true);
    layer.append(mouth, top.el, bot.el);
    for (let i = 0; i !== 2; i++) {
      const s = doc.createElement('div');
      s.className = 'ilfa-spark';
      layer.appendChild(s);
      sparks.push(s);
    }
    doc.body.appendChild(layer);
  }

  // Новая страница готова, когда выбран её пункт меню (если он известен) и Streamlit закончил её строить.
  // Дольше maxWait не ждём: раскрываем как есть, Streamlit сам покажет заглушки недогруженных блоков
  async function pageReady(link, since) {
    const t0 = performance.now();
    while (performance.now() - t0 < J.maxWait * J.slow) {
      await frame();
      const state = doc.querySelector('[data-testid="stApp"]')?.getAttribute('data-test-script-state');
      const picked = link ? link.getAttribute('aria-current') === 'page' : performance.now() - since > 150;
      if (picked && state === 'notRunning') break;
    }
    await frame(); // два кадра подряд: новая страница уже нарисована
    await frame();
  }

  // ---- Подсветка активного пункта меню переезжает со старого места на новое (только компьютер) ----
  function pillFrom() {
    const a = doc.querySelector(`${LINK}[aria-current="page"]`);
    const r = a && a.getBoundingClientRect();
    return r && r.width && !phone ? r : null;
  }
  function slidePill(from, animate) {
    const a = doc.querySelector(`${LINK}[aria-current="page"]`);
    const box = a && a.closest('[data-testid="stSidebarNav"]');
    if (!from || !box) return;
    const to = a.getBoundingClientRect(), b = box.getBoundingClientRect();
    const pill = doc.createElement('div');
    pill.className = 'ilfa-nav-pill';
    Object.assign(pill.style, { left: to.left - b.left + 'px', top: to.top - b.top + box.scrollTop + 'px', width: to.width + 'px', height: to.height + 'px' });
    box.appendChild(pill);
    root.classList.add('ilfa-pill-move');
    animate(pill, { transform: [`translateY(${from.top - to.top}px)`, 'translateY(0px)'] }, { duration: t(J.pillTime), ease: J.openEase })
      .then(() => { pill.remove(); root.classList.remove('ilfa-pill-move'); });
  }

  // ---- Новая страница: первые блоки выезжают на 12 px снизу по очереди, остальные появляются сразу ----
  function revealBlocks() {
    const list = doc.querySelector('[data-testid="stMainBlockContainer"] [data-testid="stVerticalBlock"]');
    const blocks = list ? [...list.children].slice(0, J.revealFirst) : [];
    blocks.forEach((el) => { el.style.opacity = '0'; });
    return blocks;
  }
  function playReveal(blocks, animate, stagger) {
    if (!blocks.length) return;
    animate(blocks, { opacity: [0, 1], transform: [`translateY(${J.revealPx}px)`, 'translateY(0px)'] },
      { duration: t(J.revealTime), ease: J.openEase, delay: stagger(t(J.revealStagger)) })
      .then(() => blocks.forEach((el) => { el.style.opacity = ''; el.style.transform = ''; })); // transform не оставляем: он ломает position: fixed внутри
  }

  let busy = false, pass = false, pending = null, lastEnd = -1e9, running = [];
  const go = (link) => { pass = true; link.click(); pass = false; }; // настоящий клик: Streamlit меняет страницу сам
  const track = (a) => { running.push(a); return a; };

  // Полный переход. link = пункт меню; без него (кнопки «назад» и «вперёд») Streamlit уже меняет страницу сам
  async function bite(link, quick) {
    busy = true;
    const { animate, stagger } = win.Motion;
    const T = quick ? { ...J, ...J.quick } : J;
    const H = layer.clientHeight, half = top.el.offsetHeight, teethPx = half * 2 - H; // высота ряда зубов в px
    const y = (v) => `translateY(${v}px)`;
    const from = pillFrom();
    const since = performance.now();
    root.classList.add('ilfa-jawing');
    layer.classList.add('ilfa-jaws-on');
    top.el.style.willChange = bot.el.style.willChange = mouth.style.willChange = 'transform, opacity';
    layer.dataset.phase = 'close'; // фаза видна в разметке: по ней удобно мерить плавность

    // 1–2. Выглядывают, замах, быстрое смыкание с разгоном. Ключевые кадры одной анимации: без пауз между частями
    const peek = teethPx * J.peek;
    const closeTotal = t(T.enter + T.anticipation + T.close);
    const k1 = T.enter / (T.enter + T.anticipation + T.close), k2 = (T.enter + T.anticipation) / (T.enter + T.anticipation + T.close);
    const path = (dir) => quick
      ? [y(-dir * half), y(0)]
      : [y(-dir * half), y(-dir * (half - peek)), y(-dir * (half - peek + J.anticipationPx)), y(0)];
    const opts = quick ? { duration: closeTotal, ease: J.closeEase }
      : { duration: closeTotal, times: [0, k1, k2, 1], ease: [J.openEase, 'easeInOut', J.closeEase] };
    await Promise.all([
      track(animate(top.el, { transform: path(1) }, opts)),
      track(animate(bot.el, { transform: path(-1) }, opts)),
      track(animate(mouth, { opacity: [0, 0, 0.92] }, { duration: closeTotal, times: [0, 0.55, 1] })), // рот темнеет между зубами
    ]);

    // 3–5. Удар, волна по зубам, блеск. Экран закрыт: прокрутка наверх и блок прокрутки
    layer.dataset.phase = 'impact';
    const main = doc.querySelector('[data-testid="stMain"]');
    if (main) { main.scrollTop = 0; main.style.overflow = 'hidden'; }
    const hit = { duration: t(T.impact), ease: 'easeOut' };
    const steps = [
      animate(top.el, { transform: [y(0), y(J.impactPx), y(0)] }, hit),
      animate(bot.el, { transform: [y(0), y(-J.impactPx), y(0)] }, hit),
      animate(mouth, { opacity: [0.92, 0] }, { duration: t(T.impact) }),
    ];
    if (J.wave && !quick) {
      const order = (teeth) => teeth.slice().sort((a, b) => a.x - b.x).map((d) => d.el); // слева направо
      const wave = (els, dir) => animate(els, { transform: [y(0), y(-dir * J.wavePx), y(0)] },
        { duration: t(0.14), ease: 'easeOut', delay: stagger(t(J.waveStagger)) });
      steps.push(wave(order(top.teeth), 1), wave(order(bot.teeth), -1));
    }
    if (J.sparkle && !quick) {
      const W = layer.clientWidth;
      [[0.36, -0.3], [0.63, 0.22]].forEach(([fx, fy], i) => {
        sparks[i].style.left = W * fx + 'px';
        sparks[i].style.top = H / 2 + teethPx * fy + 'px';
        steps.push(animate(sparks[i], { opacity: [0, 1, 0], transform: ['scale(0)', 'scale(1.15)', 'scale(0.4)'] },
          { duration: t(J.sparkleTime), delay: t(0.03 + i * 0.07), ease: 'easeOut' }));
      });
    }
    // Ждём только сам удар (волна и блеск доигрывают дальше), затем отправляем переход:
    // перестройка страницы занимает процессор, и удар дёргался бы, если отправить раньше
    await Promise.all(steps.map(track).slice(0, 3));
    if (link) go(link);

    // Ждём новую страницу и готовим её появление
    layer.dataset.phase = 'wait';
    await pageReady(link, since);
    const blocks = revealBlocks();

    // 6. Мягкое раскрытие; одновременно выезжает новая страница и переезжает подсветка в меню
    layer.dataset.phase = 'open';
    const soft = { duration: t(T.open), ease: J.openEase };
    playReveal(blocks, animate, stagger);
    slidePill(from, animate);
    await Promise.all([
      track(animate(top.el, { transform: [y(0), y(-half)] }, soft)),
      track(animate(bot.el, { transform: [y(0), y(half)] }, soft)),
    ]);
    finish(main);
  }

  function finish(main) {
    running.forEach((a) => a.stop && a.stop());
    running = [];
    top.el.style.willChange = bot.el.style.willChange = mouth.style.willChange = 'auto';
    top.el.style.transform = bot.el.style.transform = mouth.style.opacity = '';
    if (main) main.style.overflow = '';
    layer.classList.remove('ilfa-jaws-on');
    layer.dataset.phase = '';
    root.classList.remove('ilfa-jawing');
    lastEnd = performance.now();
    busy = false;
    // фокус на заголовок новой страницы: клавиатура и скринридер продолжают с начала страницы
    const h1 = doc.querySelector('[data-testid="stMain"] h1');
    if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus({ preventScroll: true }); }
    // второй клик во время анимации не прерывает её: выполняем его сейчас
    const next = pending;
    pending = null;
    if (next && next.isConnected && next.getAttribute('aria-current') !== 'page') start(next);
  }

  async function fade(link) {
    busy = true;
    root.classList.add('ilfa-fading');
    await frame(); // не внутри исходного клика: повторный click() по той же ссылке браузер бы проигнорировал
    if (link) go(link);
    await pageReady(link, performance.now());
    root.classList.add('ilfa-fade-in');
    root.classList.remove('ilfa-fading');
    await wait(150);
    root.classList.remove('ilfa-fade-in');
    busy = false;
  }

  function start(link, fromHistory) {
    const quick = fromHistory || performance.now() - lastEnd < J.quickWithin;
    (lite ? fade(link) : bite(link, quick)).catch(() => {
      if (!lite) finish(doc.querySelector('[data-testid="stMain"]'));
      busy = false;
    });
  }

  // Перехватываем клик по пункту меню раньше Streamlit. Тот же пункт — ничего; во время анимации запоминаем последний клик.
  // Кнопка «Выйти» работает как раньше, без челюстей
  doc.addEventListener('click', (e) => {
    if (pass) return;
    const link = e.target.closest && e.target.closest(LINK);
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (!lite && !win.Motion) return; // Motion ещё не загрузился: обычный переход
    if (link.getAttribute('aria-current') === 'page' && !busy) return;
    e.preventDefault();
    e.stopPropagation();
    if (busy) { pending = link; return; }
    start(link);
  }, true);
  // Кнопки браузера «назад» и «вперёд»: Streamlit меняет страницу сам, мы играем быструю версию поверх
  win.addEventListener('popstate', () => { if (!busy && (lite || win.Motion)) start(null, true); });
})();
