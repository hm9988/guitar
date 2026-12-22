/* App điện thoại: nối tới Apps Script.
 * app.js / tools.js gọi google.script.run như trên bản web; ở đây lời gọi đó được đổi thành
 * fetch tới link /exec (hàm doPost trong web/Code.gs). Không có dữ liệu nào được lưu ở đây,
 * ngoài chính link kết nối.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const KEY = 'apiUrl';
  window.IS_PWA = true;
  window.PDF_WORKER = { url: 'lib/pdf.worker.min.js' };
  window.LAZY_LIBS = ['lib/pdf.min.js', 'lib/zxing-wasm-data.js', 'lib/zxing-reader.js'];

  // Chỉ nhận link web app của Google Apps Script; bỏ phần /u/1/ nếu có
  function cleanUrl(v) {
    const m = String(v || '').trim().match(/^https:\/\/script\.google\.com\/(?:u\/\d+\/)?macros\/(?:u\/\d+\/)?s\/([\w-]{20,})\/exec(?:[?#].*)?$/);
    return m ? `https://script.google.com/macros/s/${m[1]}/exec` : '';
  }
  const read = () => { try { return cleanUrl(localStorage.getItem(KEY)); } catch { return ''; } };

  let url = read();
  let waiters = [];
  const ready = () => (url ? Promise.resolve(url) : new Promise((r) => waiters.push(r)));

  function showConnect(msg, retry) {
    $('connect').hidden = false;
    $('cnError').textContent = msg || '';
    $('cnUrl').value = url;
    $('cnRetry').hidden = !retry;
    $('cnClose').hidden = !url || !!retry;
  }
  window.__connect = { show: showConnect };

  $('cnForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = cleanUrl($('cnUrl').value);
    if (!v) { $('cnError').textContent = 'Link chưa đúng. Link cần có dạng https://script.google.com/macros/s/…/exec'; return; }
    const changed = url && v !== url;
    try { localStorage.setItem(KEY, v); } catch {}
    if (changed || !$('cnRetry').hidden) { location.reload(); return; }
    url = v;
    $('connect').hidden = true;
    const w = waiters; waiters = [];
    w.forEach((f) => f(v));
  });
  $('cnRetry').addEventListener('click', () => location.reload());
  $('cnClose').addEventListener('click', () => { $('connect').hidden = true; });

  async function call(fn, args) {
    const target = await ready();
    let res;
    try {
      // text/plain: không cần preflight (Apps Script không trả lời OPTIONS).
      // credentials omit: không dính tới các tài khoản Google đang đăng nhập trên máy.
      res = await fetch(target, {
        method: 'POST', credentials: 'omit', redirect: 'follow', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ fn, args }),
      });
    } catch {
      throw new Error(navigator.onLine ? 'Không kết nối được tới Google Apps Script.' : 'Điện thoại đang không có mạng.');
    }
    let j = null;
    try { j = await res.json(); } catch {}
    if (!j || typeof j.ok !== 'boolean') throw new Error('Link này chưa hỗ trợ app điện thoại (cần cập nhật Code.gs).');
    if (!j.ok) throw new Error(j.error);
    return j.result;
  }

  const runner = (ok, fail) => new Proxy({}, {
    get: (_, name) => {
      if (name === 'withSuccessHandler') return (f) => runner(f, fail);
      if (name === 'withFailureHandler') return (f) => runner(ok, f);
      return (...args) => {
        call(name, args).then((r) => ok && ok(r), (e) => {
          // Lần gọi đầu tiên hỏng thì app chưa dùng được gì: hiện màn hình kết nối kèm nút thử lại
          if (name === 'authStatus') showConnect(e.message, true);
          if (fail) fail(e);
        });
      };
    },
  });
  window.google = { script: { run: runner(null, null) } };

  if (!url) showConnect();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
