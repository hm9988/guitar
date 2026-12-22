/* App điện thoại: xếp lại giao diện của bản web cho màn hình nhỏ + menu dưới, chụm 2 ngón, cài đặt.
 * Chạy trước app.js. Chỉ di chuyển các phần có sẵn (giữ nguyên id) nên app.js / tools.js dùng chung với bản web.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const body = document.body;
  body.classList.add('pwa');

  // ---------- xếp lại giao diện ----------
  const main = $('main'), lessons = $('lessonsView'), strip = $('pageStrip');
  main.prepend($('side'), strip);
  strip.prepend($('pageInfo'));
  strip.append($('fitWidth'));
  $('fitWidth').textContent = 'Vừa khung';

  const np = document.createElement('div');
  np.id = 'npBox';
  $('playerBar').prepend(np);
  np.append($('nowPlaying'), $('fileName'));
  const icon = (id, label, d) => { const b = $(id); b.innerHTML = svg(d); b.setAttribute('aria-label', label); b.removeAttribute('title'); b.className = 'mb-ic'; };
  icon('prevBtn', 'Video trước', '<path d="M18 6l-8 6 8 6zM6 6v12"/>');
  icon('nextBtn', 'Video tiếp', '<path d="M6 6l8 6-8 6zM18 6v12"/>');
  icon('openExt', 'Mở trên YouTube', '<path d="M14 5h5v5M19 5l-8 8M10 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>');
  icon('catCreateBtn', 'Tạo dạng bài tập', '<path d="M12 5v14M5 12h14"/>');
  $('mbMenuBtn').before($('catCreateBtn'));
  $('lbLoop').textContent = 'Lặp';

  $('filter').placeholder = 'Tìm theo trang hoặc tên bài';
  $('filter').setAttribute('aria-label', 'Tìm bài');
  const catActions = document.createElement('div');
  catActions.id = 'catActions';
  catActions.append($('catRename'), $('catDelete'));
  lessons.append($('catCreate'), $('filter'), $('catList'));
  $('mbMenu').append($('logoutBtn'), $('logoutAllBtn'));
  body.append($('toolsMini'));

  // Dạng bài tập đang chọn: danh sách video nằm ngay bên dưới tên
  const catList = $('catList'), list = $('list');
  let collapsed = false;
  function placeList() {
    const cur = catList.querySelector('.sb-item.active');
    catList.classList.toggle('collapsed', collapsed);
    if (!cur) { lessons.append(list, catActions); body.classList.add('no-cat'); return; }
    body.classList.remove('no-cat');
    if (cur.nextSibling !== catActions) cur.after(catActions, list);
  }
  new MutationObserver(placeList).observe(catList, { childList: true });
  placeList();

  // ---------- 4 màn hình ----------
  const TITLES = { lessons: 'Dạng bài tập', tools: 'Công cụ', log: 'Nhật ký', links: 'Link học hay' };
  let view = 'learn';
  function show(v) {
    view = v;
    body.dataset.view = v;
    const nav = v === 'links' ? 'log' : v;
    for (const b of $('mbNav').children) {
      if (b.dataset.view === nav) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    main.inert = v !== 'learn';
    $('mbTitle').textContent = TITLES[v] || '';
    $('mbBack').hidden = v !== 'links';
    toggleMenu(false);
    const t = window.__tools;
    if (t) {
      if (v === 'tools') t.open();
      else if (v === 'log' || v === 'links') t.open(v);
      else t.close();
    }
    if (v === 'lessons') {
      const cur = catList.querySelector('.item.active') || catList.querySelector('.sb-item.active');
      if (cur) cur.scrollIntoView({ block: 'center' });
    }
  }
  // Nút Back của điện thoại: từ màn hình khác quay về "Đang học"
  function go(v) {
    if (v === view) return;
    if (v === 'learn') {
      show(v);
      if (history.state && history.state.view) history.back();
      return;
    }
    history[history.state && history.state.view ? 'replaceState' : 'pushState']({ view: v }, '');
    show(v);
  }
  window.addEventListener('popstate', (e) => show((e.state && e.state.view) || 'learn'));
  $('mbNav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.dataset.view); });
  $('mbBack').addEventListener('click', () => go('log'));

  let picked = false;
  catList.addEventListener('click', (e) => {
    const b = e.target.closest('.sb-item');
    if (!b) return;
    if (!b.classList.contains('active')) { picked = true; collapsed = false; return; }
    if (body.classList.contains('mode-book')) { collapsed = !collapsed; placeList(); } else go('learn');
  }, true);
  window.addEventListener('app-category', (e) => {
    if (e.detail.kind === 'empty' || (picked && e.detail.kind !== 'book')) go('learn');
    picked = false;
  });
  window.addEventListener('app-play', () => go('learn'));

  // ---------- công cụ ----------
  const card = document.createElement('div');
  card.className = 'tn-card';
  let ticks = '';
  for (let k = -5; k <= 5; k++) ticks += `<path d="M170 ${k ? 35 : 43}V17" transform="rotate(${k * 12} 170 185)"${k ? '' : ' class="mid"'}/>`;
  card.innerHTML = `<svg id="tnDial" viewBox="0 0 340 197" aria-hidden="true">${ticks}<g id="tnArc"><path d="M170 185V50"/><circle cx="170" cy="185" r="8"/></g></svg>`;
  card.append($('tlTuner').querySelector('.tl-note'), $('tnAdvice'));
  $('tlTuner').prepend(card);

  const more = document.createElement('button');
  more.type = 'button'; more.id = 'mbLinks';
  more.innerHTML = svg('<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>') + '<span>Link học hay</span>';
  more.addEventListener('click', () => go('links'));
  $('tlLog').append(more);

  // Tốc độ video: bấm để mở 4 lựa chọn, chọn xong thì thu lại
  const sp = $('lbSpeeds');
  sp.addEventListener('click', (e) => {
    if (sp.classList.contains('open')) { sp.classList.remove('open'); return; }
    e.stopPropagation();
    sp.classList.add('open');
  }, true);

  // ---------- thông báo ngắn ----------
  const toast = $('toast');
  let toastTimer = 0;
  function say(t, ms) {
    clearTimeout(toastTimer);
    toast.textContent = t;
    toast.classList.toggle('on', !!t);
    if (t) toastTimer = setTimeout(() => toast.classList.remove('on'), ms);
  }
  const watch = (id, fn) => new MutationObserver(() => fn($(id).textContent)).observe($(id), { childList: true, characterData: true, subtree: true });
  watch('status', (t) => { if (/^\d+ mã QR ·/.test(t)) t = ''; say(t, /^Đang/.test(t) ? 20000 : 4000); });
  watch('lbInfo', (t) => { if (t && !/^(Đang lặp|Bấm A ở)/.test(t)) say(t, 4000); });

  // ---------- tài khoản, cài đặt ----------
  function toggleMenu(on) {
    $('mbMenu').hidden = !on;
    $('mbMenuBtn').setAttribute('aria-expanded', String(on));
  }
  $('mbMenuBtn').addEventListener('click', () => toggleMenu($('mbMenu').hidden));
  $('mbMenu').addEventListener('click', () => toggleMenu(false));
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#mbMenu, #mbMenuBtn')) toggleMenu(false); });
  $('mbLink').addEventListener('click', () => window.__connect.show());

  const inst = document.createElement('button');
  inst.type = 'button'; inst.className = 'btn install-btn'; inst.hidden = true; inst.textContent = 'Cài app vào điện thoại';
  $('authForm').append(inst);
  const installBtns = [...document.querySelectorAll('.install-btn')];
  let prompt = null;
  const setInstall = (p) => { prompt = p; installBtns.forEach((b) => { b.hidden = !p; }); };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); setInstall(e); });
  window.addEventListener('appinstalled', () => setInstall(null));
  installBtns.forEach((b) => b.addEventListener('click', async () => {
    const p = prompt;
    if (!p) return;
    setInstall(null);
    p.prompt();
  }));

  // ---------- chụm 2 ngón để phóng to trang sách ----------
  const viewer = $('viewer');
  let pinch = null, raf = 0;
  const geo = (t) => ({ d: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  viewer.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) { e.preventDefault(); pinch = { d: geo(e.touches).d, s: window.__pageZoom.get() }; }
  }, { passive: false });
  viewer.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const g = geo(e.touches), s = pinch.s * (g.d / pinch.d);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => window.__pageZoom.set(s, g.x, g.y));
  }, { passive: false });
  for (const t of ['touchend', 'touchcancel']) viewer.addEventListener(t, (e) => { if (e.touches.length < 2) pinch = null; });

  // ---------- giữ màn hình sáng khi đang chạy nhịp / chỉnh dây ----------
  let lock = null, asking = false;
  setInterval(async () => {
    const want = document.visibilityState === 'visible' && !!window.__tools && window.__tools.busy();
    if (!want && lock) { const l = lock; lock = null; l.release().catch(() => {}); }
    if (want && !lock && !asking && navigator.wakeLock) {
      asking = true;
      try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch {}
      asking = false;
    }
  }, 2000);

  history.replaceState(null, '');
  show('learn');
})();
