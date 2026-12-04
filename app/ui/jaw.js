// Переход между страницами «челюсть» для сайта «Ильфа».
// Клик по пункту меню: челюсти выглядывают, замахиваются, быстро смыкаются, «бьют» друг о друга,
// по зубам пробегает волна, на зубах вспыхивает блеск. За закрытыми челюстями Streamlit меняет страницу,
// потом челюсти мягко раскрываются, а новая страница выезжает снизу. Анимация — Motion, только transform и opacity.
// Слой с челюстями создаётся один раз и в покое скрыт. Все числа и цвета — в объекте J ниже.
// Пока челюсти закрыты, поверх дёсен трясуче выезжают стоматологические инструменты (3 сверху, 2 снизу):
// один дотягивается до зуба и тот блестит, другой — до зуба снизу, и по нему переливается свет.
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
    close: 0.26,              // с, быстрое смыкание с разгоном
    closeEase: [0.55, 0, 0.9, 0.4],
    impact: 0.12,             // с, удар: челюсти сжимаются ещё сильнее и возвращаются
    impactPx: 7,              // px, на сколько сжимаются
    open: 0.42,               // с, мягкое раскрытие
    openEase: [0.22, 1, 0.36, 1],
    wave: true,               // волна по зубам в момент удара
    wavePx: 2.5,              // px, на сколько подпрыгивает зуб
    waveStagger: 0.015,       // с, задержка между соседними зубами
    sparkle: true,            // блеск на зубах
    sparkleTime: 0.25,        // с
    quick: { enter: 0, anticipation: 0, close: 0.18, impact: 0.08, open: 0.3 }, // быстрая версия (частые переходы, «назад»)
    tools: true,              // инструменты поверх дёсен, пока челюсти закрыты
    toolLen: 0.9,             // длина инструмента — доля свободной зоны над зубами (и под ними)
    toolGap: 0.06,            // в покое кончик не доходит до зубов на эту долю зоны
    toolsIn: 0.36,            // с, инструменты трясуче выезжают (начинают, когда челюсти почти сомкнулись)
    toolsStart: 0.6,          // доля смыкания, после которой начинают выезжать инструменты
    toolsStagger: 0.035,       // с, задержка между инструментами
    reach: 0.12,              // с, два инструмента дотягиваются до зубов
    touch: 0.36,              // с, блеск на верхнем зубе и перелив на нижнем
    toolsQuick: 0.75,         // в быстрой версии инструменты во столько раз быстрее
    toolsMinArea: 110,        // px: свободная зона меньше (низкий экран) — без инструментов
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
    bite: 0.28,               // в закрытом виде каждый ряд отступает от середины на эту долю высоты зубов:
                              // зубы смыкаются кончиками, а не прячутся друг за друга (иначе над и под зубами видны полоски).
                              // Между коронками видна тёмная полость рта (слой .ilfa-mouth), а не подложка
    colors: {
      light: { gum: '#A8C7E8', gumLight: '#CFE1F3', gumEdge: '#8FB3D9', back: '#D6E4F2', tooth: '#FFFFFF',
        toothBase: '#DCEAF5', edge: '#A8C7E8', shine: '#FFFFFF', mouth: '#2E4A68', mouthDeep: '#162A40', sparkle: '#FFFFFF', relief: 0.75,
        toolMetal: '#F4F7FA', toolDark: '#B9CBDD', toolGrip: '#A8C7E8', toolEdge: '#6F93BA', toolMirror: '#CFE1F3' },
      dark: { gum: '#2A3644', gumLight: '#3A4A5C', gumEdge: '#4C6683', back: '#1C242E', tooth: '#DCE3EA',
        toothBase: '#A9BBCD', edge: '#6F8AA6', shine: '#F4F7FA', mouth: '#0E1620', mouthDeep: '#060A10', sparkle: '#E6E9EE', relief: 0.22,
        toolMetal: '#D3DCE5', toolDark: '#7F93A8', toolGrip: '#4C6683', toolEdge: '#A9BBCD', toolMirror: '#3A4A5C' },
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
        // контур отдельно и без верхней стороны: иначе над каждым зубом у края десны видна тонкая полоска
        svgEl('path', { class: 'tooth-line',
          d: `M${x0} 0V${h * 0.42}C${x0} ${h * 0.8} ${m - c} ${h} ${m} ${h}C${m + c} ${h} ${x1} ${h * 0.8} ${x1} ${h * 0.42}V0` }),
        // блик: тонкая светлая полоска на левой стороне коронки
        svgEl('rect', { class: 'shine', x: x0 + w * 0.17, y: h * 0.2, width: w * 0.11, height: h * 0.34, rx: w * 0.055 }),
      );
      g.appendChild(tooth);
      teeth.push({ el: tooth, x: m, x0: d.x, w: d.w, h });
      gumPath += `Q${m} -2 ${d.x + d.w} 16`; // десна дугой над каждым зубом, между зубами опускается ниже
    });
    gumPath += 'L1000 0Z';
    g.append(svgEl('path', { class: 'gum', d: gumPath }),
      svgEl('path', { class: 'gum-edge', d: gumPath.replace(/^M0 0L0 16/, 'M0 16').replace(/L1000 0Z$/, '') }));
    svg.appendChild(g);
    el.append(fill, gum, svg);
    return { el, teeth };
  }

  // ---- Инструменты. Нарисованы в рамке 60×300: ручка сверху, рабочий кончик внизу (tip — его точка) ----
  // Части: g — рукоятка, m — металл, d — тёмный металл, mi — зеркало, ln — насечки, st — металлический стержень, hl — блик
  const grip = (h) => [['rect', { class: 'g', x: 19, y: 0, width: 22, height: h, rx: 11 }],
    ['path', { class: 'ln', d: 'M19 34H41M19 46H41M19 58H41M19 70H41M19 82H41' }]];
  const TOOL_SHAPES = {
    mirror: { tip: [30, 298], parts: [...grip(190), ['path', { class: 'm', d: 'M24 186L27.5 248H32.5L36 186Z' }],
      ['circle', { class: 'm', cx: 30, cy: 270, r: 28 }], ['circle', { class: 'mi', cx: 30, cy: 270, r: 21 }],
      ['path', { class: 'hl', d: 'M16 266Q20 252 34 249' }]] },
    probe: { tip: [47, 292], parts: [...grip(200), ['path', { class: 'm', d: 'M22 196L27 216H33L38 196Z' }],
      ['path', { class: 'st', d: 'M30 214L30 258Q30 292 48 292Q58 290 55 277' }]] },
    drill: { tip: [36, 299], parts: [['path', { class: 'g', d: 'M12 0H48L42 198H18Z' }],
      ['path', { class: 'ln', d: 'M15 150H45M16 166H44M17 182H43' }], ['path', { class: 'm', d: 'M20 196H40L37 242H23Z' }],
      ['rect', { class: 'm', x: 13, y: 238, width: 38, height: 26, rx: 11 }], ['path', { class: 'st thin', d: 'M36 264V293' }],
      ['circle', { class: 'd', cx: 36, cy: 296, r: 4.5 }], ['path', { class: 'hl', d: 'M19 20L18 130' }]] },
    tweezers: { tip: [30.5, 296], parts: [['path', { class: 'st wide', d: 'M22 8L26 160Q28 232 30.5 294' }],
      ['path', { class: 'st wide', d: 'M38 8L34 160Q32 232 30.5 294' }], ['rect', { class: 'd', x: 16, y: 0, width: 28, height: 18, rx: 8 }],
      ['path', { class: 'ln', d: 'M20 62H40M20 74H40M20 86H40' }]] },
    scaler: { tip: [44, 287], parts: [...grip(196), ['path', { class: 'm', d: 'M22 192L27 214H33L38 192Z' }],
      ['path', { class: 'st', d: 'M30 212C30 250 13 256 18 276C21 291 38 295 45 283' }]] },
  };
  // Где стоят: x — доля ширины экрана, a — наклон, градусов; active — что делает с зубом (shine — блеск, sheen — перелив)
  const TOOL_SET = [
    { shape: 'mirror', bottom: false, x: 0.15, a: -16 },
    { shape: 'probe', bottom: false, x: 0.42, a: 7, active: 'shine' },
    { shape: 'drill', bottom: false, x: 0.8, a: 15 },
    { shape: 'tweezers', bottom: true, x: 0.27, a: 13 },
    { shape: 'scaler', bottom: true, x: 0.63, a: -9, active: 'sheen' },
  ];
  function tool(spec) {
    const el = doc.createElement('div');
    el.className = 'ilfa-tool';
    const svg = svgEl('svg', { viewBox: '0 0 60 300' });
    const g = svgEl('g', spec.bottom ? { transform: 'matrix(1 0 0 -1 0 300)' } : {}); // нижние — кончиком вверх
    TOOL_SHAPES[spec.shape].parts.forEach(([tag, attrs]) => {
      if (attrs.class.startsWith('st')) g.appendChild(svgEl(tag, { ...attrs, class: attrs.class.replace('st', 'st-e') })); // обводка стержня
      g.appendChild(svgEl(tag, attrs));
    });
    svg.appendChild(g);
    el.appendChild(svg);
    return { ...spec, el, tip: TOOL_SHAPES[spec.shape].tip };
  }

  let layer, mouth, top, bot, sparks = [], tools = [], toolBox, glow, star, sheen, sheenBar;
  if (!lite) {
    layer = doc.createElement('div');
    layer.className = 'ilfa-jaws';
    layer.setAttribute('aria-hidden', 'true');
    const c = J.colors[root.dataset.theme === 'dark' ? 'dark' : 'light'];
    const vars = { gum: c.gum, 'gum-light': c.gumLight, 'gum-edge': c.gumEdge, back: c.back, tooth: c.tooth, 'tooth-base': c.toothBase,
      edge: c.edge, shine: c.shine, mouth: c.mouth, 'mouth-deep': c.mouthDeep, sparkle: c.sparkle, teeth: J.teethHeight, overlap: J.overlap + 'px',
      relief: c.relief, 'tool-metal': c.toolMetal, 'tool-dark': c.toolDark, 'tool-grip': c.toolGrip, 'tool-edge': c.toolEdge, 'tool-mirror': c.toolMirror };
    Object.entries(vars).forEach(([k, v]) => layer.style.setProperty('--jaw-' + k, v));
    mouth = doc.createElement('div');
    mouth.className = 'ilfa-mouth';
    top = jaw(false);
    bot = jaw(true);
    layer.append(mouth, top.el, bot.el);
    if (J.tools) {
      toolBox = doc.createElement('div');
      toolBox.className = 'ilfa-tools';
      tools = TOOL_SET.map(tool);
      tools.forEach((d) => toolBox.appendChild(d.el));
      glow = doc.createElement('div');
      glow.className = 'ilfa-glow';
      star = doc.createElement('div');
      star.className = 'ilfa-spark ilfa-spark-big';
      sheen = doc.createElement('div');
      sheen.className = 'ilfa-sheen';
      sheenBar = doc.createElement('i');
      sheen.appendChild(sheenBar);
      layer.append(sheen, toolBox, glow, star); // блик и перелив — поверх зубов, инструменты — поверх всего
    }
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

  // ---- Инструменты: раскладка под текущий экран. Всё в px экрана при закрытых челюстях ----
  // Кончик инструмента после поворота на a градусов вокруг ручки (верхние крутятся вокруг верхнего края, нижние — нижнего)
  function tipOffset(d, L, Wt) {
    const r = (d.a * Math.PI) / 180, dx = ((d.tip[0] - 30) / 60) * Wt, dy = (d.tip[1] / 300) * L;
    return d.bottom ? [dx * Math.cos(r) + dy * Math.sin(r), dx * Math.sin(r) - dy * Math.cos(r)]
      : [dx * Math.cos(r) - dy * Math.sin(r), dx * Math.sin(r) + dy * Math.cos(r)];
  }
  function layoutTools(W, H, teethPx, c) {
    const G = H / 2 - teethPx / 2 - c; // свободная зона над зубами (и под ними), когда челюсти сомкнуты
    if (!tools.length || G < J.toolsMinArea) return null;
    const L = Math.min(G * J.toolLen, 520), Wt = L * 0.2, gap = G * J.toolGap;
    const near = (teeth, fx) => teeth.reduce((b, d) => (Math.abs(d.x / 1000 * W - fx * W) < Math.abs(b.x / 1000 * W - fx * W) ? d : b));
    return tools.map((d) => {
      const [ox, oy] = tipOffset(d, L, Wt);
      let x0 = d.x * W, reach = null, target = null;
      const originY = d.bottom ? H : 0;
      if (d.active) { // кончик точно над зубом: верхний инструмент — к верхнему зубу, нижний — к нижнему
        const tooth = near(d.bottom ? bot.teeth : top.teeth, d.x), th = (tooth.h / 100) * teethPx;
        const tx = (tooth.x / 1000) * W, ty = d.bottom ? H / 2 + teethPx / 2 + c - th * 0.62 : H / 2 - teethPx / 2 - c + th * 0.62;
        x0 = tx - ox;
        reach = ty - (originY + oy);
        target = { tooth, x: tx, y: ty, th };
      }
      const rest = (d.bottom ? H - G + gap : G - gap) - (originY + oy);
      Object.assign(d.el.style, { width: Wt + 'px', height: L + 'px', left: x0 - Wt / 2 + 'px', top: d.bottom ? H - L + 'px' : '0px',
        transformOrigin: d.bottom ? '50% 100%' : '50% 0', opacity: '1' });
      const off = d.bottom ? L * 1.15 : -L * 1.15;
      d.el.style.transform = pose(off, d.a); // до старта — за краем экрана, чтобы не мелькнул
      return { d, rest, reach, target, off, dir: d.bottom ? -1 : 1 };
    });
  }
  const pose = (y, a) => `translateY(${y}px) rotate(${a}deg)`;
  // Выезд с дрожью: проскакивает дальше, отскакивает, мелко трясётся и встаёт
  function toolsIn(lay, k, animate, start) {
    return Promise.all(lay.map(({ d, rest, off, dir }, i) => track(animate(d.el, {
      transform: [pose(off, d.a), pose(rest + dir * 14, d.a - 4), pose(rest - dir * 7, d.a + 3), pose(rest + dir * 4, d.a - 2),
        pose(rest - dir * 2, d.a + 1), pose(rest, d.a)],
    }, { duration: t(J.toolsIn * k), delay: start + t(i * J.toolsStagger * k), times: [0, 0.45, 0.62, 0.76, 0.88, 1], ease: 'easeOut' }))));
  }
  // Два инструмента дотягиваются до зубов: верхний зуб блестит, по нижнему переливается свет
  async function toolsTouch(lay, k, animate) {
    const active = lay.filter((x) => x.reach !== null);
    await Promise.all(active.map(({ d, rest, reach, dir }) => track(animate(d.el,
      { transform: [pose(rest, d.a), pose(reach + dir * 3, d.a), pose(reach, d.a)] }, { duration: t(J.reach * k), ease: 'easeOut' }))));
    const W = layer.clientWidth, H = layer.clientHeight;
    const fx = [];
    active.forEach(({ d, reach, dir, target }) => {
      fx.push(animate(d.el, { transform: [pose(reach, d.a), pose(reach - dir * 5, d.a - 1), pose(reach, d.a)] }, // лёгкое касание
        { duration: t(0.16 * k), ease: 'easeOut' }));
      if (d.active === 'shine') {
        [glow, star].forEach((el) => { el.style.left = target.x + 'px'; el.style.top = target.y + 'px'; });
        fx.push(animate(glow, { opacity: [0, 1, 0], transform: ['scale(0.3)', 'scale(1.1)', 'scale(1.5)'] }, { duration: t(J.touch * k), ease: 'easeOut' }));
        fx.push(animate(star, { opacity: [0, 1, 0], transform: ['scale(0) rotate(0deg)', 'scale(1.7) rotate(45deg)', 'scale(0.3) rotate(90deg)'] },
          { duration: t(J.touch * k), ease: 'easeOut' }));
        sparks.forEach((el, i) => { // и две маленькие звёздочки рядом, чуть позже
          el.style.left = target.x + (i ? 0.32 : -0.36) * target.th + 'px';
          el.style.top = target.y + (i ? 0.3 : -0.28) * target.th + 'px';
          fx.push(animate(el, { opacity: [0, 1, 0], transform: ['scale(0)', 'scale(1)', 'scale(0.3)'] },
            { duration: t(J.touch * k * 0.7), delay: t((0.08 + i * 0.07) * k), ease: 'easeOut' }));
        });
      } else {
        const tooth = target.tooth;
        Object.assign(sheen.style, { left: ((tooth.x0 + 3) / 1000) * W + 'px', width: ((tooth.w - 6) / 1000) * W + 'px',
          top: target.y - target.th * 0.38 + 'px', height: target.th * 0.98 + 'px' });
        fx.push(animate(sheen, { opacity: [0, 1, 1, 0] }, { duration: t(J.touch * k), times: [0, 0.15, 0.75, 1] }));
        fx.push(animate(sheenBar, { transform: ['translateX(-130%) skewX(-14deg)', 'translateX(240%) skewX(-14deg)'] },
          { duration: t(J.touch * k), ease: 'easeInOut' }));
      }
    });
    await Promise.all(fx.map(track));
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

    // Закрытое положение: верхний ряд на c выше середины, нижний на c ниже. Подложка — только за десной:
    // за зубами и между ними видна полость рта, поэтому ряды не обрезают друг друга ровной линией
    const c = Math.round(teethPx * J.bite);
    layer.style.setProperty('--jaw-overlap', 1 - teethPx / 2 + 'px');
    const lay = layoutTools(layer.clientWidth, H, teethPx, c);
    const k = quick ? J.toolsQuick : 1;
    const toolsStart = t(T.enter + T.anticipation + T.close) * J.toolsStart; // когда челюсти почти закрыли страницу
    const entered = lay ? toolsIn(lay, k, animate, toolsStart) : Promise.resolve();

    // 1–2. Выглядывают, замах, быстрое смыкание с разгоном. Ключевые кадры одной анимации: без пауз между частями
    const peek = teethPx * J.peek;
    const closeTotal = t(T.enter + T.anticipation + T.close);
    const k1 = T.enter / (T.enter + T.anticipation + T.close), k2 = (T.enter + T.anticipation) / (T.enter + T.anticipation + T.close);
    const path = (dir) => quick
      ? [y(-dir * half), y(-dir * c)]
      : [y(-dir * half), y(-dir * (half - peek)), y(-dir * (half - peek + J.anticipationPx)), y(-dir * c)];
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
      animate(top.el, { transform: [y(-c), y(-c + J.impactPx), y(-c)] }, hit),
      animate(bot.el, { transform: [y(c), y(c - J.impactPx), y(c)] }, hit),
      animate(mouth, { opacity: [0.92, 1, 0.96] }, { duration: t(T.impact) }), // полость рта видна, пока челюсти закрыты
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

    // Ждём новую страницу и заодно показываем инструменты: страница строится в это же время
    layer.dataset.phase = 'wait';
    const shown = lay ? entered.then(() => toolsTouch(lay, k, animate)) : Promise.resolve();
    await Promise.all([pageReady(link, since), shown]);
    const blocks = revealBlocks();

    // 6. Мягкое раскрытие; одновременно выезжает новая страница и переезжает подсветка в меню
    layer.dataset.phase = 'open';
    const soft = { duration: t(T.open), ease: J.openEase };
    playReveal(blocks, animate, stagger);
    slidePill(from, animate);
    const away = (lay || []).map(({ d, rest, reach }) => { // инструменты уезжают вместе со своими челюстями
      const from = d.active ? reach : rest;
      return track(animate(d.el, { transform: [pose(from, d.a), pose(from + (d.bottom ? half : -half), d.a)] }, soft));
    });
    await Promise.all([
      track(animate(mouth, { opacity: [0.96, 0] }, { duration: t(T.open * 0.55), ease: 'easeOut' })),
      track(animate(top.el, { transform: [y(-c), y(-half)] }, soft)),
      track(animate(bot.el, { transform: [y(c), y(half)] }, soft)),
      ...away,
    ]);
    finish(main);
  }

  function finish(main) {
    running.forEach((a) => a.stop && a.stop());
    running = [];
    top.el.style.willChange = bot.el.style.willChange = mouth.style.willChange = 'auto';
    top.el.style.transform = bot.el.style.transform = mouth.style.opacity = '';
    tools.forEach((d) => { d.el.style.transform = ''; d.el.style.opacity = '0'; });
    [glow, star, sheen].forEach((el) => { if (el) { el.style.opacity = ''; el.style.transform = ''; } });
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
