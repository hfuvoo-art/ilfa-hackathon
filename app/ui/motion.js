// Моушн для сайта «Ильфа»: то, что нельзя сделать одним CSS. Подключается в Home.py через st.html.
// Streamlit перезапускает Home.py при каждом действии, поэтому скрипт ставится один раз (флаг window.__ilfaMotion),
// а новые элементы страницы подхватывает MutationObserver.
// Анимируем только transform и opacity. При prefers-reduced-motion скрипт ничего не делает.
(() => {
  if (window.__ilfaMotion) return;
  window.__ilfaMotion = true;

  // ===== Все числа анимаций: меняйте здесь =====
  const M = {
    ease: 'cubic-bezier(0.22, 1, 0.36, 1)', // главная кривая: быстрый старт, мягкое торможение
    preloaderDraw: 900,     // мс, зуб рисуется линией
    preloaderCurtain: 600,  // мс, экран уезжает вверх, как штора
    revealStagger: 100,     // мс, задержка между карточками в «волне»
    counterTime: 1500,      // мс, «накрутка» чисел в метриках
    cursorLag: 0.18,        // 0..1, чем меньше, тем сильнее круг курсора отстаёт от точки
    magnetPull: 0.25,       // доля смещения кнопки к курсору (магнит)
    pageCover: 350,         // мс, плашка заезжает снизу при переходе между страницами
    pageUncover: 450,       // мс, плашка уезжает вверх
  };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktop = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 768px)').matches;
  if (reduced) return;
  const doc = window.parent && window.parent !== window ? window.parent.document : document;
  const root = doc.documentElement;
  root.classList.add('ilfa-motion');

  // ---- Прелоадер (один раз за сессию, до 1,5 с): контур зуба рисуется линией, затем экран уезжает вверх ----
  if (!sessionStorage.getItem('ilfaPreloaded')) {
    sessionStorage.setItem('ilfaPreloaded', '1');
    const pre = doc.createElement('div');
    pre.className = 'ilfa-preloader';
    // SVG собираем через createElementNS: если вставить разметку строкой, Streamlit вырезает весь скрипт при очистке HTML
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
    path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: M.preloaderDraw, easing: M.ease, fill: 'forwards' });
    pre.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }],
      { duration: M.preloaderCurtain, delay: M.preloaderDraw, easing: M.ease, fill: 'forwards' })
      .onfinish = () => pre.remove();
  }

  // ---- Появление при скролле: карточки и графики выезжают волной, когда попадают в экран ----
  const CARDS = '[data-testid="stLayoutWrapper"] > [data-testid="stVerticalBlock"], [data-testid="stMetric"], [data-testid="stPlotlyChart"], [data-testid="stExpander"]';
  let wave = 0, waveTimer;
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      // элементы, попавшие в экран одновременно, получают задержку по очереди (волна слева направо)
      e.target.style.transitionDelay = `${wave++ * M.revealStagger}ms`;
      e.target.classList.add('ilfa-in');
      clearTimeout(waveTimer);
      waveTimer = setTimeout(() => { wave = 0; }, 50);
    });
  }, { threshold: 0.12 });

  // ---- Счётчики: число в метрике «накручивается» от 0 до значения за 1,5 с ----
  const counted = new WeakSet();
  const countUp = (el) => {
    const node = [...el.querySelectorAll('*'), el].flatMap((n) => [...n.childNodes]).find((n) => n.nodeType === 3 && /\d/.test(n.nodeValue));
    if (!node || counted.has(node)) return;
    counted.add(node);
    const text = node.nodeValue;
    const m = text.match(/\d[\d\s  ]*(?:[.,]\d+)?/);
    if (!m) return;
    const raw = m[0];
    const decimals = (raw.split(/[.,]/)[1] || '').length;
    const target = parseFloat(raw.replace(/[\s  ]/g, '').replace(',', '.'));
    const sep = (raw.match(/[\s  ]/) || [' '])[0];
    const fmt = (v) => {
      const [i, d] = v.toFixed(decimals).split('.');
      return i.replace(/\B(?=(\d{3})+(?!\d))/g, sep) + (d ? (raw.includes(',') ? ',' : '.') + d : '');
    };
    const t0 = performance.now();
    const ease = (x) => 1 - Math.pow(1 - x, 4); // тот же характер, что у главной кривой: быстро, потом мягко
    const step = (t) => {
      const p = Math.min(1, (t - t0) / M.counterTime);
      if (node.nodeValue !== text && p > 0 && !node.__ilfa) return; // Streamlit обновил значение сам: не мешаем
      node.__ilfa = true;
      node.nodeValue = p < 1 ? text.replace(raw, fmt(target * ease(p))) : text;
      if (p < 1) requestAnimationFrame(step); else node.__ilfa = false;
    };
    requestAnimationFrame(step);
  };
  const countIo = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { countIo.unobserve(e.target); countUp(e.target); }
  }), { threshold: 0.5 });

  // ---- Кнопки: заливка заходит с той стороны, откуда пришла мышь; магнитное притяжение к курсору ----
  const BTN = '[data-testid^="stBaseButton-primary"], [data-testid^="stBaseButton-secondary"]';
  const setupButton = (b) => {
    if (b.__ilfa) return;
    b.__ilfa = true;
    b.classList.add('ilfa-btn');
    b.addEventListener('pointerenter', (e) => {
      const r = b.getBoundingClientRect();
      b.style.setProperty('--fx', `${e.clientX - r.left}px`);
      b.style.setProperty('--fy', `${e.clientY - r.top}px`);
    });
    if (!desktop) return;
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect();
      const dx = (e.clientX - r.left - r.width / 2) * M.magnetPull;
      const dy = (e.clientY - r.top - r.height / 2) * M.magnetPull;
      b.style.translate = `${dx}px ${dy}px`;
    });
    b.addEventListener('pointerleave', () => { b.style.translate = ''; });
  };

  // ---- Подхватываем новые элементы после каждого перезапуска Streamlit ----
  const scan = () => {
    doc.querySelectorAll(CARDS).forEach((el) => {
      if (el.__ilfaSeen) return;
      el.__ilfaSeen = true;
      el.classList.add('ilfa-reveal');
      io.observe(el);
    });
    doc.querySelectorAll('[data-testid="stMetricValue"]').forEach((el) => countIo.observe(el));
    doc.querySelectorAll(BTN).forEach(setupButton);
  };
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; scan(); });
  }).observe(doc.body, { childList: true, subtree: true });
  scan();

  // ---- Переход между страницами: цветная плашка заезжает снизу и уезжает вверх ----
  doc.addEventListener('click', (e) => {
    const link = e.target.closest('[data-testid="stSidebarNavLink"]');
    if (!link || link.getAttribute('aria-current') === 'page') return;
    const cover = doc.createElement('div');
    cover.className = 'ilfa-cover';
    doc.body.appendChild(cover);
    cover.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }],
      { duration: M.pageCover + M.pageUncover, easing: M.ease, fill: 'forwards' }).onfinish = () => cover.remove();
  }, true);

  // ---- Свой курсор (только компьютер): точка и круг, который догоняет её с задержкой ----
  if (!desktop) return;
  root.classList.add('ilfa-cursor-on');
  const dot = doc.createElement('div');
  const ring = doc.createElement('div');
  dot.className = 'ilfa-cursor-dot';
  ring.className = 'ilfa-cursor-ring';
  doc.body.append(ring, dot);
  let mx = -100, my = -100, rx = -100, ry = -100;
  doc.addEventListener('pointermove', (e) => {
    mx = e.clientX; my = e.clientY;
    dot.style.transform = `translate(${mx}px, ${my}px)`;
    const t = e.target;
    // над ссылками и кнопками круг увеличивается, над текстом и полями ввода превращается в вертикальную линию
    ring.dataset.mode = t.closest('a, button, [role="button"], [role="option"], [data-baseweb="select"], label')
      ? 'link'
      : t.closest('input, textarea, p, li, h1, h2, h3, [data-testid="stCode"]') ? 'text' : '';
  });
  doc.addEventListener('pointerleave', () => { mx = my = -100; });
  const follow = () => {
    rx += (mx - rx) * M.cursorLag;
    ry += (my - ry) * M.cursorLag;
    ring.style.transform = `translate(${rx}px, ${ry}px)`;
    requestAnimationFrame(follow);
  };
  follow();
})();
