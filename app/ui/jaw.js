// Переход между страницами «челюсть» для сайта «Ильфа».
// Клик по пункту меню: челюсти смыкаются (0,4 с) и «кусают», за закрытыми челюстями Streamlit меняет страницу,
// затем челюсти раскрываются (0,45 с). Анимация — Motion (тот же файл, что грузит motion.js), только transform.
// Слой с челюстями создаётся один раз и в покое скрыт. Цвета — в jaw.css.
// Важно: не писать в этом файле HTML-теги внутри строк и комментариев: Streamlit тогда вырезает весь скрипт.
(() => {
  if (window.__ilfaJaw) return;
  window.__ilfaJaw = true;
  const win = window.parent && window.parent !== window ? window.parent : window;
  const doc = win.document, root = doc.documentElement;
  root.classList.add('ilfa-jaw-on'); // по этому классу motion.js не показывает свою старую плашку перехода

  // ===== Все числа перехода: меняйте здесь =====
  const J = {
    close: 0.4,               // с, челюсти смыкаются
    bite: 0.1,                // с, «укус» в закрытом виде, сразу после него меняется страница
    open: 0.45,               // с, челюсти раскрываются
    ease: [0.76, 0, 0.24, 1], // плавность easeInOut
    bitePx: 7,                // px, на сколько челюсти сильнее сходятся при укусе
    maxWait: 1500,            // мс, дольше челюсти закрытыми не держим, даже если страница ещё грузится
    teeth: 10,                // зубов в ряду (на телефоне 8, иначе зубы слишком узкие)
  };
  // Уменьшение движения в системе или слабый процессор: без челюстей, только быстрое проявление страницы
  const lite = win.matchMedia('(prefers-reduced-motion: reduce)').matches || (navigator.hardwareConcurrency || 4) <= 2;
  if (win.innerWidth < 600) J.teeth = 8;
  const LINK = '[data-testid="stSidebarNavLink"]';
  const NS = 'http://www.w3.org/2000/svg';
  const frame = () => new Promise((r) => win.requestAnimationFrame(r));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Одна челюсть: десна (div) и ряд зубов (один SVG: фон щелей и 11 зубов).
  // Нижний ряд — зеркальный и сдвинут на пол зуба, поэтому в закрытом виде получается зигзаг прикуса
  function jaw(bottom) {
    const el = doc.createElement('div');
    el.className = 'ilfa-jaw ' + (bottom ? 'ilfa-jaw-b' : 'ilfa-jaw-t');
    const gum = doc.createElement('div');
    gum.className = 'ilfa-gum';
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 1000 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    const g = doc.createElementNS(NS, 'g');
    if (bottom) g.setAttribute('transform', 'matrix(1 0 0 -1 0 100)');
    // щели между зубами закрашены только до середины ряда: вместе с другой челюстью экран закрыт полностью
    const gap = doc.createElementNS(NS, 'rect');
    gap.setAttribute('class', 'gap');
    gap.setAttribute('width', '1000');
    gap.setAttribute('height', '50');
    g.appendChild(gap);
    const w = 1000 / J.teeth, off = bottom ? -w / 2 : 0;
    for (let i = 0; i <= J.teeth; i++) {
      const x = i * w + off, m = x + w / 2;
      const tooth = doc.createElementNS(NS, 'path');
      tooth.setAttribute('class', 'tooth');
      // зуб: прямые бока у десны, кончик скруглён и сужается, чтобы зубы заходили в щели другого ряда
      tooth.setAttribute('d', `M${x + 4} 0V35C${x + 4} 70 ${m - 14} 96 ${m} 96C${m + 14} 96 ${x + w - 4} 70 ${x + w - 4} 35V0Z`);
      g.appendChild(tooth);
    }
    svg.appendChild(g);
    el.append(gum, svg);
    return el;
  }

  let layer, top, bot;
  if (!lite) {
    layer = doc.createElement('div');
    layer.className = 'ilfa-jaws';
    layer.setAttribute('aria-hidden', 'true');
    top = jaw(false);
    bot = jaw(true);
    layer.append(top, bot);
    doc.body.appendChild(layer);
  }

  // Новая страница готова, когда выбран её пункт меню и Streamlit закончил её строить: тогда при открытии
  // браузер не перестраивает страницу и челюсти едут ровно. Но дольше maxWait не ждём: открываем как есть
  async function pageReady(link) {
    const t0 = performance.now();
    while (performance.now() - t0 < J.maxWait) {
      await frame();
      const state = doc.querySelector('[data-testid="stApp"]')?.getAttribute('data-test-script-state');
      if (link.getAttribute('aria-current') === 'page' && state === 'notRunning') break;
    }
    await frame(); // два кадра подряд: новая страница уже нарисована
    await frame();
  }

  let busy = false, pass = false, running = [];
  const go = (link) => { pass = true; link.click(); pass = false; }; // настоящий клик: Streamlit меняет страницу сам

  async function bite(link) {
    busy = true;
    const { animate } = win.Motion;
    const run = (a, b) => (running = [a, b], Promise.all([a, b]));
    root.classList.add('ilfa-jawing');
    layer.classList.add('ilfa-jaws-on');
    top.style.willChange = bot.style.willChange = 'transform';
    const opts = (d) => ({ duration: d, ease: J.ease });
    layer.dataset.phase = 'close'; // фаза видна в разметке: по ней удобно мерить плавность
    await run(
      animate(top, { transform: ['translateY(-100%)', 'translateY(0%)'] }, opts(J.close)),
      animate(bot, { transform: ['translateY(100%)', 'translateY(0%)'] }, opts(J.close)),
    );
    layer.dataset.phase = 'bite';
    await run(
      animate(top, { transform: ['translateY(0px)', `translateY(${J.bitePx}px)`, 'translateY(0px)'] }, { duration: J.bite, ease: 'ease-out' }),
      animate(bot, { transform: ['translateY(0px)', `translateY(-${J.bitePx}px)`, 'translateY(0px)'] }, { duration: J.bite, ease: 'ease-out' }),
    );
    go(link); // экран закрыт: меняем страницу. После укуса, чтобы перестройка страницы не сбила его плавность
    layer.dataset.phase = 'wait';
    await pageReady(link);
    layer.dataset.phase = 'open';
    await run(
      animate(top, { transform: ['translateY(0%)', 'translateY(-100%)'] }, opts(J.open)),
      animate(bot, { transform: ['translateY(0%)', 'translateY(100%)'] }, opts(J.open)),
    );
    finish();
  }
  function finish() {
    running.forEach((a) => a.stop && a.stop());
    running = [];
    top.style.willChange = bot.style.willChange = 'auto';
    top.style.transform = bot.style.transform = '';
    layer.classList.remove('ilfa-jaws-on');
    layer.dataset.phase = '';
    root.classList.remove('ilfa-jawing');
    busy = false;
  }

  async function fade(link) {
    busy = true;
    root.classList.add('ilfa-fading');
    go(link);
    await pageReady(link);
    root.classList.add('ilfa-fade-in');
    root.classList.remove('ilfa-fading');
    await wait(150);
    root.classList.remove('ilfa-fade-in');
    busy = false;
  }

  // Перехватываем клик по пункту меню раньше Streamlit. Тот же пункт или анимация уже идёт — ничего не делаем.
  // Кнопка «Выйти» и кнопки браузера «назад» и «вперёд» работают как раньше, без челюстей
  doc.addEventListener('click', (e) => {
    if (pass) return;
    const link = e.target.closest && e.target.closest(LINK);
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    if (link.getAttribute('aria-current') === 'page') return;
    if (!lite && !win.Motion) return; // Motion ещё не загрузился: обычный переход
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    (lite ? fade(link) : bite(link)).catch(() => { if (!lite) finish(); busy = false; });
  }, true);
})();
