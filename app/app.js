/* Guitar PDF + QR Video
 * - Hiển thị PDF bên trái (pdf.js)
 * - Quét mã QR trên từng trang (zxing-wasm), liệt kê bên phải
 * - Bấm vào mã QR để xem video YouTube ngay trong app
 *
 * Bản web (Google Apps Script): sách được chuyển một lần từ PDF sang ảnh WebP từng trang,
 * lưu trên Google Drive; khi học app chỉ tải ảnh trang đang xem, không lưu gì xuống máy.
 */
(() => {
  'use strict';

  const SCAN_SCALE = 2;          // độ phân giải khi quét QR (2 = 144 dpi)
  const IMG_SCALE = 100 / 72;    // độ phân giải ảnh trang của bản web (100 dpi)
  const IMG_QUALITY = 0.6;
  const IDLE_MS = 2 * 3600 * 1000;   // bản web: không dùng 2 giờ thì tự đăng xuất
  const CACHE_VERSION = 'v1';
  const IS_HTTP = location.protocol.startsWith('http');
  // Chạy trên Google Apps Script (bản web): PDF lấy từ Google Drive
  const IS_GAS = !!(window.google && google.script && google.script.run);
  // App cài trên điện thoại (pwa/): giao diện riêng, dữ liệu vẫn lấy từ Apps Script qua pwa/api.js
  const IS_PWA = !!window.IS_PWA;
  const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
  const USE_SERVER = IS_HTTP && !IS_GAS;   // chạy qua start.bat (server.ps1)
  const gas = (fn, ...args) => new Promise((resolve, reject) =>
    google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[fn](...args));

  const $ = (id) => document.getElementById(id);
  const el = {
    viewer: $('viewer'), pages: $('pages'), dropHint: $('dropHint'),
    fileSelect: $('fileSelect'), fileInput: $('fileInput'), fileName: $('fileName'),
    zoomIn: $('zoomIn'), zoomOut: $('zoomOut'), zoomLabel: $('zoomLabel'), fitWidth: $('fitWidth'),
    pageInfo: $('pageInfo'), status: $('status'),
    side: $('side'), splitter: $('splitter'),
    playerEmpty: $('playerEmpty'), playerFrame: $('playerFrame'), nowPlaying: $('nowPlaying'),
    prevBtn: $('prevBtn'), nextBtn: $('nextBtn'), openExt: $('openExt'),
    list: $('list'), listTitle: $('listTitle'), filter: $('filter'), rescan: $('rescan'),
    logoutBtn: $('logoutBtn'), auth: $('auth'), authForm: $('authForm'), authHint: $('authHint'),
    codeRow: $('codeRow'), authCode: $('authCode'), authUser: $('authUser'), authPass: $('authPass'),
    authRemember: $('authRemember'), pass2Row: $('pass2Row'), authPass2: $('authPass2'), authError: $('authError'),
    authSubmit: $('authSubmit'), authSwitch: $('authSwitch'),
    openLabel: $('openLabel'), addBookBtn: $('addBookBtn'), logoutAllBtn: $('logoutAllBtn'),
    sidebar: $('sidebar'), catList: $('catList'), sbPin: $('sbPin'), catCreate: $('catCreate'), catNewName: $('catNewName'),
    catCreateCancel: $('catCreateCancel'), catCreateBtn: $('catCreateBtn'), emptyView: $('emptyView'), emptyText: $('emptyText'),
    chooseBook: $('chooseBook'), chooseLinks: $('chooseLinks'), linksView: $('linksView'), linkForm: $('linkForm'),
    linkUrl: $('linkUrl'), linkTitle: $('linkTitle'), linkError: $('linkError'), linkList: $('linkList'),
    catKind: $('catKind'), catRename: $('catRename'), catDelete: $('catDelete'),
    addDlg: $('addDlg'), addFile: $('addFile'), addDrive: $('addDrive'), addName: $('addName'),
    addProgress: $('addProgress'), addBar: $('addBar'), addStart: $('addStart'), addCancel: $('addCancel'),
  };

  // ---------- pdf.js setup ----------
  const PDF_WORKER = window.PDF_WORKER || { url: 'lib/pdf.worker.min.js' };
  const loadScript = (src) => new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve; s.onerror = resolve;
    document.head.appendChild(s);
  });
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // Thư viện đọc PDF + quét QR. Trên điện thoại chỉ tải khi thật sự cần (lúc thêm sách).
  let workerReady = null;
  function setupLibs() {
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER.url;
    let ready = Promise.resolve();
    if (IS_GAS) {
      // Trình duyệt không cho tạo Worker từ CDN khác nguồn -> tải về rồi tạo Worker từ Blob
      ready = fetch(PDF_WORKER.url, PDF_WORKER.integrity ? { integrity: PDF_WORKER.integrity } : {})
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); })
        .then((b) => { pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([b], { type: 'text/javascript' })); })
        .catch(() => loadScript(PDF_WORKER.url));
    } else if (!IS_HTTP) {
      // Mở trực tiếp bằng file:// thì trình duyệt chặn Web Worker -> chạy pdf.js trên luồng chính.
      ready = loadScript(PDF_WORKER.url);
    }
    if (window.ZXING_WASM_B64) {
      ZXingWASM.prepareZXingModule({
        overrides: { wasmBinary: b64ToBytes(window.ZXING_WASM_B64).buffer },
      });
      delete window.ZXING_WASM_B64;
    } else if (window.ZXING_WASM_URL) {
      ZXingWASM.prepareZXingModule({
        overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? window.ZXING_WASM_URL : prefix + path) },
      });
    }
    return ready;
  }
  function needLibs() {
    if (!workerReady) {
      workerReady = (async () => {
        for (const src of window.LAZY_LIBS || []) await loadScript(src);
        if (!window.pdfjsLib || !window.ZXingWASM) { workerReady = null; throw new Error('Không tải được thư viện đọc PDF, hãy kiểm tra mạng.'); }
        await setupLibs();
      })();
    }
    return workerReady;
  }
  if (!window.LAZY_LIBS) needLibs().catch(() => {});

  // ---------- state ----------
  // Bản web: mặc định chỉ giữ dữ liệu trong phiên trình duyệt (đóng trình duyệt là mất, kể cả đăng nhập).
  // Chỉ khi tick "Ghi nhớ máy này" mới lưu vào localStorage.
  const isRemembered = () => { try { return localStorage.getItem('remember') === '1'; } catch { return false; } };
  const backend = () => (IS_GAS && !isRemembered() ? sessionStorage : localStorage);
  const store = {
    get(k, d) { try { const v = backend().getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { backend().setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  };
  // Xóa hết, chỉ giữ link kết nối của app điện thoại (không phải dữ liệu học)
  function clearLocal() {
    const url = localStorage.getItem('apiUrl');
    localStorage.clear();
    if (url) localStorage.setItem('apiUrl', url);
  }
  async function wipeLocalData() {
    try { clearLocal(); } catch {}
    try { sessionStorage.clear(); } catch {}
    try { if (recentDB.close) await recentDB.close(); } catch {}
    await new Promise((resolve) => {
      try {
        const r = indexedDB.deleteDatabase('guitar-pdf-qr');
        r.onsuccess = r.onerror = r.onblocked = () => resolve();
      } catch { resolve(); }
    });
  }

  // Lưu các file PDF đã mở gần đây (mở bằng nút 📂 / kéo thả) để lần sau tự mở lại
  const RECENT_MAX = 10;
  const recentDB = (() => {
    let dbp = null;
    const db = () => dbp || (dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open('guitar-pdf-qr', 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('pdfs')) d.createObjectStore('pdfs', { keyPath: 'name' });
        if (d.objectStoreNames.contains('drive')) d.deleteObjectStore('drive');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
    const tx = async (mode, fn, store = 'pdfs') => {
      const d = await db();
      return new Promise((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req && req.result);
        t.onerror = () => reject(t.error);
      });
    };
    return {
      list: async () => ((await tx('readonly', (s) => s.getAll())) || []).sort((a, b) => b.time - a.time),
      get: (name) => tx('readonly', (s) => s.get(name)),
      async put(name, blob) {
        await tx('readwrite', (s) => s.put({ name, size: blob.size, blob, time: Date.now() }));
        const all = await this.list();
        for (const old of all.slice(RECENT_MAX)) await tx('readwrite', (s) => s.delete(old.name));
      },
      async close() { if (dbp) { (await dbp).close(); dbp = null; } },
      touch: async (name) => {
        const r = await tx('readonly', (s) => s.get(name));
        if (r) { r.time = Date.now(); await tx('readwrite', (s) => s.put(r)); }
      },
    };
  })();
  let serverFiles = [];

  let books = [];           // bản web: [{id, name}] các cuốn sách trong thư mục "Guitar PDF"

  // Tiến độ học (đã xem, trang đang đọc, kết quả quét) lưu thành file để mở máy khác vẫn còn:
  //  - chạy bằng start.bat: <tên>.progress.json cạnh file PDF
  //  - bản web (Apps Script): thư mục "Guitar PDF/tien do (app tu tao)" trong Google Drive
  let progressRef = null;    // {src: 'server'|'book', key}
  let progressTimer = 0;
  async function loadProgress(ref) {
    try {
      let j = null;
      if (ref.src === 'server') {
        const r = await fetch('__progress?file=' + encodeURIComponent(ref.key), { cache: 'no-store' });
        if (!r.ok) return null;
        j = await r.json();
      } else if (ref.src === 'book') {
        const txt = await api('loadProgress', ref.key);
        j = txt ? JSON.parse(txt) : null;
      }
      return j && typeof j === 'object' ? j : null;
    } catch (e) { console.warn('Không đọc được tiến độ', e); return null; }
  }
  function saveProgressSoon() {
    if (!progressRef) return;
    const ref = progressRef;
    clearTimeout(progressTimer);
    progressTimer = setTimeout(() => {
      if (ref !== progressRef) return;
      const t = {};
      for (const c of codes) if (titles[c.text]) t[c.text] = titles[c.text];
      const data = JSON.stringify({
        app: 'guitar-pdf-qr', version: 1, file: docName, size: docSize,
        updated: new Date().toISOString(),
        lastPage: currentPage(), watched: [...watched], titles: t,
        codes: ref.src === 'book' ? undefined : codes,   // sách web: mã QR nằm trong book.json
      });
      const done = ref.src === 'server'
        ? fetch('__progress?file=' + encodeURIComponent(ref.key), {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: data,
        }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); })
        : api('saveProgress', ref.key, docName, data);
      done.catch((e) => console.warn('Không lưu được tiến độ', e));
    }, ref.src === 'book' ? 2500 : 1000);
  }

  let doc = null;            // PDFDocumentProxy (hoặc null khi đang xem sách ảnh)
  let book = null;           // bản web: {id, name, meta}
  let docKey = '';           // name|size, dùng để lưu cache
  let docName = '';
  let docSize = 0;
  let pages = [];            // {num, w, h, wrap, canvas, renderedScale, task}
  let codes = [];            // {id, page, text, box:{x,y,w,h} (tỉ lệ 0..1), thumb, title}
  let scale = store.get('zoom', 1.25);
  let activeId = null;
  let scanToken = 0;
  let watched = new Set();
  const titles = store.get('titles', {});

  // ---------- helpers ----------
  function setStatus(t) { el.status.textContent = t || ''; }

  function youtubeInfo(url) {
    let u;
    try { u = new URL(url.trim()); } catch { return null; }
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (u.pathname === '/watch') id = u.searchParams.get('v');
      else {
        const m = u.pathname.match(/^\/(shorts|embed|live|v)\/([^/?#]+)/);
        if (m) id = m[2];
      }
    }
    if (!id || !/^[\w-]{6,}$/.test(id)) return null;
    let start = 0;
    const t = u.searchParams.get('t') || u.searchParams.get('start');
    if (t) {
      const m = String(t).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
      if (m) start = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    }
    return { id, start, shorts: u.pathname.startsWith('/shorts/') };
  }

  function codeLabel(c) {
    if (c.title) return c.title;
    if (titles[c.text]) return titles[c.text];
    const onPage = codes.filter((x) => x.page === c.page);
    const idx = onPage.indexOf(c) + 1;
    return `Trang ${c.page} – mã ${idx}${onPage.length > 1 ? '/' + onPage.length : ''}`;
  }

  // ---------- open PDF ----------
  function buildPages(sizes) {
    sizes.forEach((sz, idx) => {
      const i = idx + 1;
      const wrap = document.createElement('div');
      wrap.className = 'page';
      wrap.dataset.page = i;
      const num = document.createElement('span');
      num.className = 'num'; num.textContent = i;
      const canvas = document.createElement('canvas');
      wrap.append(canvas, num);
      el.pages.appendChild(wrap);
      pages.push({ num: i, w: sz.w, h: sz.h, wrap, canvas, renderedScale: 0, task: null });
    });
    applyZoom();
    observePages();
  }

  async function closeDoc() {
    clearTimeout(pageSaveTimer); clearTimeout(progressTimer);
    scanToken++;
    bookToken++;
    if (doc) { try { await doc.destroy(); } catch {} }
    for (const u of pageUrls.values()) URL.revokeObjectURL(u);
    pageUrls.clear(); pendingPages.clear();
    doc = null; book = null; pages = []; codes = []; activeId = null; progressRef = null;
    el.pages.innerHTML = '';
    el.list.innerHTML = '';
    el.fileName.textContent = '';
    el.rescan.hidden = false;
  }

  async function openPdf(data, name, size, ref = null) {
    await closeDoc();
    el.dropHint.hidden = true;
    docName = name;
    docSize = size;
    docKey = `${name}|${size}`;
    progressRef = null;
    const progress = ref ? await loadProgress(ref) : null;
    progressRef = ref;
    el.fileName.textContent = name;
    document.title = `${name} – Guitar PDF + QR`;
    watched = new Set(store.get('watched:' + docKey, []));
    const prog = progress && progress.size === size ? progress : null;
    if (prog) {
      for (const w of prog.watched || []) watched.add(w);
      Object.assign(titles, prog.titles || {});
      store.set('watched:' + docKey, [...watched]);
      store.set('titles', titles);
    }
    setStatus('Đang mở PDF…');

    await needLibs();
    try {
      doc = await pdfjsLib.getDocument({ data }).promise;
    } catch (e) {
      console.error(e);
      setStatus('Không mở được file PDF: ' + e.message);
      el.dropHint.hidden = false;
      return;
    }

    const sizes = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const vp = (await doc.getPage(i)).getViewport({ scale: 1 });
      sizes.push({ w: vp.width, h: vp.height });
    }
    buildPages(sizes);

    const lastPage = (prog && prog.lastPage) || store.get('lastPage:' + docKey, 1);
    if (lastPage > 1) scrollToPage(lastPage, false);

    const cached = (prog && Array.isArray(prog.codes) && prog.codes) || store.get('qr:' + CACHE_VERSION + ':' + docKey, null);
    if (cached) {
      codes = cached;
      renderList(); renderOverlays();
      setStatus(`Đã có ${codes.length} mã QR (từ lần quét trước)` + (progressRef ? ' · tiến độ được đồng bộ' : ''));
      if (progressRef && !prog) saveProgressSoon();
      fetchTitles();
    } else {
      scanAll();
    }
  }

  async function openFromServer(name) {
    store.set('lastFile', { src: 'server', name });
    selectOption('server', name);
    setStatus('Đang tải ' + name + '…');
    const url = name.split('/').map(encodeURIComponent).join('/');
    const res = await fetch(url);
    if (!res.ok) { setStatus('Không tải được ' + name); return; }
    const buf = await res.arrayBuffer();
    await openPdf(new Uint8Array(buf), name, buf.byteLength, { src: 'server', key: name });
  }

  async function openFromFile(file) {
    if (!file) return;
    const buf = await file.arrayBuffer();
    try {
      await recentDB.put(file.name, new Blob([buf], { type: 'application/pdf' }));
      store.set('lastFile', { src: 'local', name: file.name });
      await fillFileSelect();
      selectOption('local', file.name);
    } catch (e) { console.warn('Không lưu được file vào bộ nhớ trình duyệt', e); }
    await openPdf(new Uint8Array(buf), file.name, file.size);
  }

  async function openFromRecent(name) {
    const r = await recentDB.get(name);
    if (!r) { setStatus('Không còn bản lưu của ' + name + ', hãy mở lại file.'); return false; }
    store.set('lastFile', { src: 'local', name });
    selectOption('local', name);
    recentDB.touch(name).catch(() => {});
    const buf = await r.blob.arrayBuffer();
    await openPdf(new Uint8Array(buf), name, buf.byteLength);
    return true;
  }

  function selectOption(src, name) {
    const v = src + ':' + name;
    if ([...el.fileSelect.options].some((o) => o.value === v)) el.fileSelect.value = v;
  }

  async function fillFileSelect() {
    let recent = [];
    if (!IS_GAS) { try { recent = await recentDB.list(); } catch {} }
    const cur = el.fileSelect.value;
    el.fileSelect.innerHTML = '';
    const ph = document.createElement('option');
    ph.value = ''; ph.textContent = IS_GAS ? '— Chọn sách —' : '— Chọn file PDF —'; ph.disabled = true;
    el.fileSelect.appendChild(ph);
    const addGroup = (label, src, items) => {
      if (!items.length) return;
      const g = document.createElement('optgroup');
      g.label = label;
      for (const it of items) {
        const o = document.createElement('option');
        o.value = src + ':' + it.key; o.textContent = it.label;
        g.appendChild(o);
      }
      el.fileSelect.appendChild(g);
    };
    addGroup('Sách trên Google Drive', 'book', books.map((b) => ({ key: b.id, label: b.name })));
    addGroup('Trong thư mục app', 'server', serverFiles.map((n) => ({ key: n, label: n })));
    addGroup('Đã mở gần đây (trên máy này)', 'local', recent.map((r) => ({ key: r.name, label: r.name })));
    el.fileSelect.hidden = IS_GAS || el.fileSelect.options.length <= 1;
    el.fileSelect.value = cur || '';
  }

  // ---------- rendering ----------
  function applyZoom() {
    el.zoomLabel.textContent = Math.round(scale * 100) + '%';
    for (const p of pages) {
      p.wrap.style.width = Math.floor(p.w * scale) + 'px';
      p.wrap.style.height = Math.floor(p.h * scale) + 'px';
    }
    store.set('zoom', scale);
    renderVisible();
  }

  let autoFit = IS_PWA;     // điện thoại: luôn vừa chiều ngang cho tới khi người dùng phóng to
  function setAutoFit(on) { autoFit = on; document.body.classList.toggle('zoomed', IS_PWA && !on); }
  function setZoom(s, keepCenter = true) {
    s = Math.min(4, Math.max(0.3, s));
    const v = el.viewer;
    const ratioY = (v.scrollTop + v.clientHeight / 2) / Math.max(1, v.scrollHeight);
    scale = s;
    applyZoom();
    if (keepCenter) v.scrollTop = ratioY * v.scrollHeight - v.clientHeight / 2;
  }

  function fitWidth() {
    if (!pages.length) return;
    const maxW = Math.max(...pages.map((p) => p.w));
    if (IS_PWA) {
      const n = currentPage();
      setAutoFit(true);
      scale = Math.max(0.2, (el.viewer.clientWidth - 16) / maxW);
      applyZoom();
      scrollToPage(n, false);
      return;
    }
    setZoom((el.viewer.clientWidth - 48) / maxW);
  }
  // Chụm 2 ngón (pwa/mobile.js): đổi độ phóng to, giữ nguyên điểm (x, y) trên màn hình
  window.__pageZoom = {
    get: () => scale,
    set(s, x, y) {
      s = Math.min(4, Math.max(0.3, s));
      const v = el.viewer, r = v.getBoundingClientRect();
      const p = pages.find((q) => q.wrap.getBoundingClientRect().bottom >= y) || pages[pages.length - 1];
      if (!p || s === scale) return;
      const a = p.wrap.getBoundingClientRect();
      const fx = (x - a.left) / a.width, fy = (y - a.top) / a.height;
      setAutoFit(false);
      scale = s;
      applyZoom();
      v.scrollLeft = p.wrap.offsetLeft + fx * p.wrap.offsetWidth - (x - r.left);
      v.scrollTop = p.wrap.offsetTop + fy * p.wrap.offsetHeight - (y - r.top);
    },
  };

  let visible = new Set();
  let observer = null;
  function observePages() {
    if (observer) observer.disconnect();
    visible = new Set();
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const n = +e.target.dataset.page;
        if (e.isIntersecting) visible.add(n); else visible.delete(n);
      }
      renderVisible();
      updatePageInfo();
    }, { root: el.viewer, rootMargin: '600px 0px' });
    for (const p of pages) observer.observe(p.wrap);
  }

  function renderVisible() {
    for (const n of visible) renderPage(pages[n - 1]);
  }

  async function renderPage(p) {
    if (!p) return;
    if (book) { requestBookPage(p.num); return; }
    if (!doc) return;
    const dpr = window.devicePixelRatio || 1;
    const target = scale * dpr;
    if (p.renderedScale === target) return;
    if (p.task) { try { p.task.cancel(); } catch {} }
    p.renderedScale = target;
    const page = await doc.getPage(p.num);
    const vp = page.getViewport({ scale: target });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const task = page.render({ canvasContext: c.getContext('2d'), viewport: vp });
    p.task = task;
    try {
      await task.promise;
      if (p.task !== task) return;
      c.className = p.canvas.className;
      p.wrap.replaceChild(c, p.canvas);
      p.canvas = c;
    } catch (e) {
      if (e && e.name !== 'RenderingCancelledException') console.error(e);
      if (p.task === task) p.renderedScale = 0;
    } finally {
      if (p.task === task) p.task = null;
    }
  }

  function currentPage() {
    const v = el.viewer;
    const mid = v.scrollTop + v.clientHeight / 3;
    let best = 1;
    for (const p of pages) { if (p.wrap.offsetTop <= mid) best = p.num; else break; }
    return best;
  }

  let pageSaveTimer = 0;
  function updatePageInfo() {
    if (!pages.length) { el.pageInfo.textContent = 'Trang – / –'; return; }
    const n = currentPage();
    el.pageInfo.textContent = `Trang ${n} / ${pages.length}`;
    clearTimeout(pageSaveTimer);
    pageSaveTimer = setTimeout(() => {
      if (store.get('lastPage:' + docKey, 1) === n) return;
      store.set('lastPage:' + docKey, n);
      saveProgressSoon();
    }, 400);
  }

  function scrollToPage(n, smooth = true, yFrac = 0) {
    const p = pages[n - 1];
    if (!p) return;
    const top = p.wrap.offsetTop + yFrac * p.wrap.offsetHeight - 16;
    el.viewer.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  }

  // ---------- QR scanning ----------
  async function scanAll() {
    const token = ++scanToken;
    codes = [];
    renderList(); renderOverlays();
    const found = [];
    for (let i = 1; i <= doc.numPages; i++) {
      if (token !== scanToken) return;
      setStatus(`Đang quét QR: trang ${i}/${doc.numPages} – tìm thấy ${found.length} mã`);
      try {
        const pageCodes = await scanPage(i);
        for (const c of pageCodes) { c.id = found.length; found.push(c); }
        if (pageCodes.length) {
          codes = found.slice();
          renderList(); renderOverlays();
        }
      } catch (e) {
        console.error('Lỗi quét trang', i, e);
      }
    }
    if (token !== scanToken) return;
    codes = found;
    renderList(); renderOverlays();
    if (!store.set('qr:' + CACHE_VERSION + ':' + docKey, codes)) {
      // localStorage đầy: lưu không kèm ảnh thu nhỏ
      store.set('qr:' + CACHE_VERSION + ':' + docKey, codes.map((c) => ({ ...c, thumb: null })));
    }
    setStatus(`Xong: ${codes.length} mã QR trên ${new Set(codes.map((c) => c.page)).size} trang`);
    saveProgressSoon();
    fetchTitles();
  }

  async function scanPage(num, pdf = doc, keepCanvas = null) {
    const page = await pdf.getPage(num);
    const vp = page.getViewport({ scale: SCAN_SCALE });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    if (keepCanvas) keepCanvas(canvas, page.getViewport({ scale: 1 }));
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let results = await ZXingWASM.readBarcodes(img, {
      formats: ['QRCode', 'MicroQRCode'], tryHarder: true, maxNumberOfSymbols: 50,
    });
    results = results.filter((r) => r.isValid && r.text);
    if (!results.length) return [];

    const W = canvas.width, H = canvas.height;
    const items = results.map((r) => {
      const ps = r.position;
      const xs = [ps.topLeft.x, ps.topRight.x, ps.bottomLeft.x, ps.bottomRight.x];
      const ys = [ps.topLeft.y, ps.topRight.y, ps.bottomLeft.y, ps.bottomRight.y];
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      return { page: num, text: r.text.trim(), px: { x0, x1, y0, y1 },
        box: { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H } };
    });

    // sắp xếp theo hàng (trên -> dưới), trong hàng thì trái -> phải
    items.sort((a, b) => {
      const ha = a.px.y1 - a.px.y0;
      if (Math.abs(a.px.y0 - b.px.y0) < ha * 0.6) return a.px.x0 - b.px.x0;
      return a.px.y0 - b.px.y0;
    });

    for (const it of items) {
      it.thumb = IS_GAS ? makeThumb(canvas, it.px, 160, 0.5) : makeThumb(canvas, it.px);
      delete it.px;
    }
    return items;
  }

  // Ảnh thu nhỏ: vùng QR + dòng chữ ở dưới (thường là "SCAN VÀ XEM VIDEO...")
  function makeThumb(src, { x0, x1, y0, y1 }, tw = 300, q = 0.7) {
    const w = x1 - x0, h = y1 - y0;
    const cx = (x0 + x1) / 2;
    const sx = Math.max(0, cx - w * 1.35), ex = Math.min(src.width, cx + w * 1.35);
    const sy = Math.max(0, y0 - h * 0.2), ey = Math.min(src.height, y1 + h * 0.55);
    const th = Math.round(tw * (ey - sy) / (ex - sx));
    const t = document.createElement('canvas');
    t.width = tw; t.height = th;
    const tctx = t.getContext('2d');
    tctx.fillStyle = '#fff'; tctx.fillRect(0, 0, tw, th);
    tctx.drawImage(src, sx, sy, ex - sx, ey - sy, 0, 0, tw, th);
    return t.toDataURL('image/jpeg', q);
  }

  // Lấy tiêu đề video YouTube (nếu có mạng); lỗi thì bỏ qua
  async function fetchTitles() {
    const todo = [...new Set(codes.map((c) => c.text))].filter((t) => !titles[t] && youtubeInfo(t));
    let changed = false;
    for (const url of todo) {
      try {
        const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url));
        if (!r.ok) continue;
        const j = await r.json();
        if (j && j.title) { titles[url] = j.title; changed = true; }
      } catch { break; } // không có mạng / bị chặn -> dừng
      if (changed && todo.indexOf(url) % 10 === 9) { store.set('titles', titles); renderList(); }
    }
    if (changed) { store.set('titles', titles); renderList(); saveProgressSoon(); }
  }

  // ---------- list & overlays ----------
  function renderList() {
    const q = el.filter.value.trim().toLowerCase();
    el.list.innerHTML = '';
    el.listTitle.textContent = `Mã QR (${codes.length})`;
    if (!IS_HTTP) {
      const n = document.createElement('div');
      n.className = 'notice';
      n.textContent = 'Bạn đang mở file trực tiếp nên YouTube không cho phát video ngay trong app (video sẽ mở ở tab mới). Hãy chạy start.bat để xem video ngay bên phải.';
      el.list.appendChild(n);
    }
    if (!codes.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = (doc || book) ? (el.status.textContent.startsWith('Đang quét') ? 'Đang quét…' : 'Không tìm thấy mã QR nào.') : (IS_GAS ? 'Chưa mở sách nào.' : 'Chưa mở file PDF.');
      el.list.appendChild(e);
      return;
    }
    let lastPage = 0;
    for (const c of codes) {
      const label = codeLabel(c);
      if (q && !(`trang ${c.page} ${c.page} ${label} ${c.text}`.toLowerCase().includes(q))) continue;
      if (c.page !== lastPage) {
        lastPage = c.page;
        const g = document.createElement('div');
        g.className = 'group';
        const cnt = codes.filter((x) => x.page === c.page).length;
        g.textContent = `Trang ${c.page} · ${cnt} mã`;
        g.addEventListener('click', () => scrollToPage(c.page));
        el.list.appendChild(g);
      }
      const it = document.createElement('div');
      it.className = 'item';
      it.dataset.id = c.id;
      it.dataset.num = c.id + 1;
      if (c.id === activeId) it.classList.add('active');
      if (watched.has(c.text)) it.classList.add('watched');
      if (c.thumb) {
        const img = document.createElement('img');
        img.src = c.thumb; img.alt = ''; img.loading = 'lazy';
        it.appendChild(img);
      }
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.dataset.page = 'Trang ' + c.page;
      const title = document.createElement('div');
      title.className = 'title'; title.textContent = label;
      const url = document.createElement('div');
      url.className = 'url'; url.textContent = c.text; url.title = c.text;
      const badges = document.createElement('div');
      const yt = youtubeInfo(c.text);
      const b1 = document.createElement('span');
      b1.className = 'badge'; b1.textContent = yt ? (yt.shorts ? 'Shorts' : 'YouTube') : 'Link';
      badges.appendChild(b1);
      if (watched.has(c.text)) {
        const b2 = document.createElement('span');
        b2.className = 'badge seen'; b2.textContent = '✓ đã xem';
        badges.appendChild(b2);
      }
      meta.append(title, url, badges);
      it.appendChild(meta);
      it.addEventListener('click', () => play(c.id));
      el.list.appendChild(it);
    }
  }

  function renderOverlays() {
    for (const b of el.pages.querySelectorAll('.qrbox')) b.remove();
    for (const c of codes) {
      const p = pages[c.page - 1];
      if (!p) continue;
      const pad = 0.004;
      const b = document.createElement('div');
      b.className = 'qrbox';
      if (c.id === activeId) b.classList.add('active');
      if (watched.has(c.text)) b.classList.add('watched');
      b.dataset.id = c.id;
      b.style.left = ((c.box.x - pad) * 100) + '%';
      b.style.top = ((c.box.y - pad) * 100) + '%';
      b.style.width = ((c.box.w + pad * 2) * 100) + '%';
      b.style.height = ((c.box.h + pad * 2) * 100) + '%';
      b.title = 'Bấm để xem: ' + c.text;
      const tag = document.createElement('span');
      tag.className = 'tag'; tag.textContent = '▶ ' + (c.id + 1);
      b.appendChild(tag);
      b.addEventListener('click', () => play(c.id, false));
      p.wrap.appendChild(b);
    }
  }

  function markActive() {
    for (const n of document.querySelectorAll('.item.active, .qrbox.active')) n.classList.remove('active');
    for (const n of document.querySelectorAll(`[data-id="${activeId}"]`)) {
      if (n.classList.contains('item') || n.classList.contains('qrbox')) n.classList.add('active');
    }
  }

  // ---------- player ----------
  // App điện thoại: mỗi lần đổi video trong iframe trình duyệt ghi thêm 1 bước lịch sử, làm nút Back
  // quay lại video cũ thay vì màn hình trước. Gỡ iframe ra rồi gắn lại thì không bị ghi.
  function setFrame(url) {
    const f = el.playerFrame, box = f.parentNode;
    if (IS_PWA) f.remove();
    if (url) f.src = url; else f.removeAttribute('src');
    if (IS_PWA) box.appendChild(f);
  }
  function play(id, scrollPdf = true) {
    const c = codes.find((x) => x.id === id);
    if (!c) return;
    activeId = id;
    emit('app-play');
    const yt = youtubeInfo(c.text);
    el.nowPlaying.textContent = codeLabel(c);
    el.nowPlaying.title = c.text;
    if (yt && IS_HTTP) {
      const params = new URLSearchParams({ autoplay: '1', rel: '0', modestbranding: '1', playsinline: '1' });
      if (yt.start) params.set('start', yt.start);
      // enablejsapi: để thanh dưới video chỉnh tốc độ và lặp đoạn A–B (tools.js)
      params.set('enablejsapi', '1');
      if (/^https?:/.test(location.origin)) params.set('origin', location.origin);
      setFrame(`https://www.youtube-nocookie.com/embed/${yt.id}?${params}`);
      el.playerFrame.hidden = false;
      el.playerEmpty.hidden = true;
    } else {
      // Link không phải YouTube, hoặc đang mở bằng file:// -> mở tab mới
      window.open(c.text, '_blank', 'noopener');
      setFrame(null);
      el.playerFrame.hidden = true;
      el.playerEmpty.hidden = false;
      el.playerEmpty.textContent = yt
        ? 'Đã mở video ở tab mới. (Chạy start.bat để xem ngay trong app.)'
        : 'Link này không phải YouTube nên đã được mở ở tab mới:\n' + c.text;
    }
    if (!watched.has(c.text)) {
      watched.add(c.text);
      store.set('watched:' + docKey, [...watched]);
      saveProgressSoon();
      renderList(); renderOverlays();
      if (linkMode) renderLinks();
    }
    markActive();
    if (linkMode) renderLinks();
    if (scrollPdf && c.box) scrollToPage(c.page, true, Math.max(0, c.box.y - 0.15));
    const item = el.list.querySelector(`.item[data-id="${id}"]`);
    if (item) item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    updateNav();
  }

  function updateNav() {
    const i = codes.findIndex((c) => c.id === activeId);
    el.prevBtn.disabled = i <= 0;
    el.nextBtn.disabled = i < 0 ? !codes.length : i >= codes.length - 1;
  }

  function step(d) {
    if (!codes.length) return;
    const i = codes.findIndex((c) => c.id === activeId);
    const j = i < 0 ? 0 : Math.min(codes.length - 1, Math.max(0, i + d));
    play(codes[j].id);
  }

  // ---------- UI wiring ----------
  el.fileInput.addEventListener('change', () => openFromFile(el.fileInput.files[0]));
  el.fileSelect.addEventListener('change', () => {
    const v = el.fileSelect.value;
    const i = v.indexOf(':');
    if (i < 0) return;
    const src = v.slice(0, i), key = v.slice(i + 1);
    if (src === 'server') openFromServer(key);
    else if (src === 'book') openBook(key);
    else openFromRecent(key);
  });
  el.zoomIn.addEventListener('click', () => setZoom(scale * 1.15));
  el.zoomOut.addEventListener('click', () => setZoom(scale / 1.15));
  el.fitWidth.addEventListener('click', fitWidth);
  el.prevBtn.addEventListener('click', () => step(-1));
  el.nextBtn.addEventListener('click', () => step(1));
  el.openExt.addEventListener('click', () => {
    const c = codes.find((x) => x.id === activeId);
    if (c) window.open(c.text, '_blank', 'noopener');
  });
  el.filter.addEventListener('input', renderList);
  el.rescan.addEventListener('click', () => { if (doc) scanAll(); });
  el.viewer.addEventListener('scroll', () => requestAnimationFrame(updatePageInfo), { passive: true });

  el.viewer.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });

  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.ctrlKey && (e.key === '+' || e.key === '=')) { e.preventDefault(); setZoom(scale * 1.15); }
    else if (e.ctrlKey && e.key === '-') { e.preventDefault(); setZoom(scale / 1.15); }
    else if (e.ctrlKey && e.key === '0') { e.preventDefault(); fitWidth(); }
    else if (!e.ctrlKey && !e.altKey && (e.key === 'n' || e.key === 'N')) step(1);
    else if (!e.ctrlKey && !e.altKey && (e.key === 'p' || e.key === 'P')) step(-1);
    else if (e.key === 'PageDown' || e.key === 'PageUp') {
      e.preventDefault();
      scrollToPage(currentPage() + (e.key === 'PageDown' ? 1 : -1));
    }
  });

  // kéo thả file
  ['dragenter', 'dragover'].forEach((t) => el.viewer.addEventListener(t, (e) => {
    e.preventDefault(); el.viewer.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach((t) => el.viewer.addEventListener(t, () => el.viewer.classList.remove('dragover')));
  el.viewer.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = [...e.dataTransfer.files].find((x) => /\.pdf$/i.test(x.name) || x.type === 'application/pdf');
    if (!f) return;
    if (IS_GAS) openAddDialog(f); else openFromFile(f);
  });

  // thanh kéo đổi độ rộng
  const savedW = store.get('sideWidth', 0);
  if (savedW) el.side.style.width = savedW + 'px';
  el.splitter.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    el.splitter.setPointerCapture(e.pointerId);
    el.splitter.classList.add('drag');
    el.playerFrame.style.pointerEvents = 'none';
    const move = (ev) => {
      const w = Math.min(window.innerWidth * 0.75, Math.max(300, window.innerWidth - ev.clientX));
      el.side.style.width = w + 'px';
    };
    const up = () => {
      el.splitter.removeEventListener('pointermove', move);
      el.splitter.removeEventListener('pointerup', up);
      el.splitter.classList.remove('drag');
      el.playerFrame.style.pointerEvents = '';
      store.set('sideWidth', el.side.getBoundingClientRect().width);
      renderVisible();
    };
    el.splitter.addEventListener('pointermove', move);
    el.splitter.addEventListener('pointerup', up);
  });

  window.addEventListener('resize', () => { if (autoFit && pages.length) fitWidth(); else renderVisible(); });

  // =====================================================================
  // ---------- bản web: sách dạng ảnh trên Google Drive ----------
  // =====================================================================
  const pageUrls = new Map();      // số trang -> object URL (chỉ trong bộ nhớ, không lưu xuống máy)
  const pendingPages = new Set();
  const inflightPages = new Set();
  let bookToken = 0;
  let pageLoaderBusy = false;

  const pageFileName = (n, meta) => 'p' + String(n).padStart(3, '0') + '.' + (meta.ext || 'webp');

  function showBookPage(n) {
    const p = pages[n - 1];
    const url = pageUrls.get(n);
    if (!p || !url) return;
    if (!p.img) {
      p.img = new Image();
      p.img.className = 'pageimg';
      p.img.alt = 'Trang ' + n;
      p.wrap.replaceChild(p.img, p.canvas);
    }
    if (p.img.src !== url) p.img.src = url;
  }

  function requestBookPage(n) {
    if (!book || n < 1 || n > pages.length) return;
    if (pageUrls.has(n)) { showBookPage(n); return; }
    if (inflightPages.has(n)) return;
    pendingPages.add(n);
    pumpPages();
  }

  async function pumpPages() {
    if (pageLoaderBusy || !book) return;
    pageLoaderBusy = true;
    const token = bookToken;
    try {
      while (pendingPages.size && token === bookToken) {
        const cur = currentPage();
        const batch = [...pendingPages].sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur)).slice(0, 3);
        batch.forEach((n) => { pendingPages.delete(n); inflightPages.add(n); });
        try {
          const res = await api('getPages', book.id, batch.map((n) => pageFileName(n, book.meta)));
          if (token !== bookToken) return;
          res.forEach((r, i) => {
            if (!r) return;
            const n = batch[i];
            pageUrls.set(n, URL.createObjectURL(new Blob([b64ToBytes(r.data)], { type: r.mime })));
            showBookPage(n);
          });
        } catch (e) {
          console.warn('Không tải được trang', batch, e);
          if (token !== bookToken) return;
          setStatus('Lỗi tải trang: ' + errMsg(e));
        } finally {
          batch.forEach((n) => inflightPages.delete(n));
        }
      }
    } finally {
      pageLoaderBusy = false;
    }
  }

  async function openBook(id) {
    await closeDoc();
    const b = books.find((x) => x.id === id);
    store.set('lastFile', { src: 'book', name: id });
    selectOption('book', id);
    setStatus('Đang mở sách…');
    let meta, progress;
    try {
      [meta, progress] = await Promise.all([
        api('getBook', id).then((t) => JSON.parse(t)),
        loadProgress({ src: 'book', key: id }),
      ]);
    } catch (e) {
      setStatus('Không mở được sách: ' + errMsg(e));
      return false;
    }
    book = { id, name: (b && b.name) || meta.name, meta };
    docName = book.name; docSize = 0; docKey = 'book:' + id;
    progressRef = { src: 'book', key: id };
    el.fileName.textContent = book.name;
    el.dropHint.hidden = true;
    el.rescan.hidden = true;
    watched = new Set((progress && progress.watched) || []);
    Object.assign(titles, (progress && progress.titles) || {});
    buildPages(meta.pages);
    codes = meta.codes || [];
    if (b) { b.codes = codes.length; if (IS_GAS) renderSidebar(); }
    renderList(); renderOverlays(); updateNav();
    if (IS_PWA) fitWidth();
    const lastPage = (progress && progress.lastPage) || 1;
    if (lastPage > 1) scrollToPage(lastPage, false);
    renderVisible();
    setStatus(`${codes.length} mã QR · ${meta.pages.length} trang`);
    fetchTitles();
    return true;
  }

  async function loadBooks() {
    books = [];
    try { books = (await api('listBooks')) || []; } catch (e) { setStatus('Không đọc được Google Drive: ' + errMsg(e)); }
    await fillFileSelect();
  }

  // ---------- bản web: thêm sách (PDF -> ảnh WebP + quét QR -> Drive) ----------
  let addBusy = false;
  let addCancelled = false;
  let addPickedFile = null;

  async function openAddDialog(file = null) {
    if (!authToken) return;
    el.addDlg.hidden = false;
    el.addProgress.textContent = '';
    el.addBar.hidden = true;
    el.addStart.disabled = false;
    el.addFile.value = '';
    addPickedFile = file;
    if (file) el.addName.value = file.name.replace(/\.pdf$/i, '');
    el.addDrive.innerHTML = '<option value="">— Đang tải danh sách… —</option>';
    try {
      const pdfs = (await api('listPdfs')) || [];
      el.addDrive.innerHTML = '';
      const o0 = document.createElement('option');
      o0.value = ''; o0.textContent = pdfs.length ? '— Không chọn —' : '— Không có PDF nào trong thư mục Guitar PDF —';
      el.addDrive.appendChild(o0);
      for (const f of pdfs) {
        const o = document.createElement('option');
        o.value = f.id; o.textContent = f.name; o.dataset.name = f.name;
        el.addDrive.appendChild(o);
      }
    } catch (e) {
      el.addDrive.innerHTML = '<option value="">— Không đọc được Drive —</option>';
    }
  }

  el.addFile.addEventListener('change', () => {
    const f = el.addFile.files[0];
    addPickedFile = f || null;
    if (f) { el.addDrive.value = ''; el.addName.value = f.name.replace(/\.pdf$/i, ''); }
  });
  el.addDrive.addEventListener('change', () => {
    const o = el.addDrive.selectedOptions[0];
    if (o && o.value) {
      addPickedFile = null; el.addFile.value = '';
      el.addName.value = (o.dataset.name || '').replace(/\.pdf$/i, '').split('/').pop();
    }
  });
  el.addCancel.addEventListener('click', () => {
    if (addBusy) { addCancelled = true; el.addProgress.textContent = 'Đang hủy…'; return; }
    el.addDlg.hidden = true;
  });
  el.addBookBtn.addEventListener('click', () => openAddDialog());

  function pickImageFormat() {
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    return c.toDataURL('image/webp').startsWith('data:image/webp')
      ? { mime: 'image/webp', ext: 'webp' } : { mime: 'image/jpeg', ext: 'jpg' };
  }

  el.addStart.addEventListener('click', async () => {
    if (addBusy) return;
    const name = el.addName.value.trim();
    const driveId = el.addDrive.value;
    if (!addPickedFile && !driveId) { el.addProgress.textContent = 'Hãy chọn một file PDF.'; return; }
    if (!name) { el.addProgress.textContent = 'Hãy đặt tên sách.'; return; }
    addBusy = true; addCancelled = false;
    el.addStart.disabled = true;
    el.addCancel.textContent = 'Hủy';
    el.addBar.hidden = false; el.addBar.value = 0;
    let bookId = null;
    let pdf = null;
    try {
      el.addProgress.textContent = 'Đang đọc file PDF…';
      const bytes = addPickedFile ? new Uint8Array(await addPickedFile.arrayBuffer()) : b64ToBytes(await api('getPdfBase64', driveId));
      await needLibs();
      pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
      const fmt = pickImageFormat();
      bookId = await api('createBook', name);
      const meta = { app: 'guitar-pdf-qr', version: 2, name, created: new Date().toISOString(), ext: fmt.ext, pages: [], codes: [] };
      let batch = [];
      let upload = Promise.resolve();
      const flush = () => {
        const items = batch; batch = [];
        const prev = upload;
        upload = prev.then(() => (items.length ? api('uploadPages', bookId, items) : null));
        return upload;
      };
      for (let i = 1; i <= pdf.numPages; i++) {
        if (addCancelled) throw new Error('CANCELLED');
        el.addProgress.textContent = `Đang xử lý trang ${i}/${pdf.numPages} – tìm thấy ${meta.codes.length} mã QR`;
        let imgData = null;
        const found = await scanPage(i, pdf, (canvas, vp1) => {
          meta.pages.push({ w: vp1.width, h: vp1.height });
          const out = document.createElement('canvas');
          out.width = Math.round(vp1.width * IMG_SCALE); out.height = Math.round(vp1.height * IMG_SCALE);
          const octx = out.getContext('2d');
          octx.imageSmoothingQuality = 'high';
          octx.drawImage(canvas, 0, 0, out.width, out.height);
          imgData = out.toDataURL(fmt.mime, IMG_QUALITY).split(',')[1];
        });
        for (const c of found) { c.id = meta.codes.length; meta.codes.push(c); }
        batch.push({ name: pageFileName(i, meta), mime: fmt.mime, data: imgData });
        if (batch.length >= 3) await flush().catch((e) => { throw e; });
        el.addBar.value = Math.round((i / pdf.numPages) * 95);
      }
      await flush();
      if (addCancelled) throw new Error('CANCELLED');
      el.addProgress.textContent = 'Đang lưu danh sách mã QR…';
      await api('finishBook', bookId, JSON.stringify(meta));
      el.addBar.value = 100;
      el.addProgress.textContent = `Xong: ${meta.pages.length} trang, ${meta.codes.length} mã QR.`;
      await loadBooks();
      el.addDlg.hidden = true;
      await bookAddedToCategory(bookId, name);
    } catch (e) {
      if (bookId) { try { await api('deleteBook', bookId); } catch {} }
      el.addProgress.textContent = errMsg(e) === 'CANCELLED' ? 'Đã hủy.' : 'Lỗi: ' + errMsg(e);
    } finally {
      if (pdf) { try { await pdf.destroy(); } catch {} }
      addPickedFile = null;
      addBusy = false;
      el.addStart.disabled = false;
      el.addCancel.textContent = 'Đóng';
    }
  });

  // =====================================================================
  // ---------- đăng nhập (bản web) ----------
  // =====================================================================
  const errMsg = (e) => String(e && e.message ? e.message : e).replace(/^(Exception|Error):\s*/, '');
  let authToken = store.get('authToken', null);
  let loginWaiters = [];

  // Gọi hàm phía Google kèm token; hết phiên thì xóa dữ liệu trên máy và hiện trang đăng nhập
  async function api(fn, ...args) {
    try {
      const r = await gas(fn, authToken, ...args);
      lastActivity = Date.now();
      return r;
    } catch (e) {
      if (errMsg(e).includes('AUTH_REQUIRED')) {
        signOutLocal('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
      }
      throw e;
    }
  }

  window.__gasApi = api;   // cho tools.js (trang chỉnh dây)

  function setToken(t) {
    authToken = t;
    if (t) store.set('authToken', t);
    else { try { localStorage.removeItem('authToken'); sessionStorage.removeItem('authToken'); } catch {} }
    el.logoutBtn.hidden = !t;
    el.logoutAllBtn.hidden = !t;
    // cho tools.js: đăng nhập xong thì tải nhật ký tập, đăng xuất thì xóa khỏi bộ nhớ
    window.dispatchEvent(new CustomEvent('gas-auth', { detail: { on: !!t } }));
  }

  let authMode = 'login';   // 'login' | 'setup'
  function setAuthMode(mode, status, note) {
    authMode = mode;
    const setup = mode === 'setup';
    el.codeRow.hidden = !setup;
    el.pass2Row.hidden = !setup;
    el.authCode.required = setup;
    el.authPass2.required = setup;
    el.authPass.autocomplete = setup ? 'new-password' : 'current-password';
    el.authSubmit.textContent = setup ? 'Tạo tài khoản' : 'Đăng nhập';
    el.authHint.textContent = setup
      ? 'Tạo tài khoản / đổi mật khẩu.\nLấy mã cài đặt: trong trình soạn thảo Apps Script, chọn hàm taoMaCaiDat, bấm Chạy, mã nằm trong Nhật ký thực thi.'
      : 'Đăng nhập để học.\n' + (IS_PWA ? 'Đóng app' : 'Đóng trình duyệt') + ' hoặc không dùng 2 giờ là tự đăng xuất.';
    el.authSwitch.textContent = setup ? 'Đã có tài khoản? Đăng nhập' : 'Tạo tài khoản / quên mật khẩu';
    el.authSwitch.hidden = setup && !(status && status.configured);
    el.authError.textContent = note || '';
  }

  function requireLogin(status, note) {
    el.auth.hidden = false;
    setAuthMode(status && !status.configured ? 'setup' : 'login', status, note);
    setTimeout(() => (authMode === 'setup' ? el.authCode : (el.authUser.value ? el.authPass : el.authUser)).focus(), 50);
    return new Promise((resolve) => loginWaiters.push(resolve));
  }

  el.authSwitch.addEventListener('click', (e) => {
    e.preventDefault();
    setAuthMode(authMode === 'setup' ? 'login' : 'setup', { configured: true });
  });

  el.authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    el.authError.textContent = '';
    if (authMode === 'setup' && el.authPass.value !== el.authPass2.value) {
      el.authError.textContent = 'Hai lần nhập mật khẩu không giống nhau.';
      return;
    }
    el.authSubmit.disabled = true;
    const remember = el.authRemember.checked;
    try {
      const r = authMode === 'setup'
        ? await gas('setupAccount', el.authCode.value, el.authUser.value, el.authPass.value, remember)
        : await gas('login', el.authUser.value, el.authPass.value, remember);
      // chọn nơi lưu: ghi nhớ -> localStorage, không -> chỉ trong phiên trình duyệt
      try {
        clearLocal();
        sessionStorage.clear();
        if (remember) localStorage.setItem('remember', '1');
      } catch {}
      setToken(r.token);
      store.set('authUser', r.user);
      el.authPass.value = el.authPass2.value = el.authCode.value = '';
      el.authRemember.checked = false;
      el.auth.hidden = true;
      lastActivity = Date.now();
      const w = loginWaiters; loginWaiters = [];
      w.forEach((f) => f());
    } catch (err) {
      el.authError.textContent = errMsg(err);
    } finally {
      el.authSubmit.disabled = false;
    }
  });

  // Đăng xuất trên máy này: xóa sạch dữ liệu của app (kết quả quét, tiến độ, tên đăng nhập…)
  let signingOut = false;
  async function signOutLocal(note) {
    if (signingOut) return;
    signingOut = true;
    try {
      setToken(null);
      el.addDlg.hidden = true;
      await closeDoc();
      books = []; cats = []; curCat = null;
      renderSidebar(); setMode('none');
      setFrame(null); el.playerFrame.hidden = true; el.playerEmpty.hidden = false;
      el.nowPlaying.textContent = '';
      for (const k of Object.keys(titles)) delete titles[k];
      watched = new Set();
      await wipeLocalData();
      el.authUser.value = '';
      await fillFileSelect();
      renderList();
      setStatus('');
    } finally {
      signingOut = false;
    }
    init(note);
  }

  el.logoutBtn.addEventListener('click', async () => {
    const t = authToken;
    try { await gas('logout', t); } catch {}
    signOutLocal('Đã đăng xuất.');
  });
  el.logoutAllBtn.addEventListener('click', async () => {
    const t = authToken;
    try { await gas('logoutAll', t); } catch {}
    signOutLocal('Đã đăng xuất trên mọi máy.');
  });

  // Tự đăng xuất khi không dùng 2 giờ (máy chủ cũng tự hủy phiên)
  let lastActivity = Date.now();
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((t) =>
    window.addEventListener(t, () => { lastActivity = Date.now(); }, { passive: true, capture: true }));
  if (IS_GAS) {
    setInterval(() => {
      if (authToken && Date.now() - lastActivity > IDLE_MS) {
        const t = authToken;
        gas('logout', t).catch(() => {});
        signOutLocal('Đã tự đăng xuất vì không dùng 2 giờ.');
      }
    }, 60 * 1000);
  }


  // =====================================================================
  // ---------- bản web: dạng bài tập (menu tự ẩn bên trái) ----------
  // Mỗi dạng bài tập là 1 cuốn sách PDF (đã chuyển thành ảnh) HOẶC 1 danh sách link.
  // Lưu ở Google Drive: "Guitar PDF/categories.json"
  // =====================================================================
  let cats = [];            // [{id, name, kind: 'empty'|'book'|'links', bookId?, links?: [{id, title, url}]}]
  let curCat = null;
  let linkMode = false;
  let addTargetCat = null;  // dạng bài tập đang chờ tải sách lên
  const CAT_COLORS = ['#f0a63a', '#4ea1ff', '#6fcf97', '#d58cf0', '#f07a7a'];
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const catById = (id) => cats.find((c) => c.id === id);

  async function saveCats() {
    try { await api('saveCategories', JSON.stringify(cats)); }
    catch (e) { setStatus('Không lưu được dạng bài tập: ' + errMsg(e)); throw e; }
  }

  async function loadCategories() {
    let data = null;
    try { data = JSON.parse((await api('getCategories')) || 'null'); }
    catch (e) { setStatus('Không đọc được dạng bài tập: ' + errMsg(e)); }
    if (Array.isArray(data)) cats = data.filter((c) => c && c.id && c.name);
    else {
      // lần đầu: đưa các sách đang có vào menu (cuốn đầu tiên = "Đệm hát cơ bản")
      const sorted = [...books].sort((a, b) => (/guitar/i.test(b.name) ? 1 : 0) - (/guitar/i.test(a.name) ? 1 : 0));
      cats = sorted.map((b, i) => ({ id: newId() + i, name: i === 0 ? 'Đệm hát cơ bản' : b.name, kind: 'book', bookId: b.id }));
      if (cats.length) { try { await saveCats(); } catch {} }
    }
    renderSidebar();
  }

  function catSubtitle(c) {
    if (c.kind === 'book') {
      const b = books.find((x) => x.id === c.bookId);
      if (!b) return 'Sách PDF (không tìm thấy trên Drive)';
      const n = b.codes != null ? b.codes : c.videos;
      return 'Sách PDF' + (n != null ? ` · ${n} video` : '');
    }
    if (c.kind === 'links') return `Danh sách link · ${(c.links || []).length} bài`;
    return 'Chưa có bài học';
  }

  function renderSidebar() {
    el.catList.innerHTML = '';
    cats.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sb-item' + (curCat && curCat.id === c.id ? ' active' : '');
      b.title = c.name;
      const ic = document.createElement('span');
      ic.className = 'sb-icon';
      ic.style.background = CAT_COLORS[i % CAT_COLORS.length];
      ic.textContent = (c.name.trim()[0] || '?').toUpperCase();
      const lab = document.createElement('span');
      lab.className = 'sb-label';
      const n = document.createElement('span'); n.className = 'sb-name'; n.textContent = c.name;
      const sub = document.createElement('span'); sub.className = 'sb-sub'; sub.textContent = catSubtitle(c);
      lab.append(n, sub);
      b.append(ic, lab);
      b.addEventListener('click', () => { if (!curCat || curCat.id !== c.id) openCategory(c.id); });
      el.catList.appendChild(b);
    });
  }

  function setMode(m) {
    linkMode = m === 'links';
    document.body.classList.remove('mode-book', 'mode-links', 'mode-empty', 'mode-none');
    document.body.classList.add('mode-' + m);
    el.emptyView.hidden = m !== 'empty';
    el.linksView.hidden = m !== 'links';
    const hasCat = !!curCat && m !== 'none';
    el.catKind.hidden = el.catRename.hidden = el.catDelete.hidden = !hasCat;
    resetDelete();
  }

  function stopPlayer() {
    setFrame(null); el.playerFrame.hidden = true; el.playerEmpty.hidden = false;
    el.nowPlaying.textContent = '';
  }

  async function openCategory(id) {
    const c = catById(id);
    if (!c) return;
    await closeDoc();
    stopPlayer();
    curCat = c;
    store.set('lastCat', id);
    el.fileName.textContent = c.name;
    emit('app-category', { kind: c.kind });
    el.catKind.textContent = c.kind === 'book' ? 'Sách PDF' : c.kind === 'links' ? 'Danh sách link' : 'Chưa có bài học';
    renderSidebar();
    if (!document.body.classList.contains('pinned')) el.sidebar.classList.remove('open');
    if (c.kind === 'book') {
      setMode('book');
      if (!books.some((b) => b.id === c.bookId)) {
        setStatus('Không tìm thấy sách của dạng này trên Google Drive.');
        return;
      }
      const ok = await openBook(c.bookId);
      if (curCat !== c) return;
      el.fileName.textContent = c.name;
      if (ok && c.videos !== codes.length) { c.videos = codes.length; renderSidebar(); saveCats().catch(() => {}); }
    } else if (c.kind === 'links') {
      setMode('links');
      docName = c.name; docSize = 0; docKey = 'links:' + c.id;
      el.pageInfo.textContent = '';
      linksToCodes();
      const ref = { src: 'book', key: 'L-' + c.id };
      progressRef = ref;
      renderLinks(); updateNav();
      setStatus('');
      const pr = await loadProgress(ref);
      if (progressRef !== ref) return;
      watched = new Set((pr && pr.watched) || []);
      renderLinks();
    } else {
      setMode('empty');
      el.pageInfo.textContent = '';
      el.emptyText.textContent = `“${c.name}” chưa có bài học. Chọn cách thêm bài:`;
      setStatus('');
    }
  }

  function linksToCodes() {
    codes = (curCat.links || []).map((l, i) => ({ id: i, page: 0, text: l.url, title: l.title }));
  }

  // ----- menu: mở/ẩn, ghim -----
  let sbCloseTimer = 0;
  el.sidebar.addEventListener('mouseenter', () => { clearTimeout(sbCloseTimer); el.sidebar.classList.add('open'); });
  el.sidebar.addEventListener('mouseleave', () => {
    if (document.body.classList.contains('pinned') || !el.catCreate.hidden) return;
    sbCloseTimer = setTimeout(() => el.sidebar.classList.remove('open'), 250);
  });
  // màn hình cảm ứng: chạm vào thanh hẹp để mở
  el.sidebar.addEventListener('click', (e) => {
    if (!el.sidebar.classList.contains('open')) { e.preventDefault(); e.stopPropagation(); el.sidebar.classList.add('open'); }
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (!el.sidebar.contains(e.target) && !document.body.classList.contains('pinned') && el.catCreate.hidden) el.sidebar.classList.remove('open');
  });
  el.sbPin.addEventListener('click', () => {
    const on = !document.body.classList.contains('pinned');
    document.body.classList.toggle('pinned', on);
    el.sbPin.classList.toggle('on', on);
    store.set('sbPinned', on);
    el.sidebar.classList.add('open');
  });

  // ----- tạo / đổi tên dạng bài tập (dùng chung ô nhập ở cuối menu) -----
  let renaming = null;
  function showCatForm(cat) {
    renaming = cat || null;
    el.sidebar.classList.add('open');
    el.catCreate.hidden = false;
    el.catCreateBtn.hidden = true;
    el.catCreate.querySelector('label').firstChild.textContent = cat ? 'Đổi tên dạng bài tập' : 'Tên dạng bài tập';
    el.catCreate.querySelector('button[type=submit]').textContent = cat ? 'Lưu' : 'Tạo';
    el.catNewName.value = cat ? cat.name : '';
    setTimeout(() => { el.catNewName.focus(); el.catNewName.select(); }, 30);
  }
  function hideCatForm() {
    el.catCreate.hidden = true;
    el.catCreateBtn.hidden = false;
    renaming = null;
  }
  el.catCreateBtn.addEventListener('click', () => showCatForm(null));
  el.catCreateCancel.addEventListener('click', hideCatForm);
  el.catNewName.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCatForm(); });
  el.catRename.addEventListener('click', () => { if (curCat) showCatForm(curCat); });
  el.catCreate.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = el.catNewName.value.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) { el.catNewName.focus(); return; }
    if (renaming) {
      const c = renaming;
      c.name = name;
      hideCatForm();
      if (curCat === c) el.fileName.textContent = name;
      renderSidebar();
      try { await saveCats(); setStatus('Đã đổi tên.'); } catch {}
      return;
    }
    const c = { id: newId(), name, kind: 'empty' };
    cats.push(c);
    hideCatForm();
    renderSidebar();
    try { await saveCats(); } catch { cats = cats.filter((x) => x !== c); renderSidebar(); return; }
    openCategory(c.id);
  });

  // ----- xóa dạng bài tập (bấm 2 lần để chắc chắn) -----
  let delTimer = 0;
  function resetDelete() {
    clearTimeout(delTimer);
    el.catDelete.textContent = 'Xóa';
    el.catDelete.classList.remove('danger');
    el.catDelete.dataset.armed = '';
  }
  el.catDelete.addEventListener('click', async () => {
    if (!curCat) return;
    if (!el.catDelete.dataset.armed) {
      el.catDelete.dataset.armed = '1';
      el.catDelete.textContent = 'Bấm lần nữa để xóa';
      el.catDelete.classList.add('danger');
      delTimer = setTimeout(resetDelete, 4000);
      return;
    }
    resetDelete();
    const c = curCat;
    const idx = cats.indexOf(c);
    cats = cats.filter((x) => x !== c);
    try { await saveCats(); } catch { cats.splice(idx, 0, c); renderSidebar(); return; }
    await closeDoc(); stopPlayer();
    curCat = null;
    el.fileName.textContent = '';
    const next = cats[Math.max(0, idx - 1)];
    if (next) openCategory(next.id);
    else { renderSidebar(); setMode('none'); setStatus((IS_PWA ? 'Mở mục Bài tập, bấm ＋ để tạo dạng bài tập' : 'Bấm ＋ ở menu bên trái để tạo dạng bài tập') + '.'); }
    if (c.kind === 'book') setStatus('Đã xóa dạng bài tập (ảnh sách vẫn còn trong Google Drive, thư mục Guitar PDF).');
  });

  // ----- dạng bài tập trống: chọn tải sách hoặc thêm link -----
  el.chooseBook.addEventListener('click', () => {
    if (!curCat) return;
    addTargetCat = curCat;
    openAddDialog().then(() => { if (!el.addName.value) el.addName.value = curCat ? curCat.name : ''; });
    el.addName.value = curCat.name;
  });
  el.chooseLinks.addEventListener('click', async () => {
    if (!curCat) return;
    curCat.kind = 'links'; curCat.links = [];
    try { await saveCats(); } catch { curCat.kind = 'empty'; delete curCat.links; return; }
    openCategory(curCat.id).then(() => el.linkUrl.focus());
  });

  async function bookAddedToCategory(bookId, name) {
    const c = addTargetCat && catById(addTargetCat.id);
    addTargetCat = null;
    if (c && c.kind === 'empty') {
      c.kind = 'book'; c.bookId = bookId;
    } else {
      cats.push({ id: newId(), name, kind: 'book', bookId });
    }
    try { await saveCats(); } catch {}
    const target = c && c.bookId === bookId ? c : cats[cats.length - 1];
    renderSidebar();
    await openCategory(target.id);
  }

  // ----- danh sách link -----
  async function fetchVideoTitle(url) {
    try {
      const r = await fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url));
      if (!r.ok) return '';
      const j = await r.json();
      return (j && j.title) || '';
    } catch { return ''; }
  }

  el.linkForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!curCat || curCat.kind !== 'links') return;
    el.linkError.textContent = '';
    let url = el.linkUrl.value.trim();
    if (url && !/^[a-z]+:\/\//i.test(url)) url = 'https://' + url;
    let ok = false;
    try { const u = new URL(url); ok = /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !/\s/.test(url); } catch {}
    if (!ok) { el.linkError.textContent = 'Link không hợp lệ. Hãy dán link bắt đầu bằng https://'; return; }
    const c = curCat;
    el.linkForm.querySelector('button').disabled = true;
    try {
      let title = el.linkTitle.value.trim();
      if (!title && youtubeInfo(url)) title = await fetchVideoTitle(url);
      if (!title) title = 'Bài ' + ((c.links || []).length + 1);
      c.links = c.links || [];
      c.links.push({ id: newId(), title: title.slice(0, 200), url });
      try { await saveCats(); } catch { c.links.pop(); return; }
      el.linkUrl.value = ''; el.linkTitle.value = '';
      if (curCat === c) { linksToCodes(); renderLinks(); updateNav(); }
      renderSidebar();
      el.linkUrl.focus();
    } finally {
      el.linkForm.querySelector('button').disabled = false;
    }
  });

  const svg = (d) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  let dragFrom = -1;

  function renderLinks() {
    if (!linkMode || !curCat) return;
    const links = curCat.links || [];
    el.linkList.innerHTML = '';
    el.listTitle.textContent = `Danh sách (${links.length})`;
    if (!links.length) {
      const e = document.createElement('li');
      e.className = 'lk-empty';
      e.textContent = 'Chưa có link nào. Dán link video ở ô phía trên rồi bấm “Thêm vào danh sách”.';
      el.linkList.appendChild(e);
      return;
    }
    links.forEach((l, i) => {
      const li = document.createElement('li');
      li.className = 'lk' + (activeId === i ? ' active' : '') + (watched.has(l.url) ? ' watched' : '');
      li.dataset.idx = i;
      const num = document.createElement('span'); num.className = 'num'; num.textContent = i + 1;
      const main = document.createElement('button');
      main.type = 'button'; main.className = 'main'; main.title = 'Bấm để xem';
      const t = document.createElement('span'); t.className = 't'; t.textContent = l.title;
      const u = document.createElement('span'); u.className = 'u'; u.textContent = l.url;
      main.append(t, u);
      main.addEventListener('click', () => play(i, false));
      const seen = document.createElement('span'); seen.className = 'seen';
      seen.textContent = watched.has(l.url) ? '✓ Đã xem' : 'Chưa xem';
      const drag = document.createElement('span');
      drag.className = 'ic drag'; drag.title = 'Kéo để đổi thứ tự'; drag.innerHTML = svg('<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/>');
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'ic'; del.title = 'Xóa link'; del.innerHTML = svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>');
      del.addEventListener('click', async () => {
        if (!del.dataset.armed) {
          del.dataset.armed = '1'; del.title = 'Bấm lần nữa để xóa'; del.style.color = '#ff7b72';
          setTimeout(() => { del.dataset.armed = ''; del.title = 'Xóa link'; del.style.color = ''; }, 3000);
          return;
        }
        const c = curCat;
        const removed = c.links.splice(i, 1);
        try { await saveCats(); } catch { c.links.splice(i, 0, ...removed); return; }
        if (activeId === i) { activeId = null; stopPlayer(); } else if (activeId > i) activeId--;
        linksToCodes(); renderLinks(); renderSidebar(); updateNav();
      });
      li.draggable = true;
      li.addEventListener('dragstart', (e) => { dragFrom = i; li.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(i)); } catch {} });
      li.addEventListener('dragend', () => { dragFrom = -1; li.classList.remove('dragging'); });
      li.addEventListener('dragover', (e) => { if (dragFrom < 0) return; e.preventDefault(); li.classList.add('over'); });
      li.addEventListener('dragleave', () => li.classList.remove('over'));
      li.addEventListener('drop', (e) => { e.preventDefault(); li.classList.remove('over'); moveLink(dragFrom, i); });
      li.append(num, main, seen, drag, del);
      el.linkList.appendChild(li);
    });
  }

  async function moveLink(from, to) {
    const c = curCat;
    if (!c || from < 0 || from === to) return;
    const before = c.links.slice();
    const activeUrl = activeId != null && c.links[activeId] ? c.links[activeId].url : null;
    const [m] = c.links.splice(from, 1);
    c.links.splice(to, 0, m);
    if (activeUrl) activeId = c.links.findIndex((l) => l.url === activeUrl);
    linksToCodes(); renderLinks(); updateNav();
    try { await saveCats(); } catch { c.links = before; linksToCodes(); renderLinks(); }
  }

  // ---------- start ----------
  async function init(note) {
    renderList(); updateNav();
    if (IS_GAS) {
      el.openLabel.hidden = true;
      document.body.classList.add('gas');
      el.sidebar.hidden = false;
      document.body.classList.toggle('pinned', !!store.get('sbPinned', false));
      el.sbPin.classList.toggle('on', document.body.classList.contains('pinned'));
      if (document.body.classList.contains('pinned')) el.sidebar.classList.add('open');
      el.dropHint.querySelector('p').innerHTML = IS_PWA ? 'Mở mục <b>Bài tập</b> ở menu dưới để chọn bài'
        : 'Chọn dạng bài tập ở menu bên trái<br>hoặc bấm <b>＋</b> để tạo mới';
      el.authUser.value = store.get('authUser', '') || '';
      let st = null;
      try { st = await gas('authStatus', authToken); } catch (e) { setStatus('Lỗi kết nối: ' + errMsg(e)); return; }
      if (st.loggedIn) setToken(authToken);
      else {
        if (authToken) {   // phiên cũ đã hết hạn -> xóa sạch dữ liệu còn sót trên máy
          setToken(null);
          await wipeLocalData();
          el.authUser.value = '';
        }
        setToken(null);
        await requireLogin(st, note);
      }
      setStatus('Đang tải danh sách dạng bài tập…');
      await loadBooks();
      await loadCategories();
      setStatus('');
      const lastCat = store.get('lastCat', null);
      const c0 = cats.find((c) => c.id === lastCat) || cats[0];
      if (c0) return openCategory(c0.id);
      setMode('none');
      setStatus((IS_PWA ? 'Mở mục Bài tập, bấm ＋ để tạo dạng bài tập' : 'Bấm ＋ ở menu bên trái để tạo dạng bài tập') + ' đầu tiên.');
      return;
    }
    if (USE_SERVER) {
      try {
        const r = await fetch('__list');
        if (r.ok) { const j = await r.json(); if (Array.isArray(j)) serverFiles = j; }
      } catch {}
    }
    await fillFileSelect();

    // Mở lại file lần trước
    let last = store.get('lastFile', null);
    if (typeof last === 'string') last = { src: 'server', name: last };  // dữ liệu bản cũ
    if (last && last.src === 'local' && await openFromRecent(last.name)) return;
    if (last && last.src === 'server' && serverFiles.includes(last.name)) return openFromServer(last.name);
    if (serverFiles.length) return openFromServer(serverFiles[0]);
    const recent = await recentDB.list().catch(() => []);
    if (recent.length) openFromRecent(recent[0].name);
  }
  init();
})();
