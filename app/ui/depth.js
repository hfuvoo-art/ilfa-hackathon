// Эффект глубины для сайта «Ильфа»: фигуры на фоне плывут при прокрутке с разной скоростью,
// дальние медленнее и размытые, ближние быстрее и чёткие. Плюс наклон карточек к курсору с бликом.
// Двигаем только transform (стили слоёв — в depth.css). Размытие и тени нарисованы внутри SVG-файлов,
// а не CSS-фильтром: фильтр браузер пересчитывал бы каждый кадр, и прокрутка подлагивала. При prefers-reduced-motion скрипт ничего не делает.
// Важно: не писать в этом файле HTML-теги внутри строк и комментариев: Streamlit тогда вырезает весь скрипт.
(() => {
  if (window.__ilfaDepth) return;
  window.__ilfaDepth = true;
  const win = window.parent && window.parent !== window ? window.parent : window;
  const doc = win.document;
  if (win.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // ===== Все числа эффекта: меняйте здесь =====
  const D = {
    inertia: 120,      // мс, за сколько фигуры проходят ~2/3 пути до прокрутки: больше — плавнее и ленивее
    phoneWidth: 768,   // px, уже этого экран считаем телефоном
    phoneSpeed: 0.5,   // на телефоне фигуры движутся вдвое слабее
    tilt: 6,           // градусов, наибольший наклон карточки к курсору
  };
  // x, y — место в % от области; w — ширина, px; speed — доля скорости прокрутки;
  // spin — поворот, градусов за экран прокрутки; grow — добавка масштаба; phone — показывать на телефоне
  const SHAPES = [
    { src: 'blob-blue', layer: 'far', x: -10, y: 6, w: 484, speed: 0.2, spin: 4, phone: true },
    { src: 'blob-pale', layer: 'far', x: 76, y: 52, w: 440, speed: 0.25, spin: -3 },
    { src: 'tooth-far', layer: 'far', x: 38, y: 34, w: 132, speed: 0.3, spin: 8 },
    { src: 'ring', layer: 'mid', x: 86, y: 4, w: 150, speed: 0.6, spin: 12, phone: true },
    { src: 'star', layer: 'mid', x: 14, y: 64, w: 70, speed: 0.7, spin: 18 },
    { src: 'tooth-mid', layer: 'mid', x: 52, y: 86, w: 70, speed: 0.55, spin: -10, phone: true },
    { src: 'tooth', layer: 'near', x: 86, y: 68, w: 250, speed: 1.3, spin: -15, grow: 0.08, phone: true },
    { src: 'brush', layer: 'near', x: -16, y: 30, w: 265, speed: 1.1, spin: 18, grow: 0.05, phone: true },
    { src: 'star-near', layer: 'near', x: 71, y: 19, w: 65, speed: 1.5, spin: -20 },
  ];
  const SPOTS = [{ x: 20, y: 10, w: 520 }, { x: 70, y: 60, w: 460 }]; // световые пятна, скорость 0,1

  const phone = win.innerWidth < D.phoneWidth;
  const k = phone ? D.phoneSpeed : 1;
  let layer, main, items = [], target = 0, current = 0, running = false, last = 0;

  // Слой ставим первым в контейнер приложения: он под содержимым и над градиентом фона
  function build() {
    const host = doc.querySelector('[data-testid="stAppViewContainer"]');
    main = doc.querySelector('[data-testid="stMain"]');
    if (!host || !main) return setTimeout(build, 300);
    layer = doc.createElement('div');
    layer.className = 'ilfa-depth';
    layer.setAttribute('aria-hidden', 'true');
    SPOTS.forEach((s) => add(doc.createElement('div'), 'spot', { ...s, speed: 0.1, spin: 0 }));
    SHAPES.filter((s) => !phone || s.phone).forEach((s) => {
      const img = doc.createElement('img');
      img.src = '/app/static/depth/' + s.src + '.svg';
      img.alt = '';
      add(img, s.layer, s);
    });
    host.prepend(layer);
    new ResizeObserver(place).observe(main);
    place();
  }
  function add(el, cls, s) {
    el.classList.add(cls);
    el.style.width = s.w * (phone ? 0.6 : 1) + 'px'; // на телефоне фигуры мельче
    if (cls === 'spot') el.style.height = el.style.width;
    layer.appendChild(el);
    items.push({ el, ...s });
  }

  // Левый край слоя = левый край основной области: под боковой панелью фигур нет
  function place() {
    layer.style.left = main.getBoundingClientRect().left + 'px';
    render();
  }

  // Положение фигуры зависит только от прокрутки: при обратной прокрутке всё едет назад.
  // Ушедшая за край фигура появляется с другой стороны (по модулю), за пределами экрана
  function render() {
    const W = layer.clientWidth, H = layer.clientHeight, pad = 480, span = H + pad * 2;
    const screens = current / H;
    for (const it of items) {
      const y0 = (it.y / 100) * H - current * it.speed * k;
      const y = ((y0 + pad) % span + span) % span - pad;
      const r = it.spin * screens * k;
      const sc = 1 + (it.grow || 0) * Math.sin(screens);
      it.el.style.transform = `translate3d(${(it.x / 100) * W}px, ${y}px, 0) rotate(${r}deg) scale(${sc})`;
    }
  }
  // Лёгкая инерция: каждый кадр фигуры проходят долю оставшегося пути и останавливаются, догнав прокрутку
  // Шаг считается от времени кадра, а не от числа кадров: на 60 и 120 Гц и при пропущенном кадре движение одинаково ровное
  function tick(now) {
    const dt = Math.min(64, now - (last || now - 16));
    last = now;
    const dy = target - current;
    current = Math.abs(dy) < 0.3 ? target : current + dy * (1 - Math.exp(-dt / D.inertia));
    render();
    running = current !== target;
    if (running) requestAnimationFrame(tick); else last = 0;
  }

  // Прокручивается не окно, а основная область Streamlit (stMain)
  doc.addEventListener('scroll', (e) => {
    if (!layer || !e.target.matches?.('[data-testid="stMain"]')) return;
    main = e.target;
    target = main.scrollTop;
    if (!running) { running = true; requestAnimationFrame(tick); }
  }, { capture: true, passive: true });

  build();

  // ---- Наклон карточек к курсору с бликом: только мышь, на телефоне нет ----
  if (phone || !win.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const CARDS = '[data-testid="stMetric"], [data-testid="stLayoutWrapper"] > [data-testid="stVerticalBlock"]';
  let card = null, pending = null;
  // Карточки с кнопками и полями не наклоняем: по ним кликают и пишут
  const tiltable = (el) => el && !el.querySelector('button, input, textarea, select, [data-testid="stPlotlyChart"]')
    && (!el.classList.contains('ilfa-reveal') || el.classList.contains('ilfa-shown'));
  function release(el) {
    el.classList.remove('ilfa-tilting');
    el.style.rotate = '';
  }
  doc.addEventListener('pointermove', (e) => {
    const el = e.target.closest && e.target.closest(CARDS);
    if (el !== card) { if (card) release(card); card = tiltable(el) ? el : null; }
    if (!card) return;
    pending = e;
    requestAnimationFrame(() => {
      if (!pending || !card) return;
      const b = card.getBoundingClientRect();
      const px = (pending.clientX - b.left) / b.width, py = (pending.clientY - b.top) / b.height;
      const dx = px * 2 - 1, dy = py * 2 - 1;
      const a = D.tilt * Math.min(1, Math.hypot(dx, dy));
      if (!card.parentElement.style.perspective) card.parentElement.style.perspective = '900px';
      card.classList.add('ilfa-tilt', 'ilfa-tilting');
      card.style.rotate = a < 0.05 ? '' : `${-dy} ${dx} 0 ${a.toFixed(2)}deg`;
      card.style.setProperty('--gx', px * 100 + '%');
      card.style.setProperty('--gy', py * 100 + '%');
      pending = null;
    });
  }, { passive: true });
  doc.addEventListener('pointerleave', () => { if (card) release(card); card = null; });
})();
