// Тёмная тема и кнопка переключения для сайта «Ильфа».
// Цвета виджетов Streamlit (поля, таблицы, выпадающие списки, графики) задают две темы в .streamlit/config.toml:
// [theme.light] и [theme.dark]. Streamlit выбирает тему по своей записи в localStorage, а если её нет — по системе.
// Наши стили (стекло, фон, тени) переключает атрибут data-theme на теге html: тёмные значения — в theme.css.
// Streamlit не умеет менять тему без перезагрузки, поэтому кнопка запоминает выбор, плавно затемняет
// или осветляет экран (0,25 с) и перезагружает страницу. Вход по паролю при этом не сбрасывается (cookie).
// Важно: не писать в этом файле HTML-теги внутри строк и комментариев: Streamlit тогда вырезает весь скрипт.
(() => {
  if (window.__ilfaTheme) return;
  window.__ilfaTheme = true;
  const win = window.parent && window.parent !== window ? window.parent : window;
  const doc = win.document, root = doc.documentElement;
  const KEY = 'ilfa-theme';                                   // наш выбор: light или dark
  const stKey = (path) => `stActiveTheme-${path}-v2`;         // ключ, по которому Streamlit помнит тему страницы
  const BG = { light: '#F7F8FA', dark: '#121417' };           // цвет шторки при переключении (фон темы)

  // localStorage может быть недоступен (приватный режим, запрет cookie): тогда просто без запоминания
  const read = (k) => { try { return win.localStorage.getItem(k); } catch (e) { return null; } };
  const write = (k, v) => { try { win.localStorage.setItem(k, v); } catch (e) { /* без запоминания */ } };

  // Та же логика, что у Streamlit: сохранённый выбор, иначе системная настройка
  function current() {
    const own = read(KEY);
    if (own === 'light' || own === 'dark') return own;
    const st = read(stKey(win.location.pathname));
    if (st === '"Dark"') return 'dark';
    if (st === '"Light"') return 'light';
    return win.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const apply = (t) => { root.dataset.theme = t; root.style.colorScheme = t; };
  const theme = current();
  apply(theme);

  // Наш выбор и запись Streamlit должны совпадать. Streamlit хранит тему отдельно для каждого адреса страницы,
  // поэтому пишем её для всех страниц меню сразу. Если страница открыта по новому адресу и Streamlit
  // нарисовал другую тему — один раз перезагружаем (флаг в sessionStorage не даёт уйти в цикл)
  function remember(t) {
    write(KEY, t);
    const paths = new Set(['/', win.location.pathname]);
    doc.querySelectorAll('[data-testid="stSidebarNavLink"]').forEach((a) => paths.add(new URL(a.href).pathname));
    paths.forEach((p) => write(stKey(p), JSON.stringify(t === 'dark' ? 'Dark' : 'Light')));
  }
  if (read(KEY) && read(stKey(win.location.pathname)) !== JSON.stringify(theme === 'dark' ? 'Dark' : 'Light')) {
    remember(theme);
    let fixed = null;
    try { fixed = win.sessionStorage.getItem('ilfa-theme-fix'); win.sessionStorage.setItem('ilfa-theme-fix', '1'); } catch (e) { fixed = '1'; }
    if (!fixed) win.location.reload();
  } else {
    try { win.sessionStorage.removeItem('ilfa-theme-fix'); } catch (e) { /* нет sessionStorage */ }
  }

  // ---- Кнопка: одна, лежит в шапке. На компьютере CSS выносит её в правый нижний угол (theme.css) ----
  const NS = 'http://www.w3.org/2000/svg';
  function icon(cls, parts) {
    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', cls);
    parts.forEach(([tag, attrs]) => {
      const el = doc.createElementNS(NS, tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      svg.appendChild(el);
    });
    return svg;
  }
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'ilfa-theme-btn';
  btn.setAttribute('aria-label', 'Переключить тему');
  btn.title = 'Переключить тему';
  // луна — в светлой теме (перейти в тёмную), солнце — в тёмной
  btn.append(
    icon('ilfa-moon', [['path', { d: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z' }]]),
    icon('ilfa-sun', [['circle', { cx: 12, cy: 12, r: 4.2 }],
      ['path', { d: 'M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6' }]]),
  );
  btn.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    remember(next);
    // шторка цвета новой темы плавно закрывает экран, затем перезагрузка
    const veil = doc.createElement('div');
    veil.className = 'ilfa-theme-veil';
    veil.style.background = BG[next];
    doc.body.appendChild(veil);
    win.requestAnimationFrame(() => veil.classList.add('on'));
    setTimeout(() => win.location.reload(), 260);
  });

  // Шапку Streamlit может перерисовать: если кнопка пропала, кладём её обратно
  function place() {
    const header = doc.querySelector('[data-testid="stHeader"]');
    if (header && btn.parentElement !== header) header.appendChild(btn);
  }
  place();
  new MutationObserver(place).observe(doc.body, { childList: true, subtree: true });
})();
