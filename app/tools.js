// Công cụ học guitar: bộ đếm nhịp, điệu đánh dây, tăng tốc dần, chỉnh dây (micro), tra hợp âm.
// Không phụ thuộc app.js. Chỉ lưu cài đặt (tốc độ, điệu tự sửa…) trên trình duyệt.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const IS_GAS = !!(window.google && google.script && google.script.run);

  // Trang Apps Script không dùng được micro nên phải mở trang chỉnh dây riêng; app điện thoại (pwa/) thì dùng được.
  const NO_MIC = IS_GAS && !window.IS_PWA;

  // ---------- cài đặt ----------
  const KEY = 'toolsSettings';
  const mem = () => { try { return IS_GAS ? sessionStorage : localStorage; } catch { return null; } };
  const saved = (() => { try { return JSON.parse((mem() && mem().getItem(KEY)) || '{}') || {}; } catch { return {}; } })();
  const cfg = Object.assign({
    tab: 'beat', bpm: 80, meter: 4, sub: 1, vol: 70, pat: 'slow', custom: {},
    rFrom: 60, rTo: 100, rStep: 5, rBars: 8, chord: 'Am',
    pkSeq: '6 5 4 3 2 1 1 2 3 4 5 6', pkLen: 2, pkChord: '',
    rsub: 'beat', drill: 'change', ccA: 'Am', ccB: 'C', fqNames: false, speed: 1,
  }, saved);
  let saveTimer = 0;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { mem().setItem(KEY, JSON.stringify(cfg)); } catch {} }, 400); };

  // ---------- dữ liệu ----------
  const PATTERNS = {
    slow: { label: 'Slow 4/4', meter: 4, cells: ['B', '', 'X', 'U', 'D', 'U', 'X', 'U'] },
    ballad: { label: 'Ballad 4/4', meter: 4, cells: ['B', '', 'D', 'U', '', 'U', 'D', 'U'] },
    disco: { label: 'Disco 4/4', meter: 4, cells: ['D', 'U', 'X', 'U', 'D', 'U', 'X', 'U'] },
    bolero: { label: 'Bolero 4/4', meter: 4, cells: ['B', '', 'X', 'U', 'D', 'U', 'X', ''] },
    boston: { label: 'Boston 4/4', meter: 4, cells: ['B', '', 'X', 'U', 'B', '', 'X', 'U'] },
    valse: { label: 'Valse 3/4', meter: 3, cells: ['B', '', 'D', 'U', 'D', 'U'] },
    rock: { label: 'Slow rock 6/8', meter: 6, cells: ['B', '', 'D', '', 'D', '', 'B', '', 'D', '', 'D', ''] },
    tu: { label: 'Tự tạo 4/4', meter: 4, cells: ['D', '', 'D', '', 'D', '', 'D', ''] },
  };
  const SYM = { D: '↓', U: '↑', X: '✕', B: 'B', '': '·' };
  const CYCLE = ['D', 'U', 'X', 'B', ''];
  const OPEN = [40, 45, 50, 55, 59, 64];                // dây 6 -> dây 1
  const STR = ['E', 'A', 'D', 'G', 'B', 'E'];
  const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  // f: ngăn bấm từ dây 6 -> dây 1 (-1 = không đánh, 0 = buông); n: ngón (1 trỏ, 2 giữa, 3 áp út, 4 út)
  const CHORDS = {
    C: { f: [-1, 3, 2, 0, 1, 0], n: [0, 3, 2, 0, 1, 0], d: 'Đô trưởng' },
    Cm: { f: [-1, 3, 5, 5, 4, 3], n: [0, 1, 3, 4, 2, 1], d: 'Đô thứ (chặn ngăn 3)' },
    C7: { f: [-1, 3, 2, 3, 1, 0], n: [0, 3, 2, 4, 1, 0], d: 'Đô bảy' },
    D: { f: [-1, -1, 0, 2, 3, 2], n: [0, 0, 0, 1, 3, 2], d: 'Rê trưởng' },
    Dm: { f: [-1, -1, 0, 2, 3, 1], n: [0, 0, 0, 2, 3, 1], d: 'Rê thứ' },
    D7: { f: [-1, -1, 0, 2, 1, 2], n: [0, 0, 0, 2, 1, 3], d: 'Rê bảy' },
    Dm7: { f: [-1, -1, 0, 2, 1, 1], n: [0, 0, 0, 2, 1, 1], d: 'Rê thứ bảy' },
    E: { f: [0, 2, 2, 1, 0, 0], n: [0, 2, 3, 1, 0, 0], d: 'Mi trưởng' },
    Em: { f: [0, 2, 2, 0, 0, 0], n: [0, 2, 3, 0, 0, 0], d: 'Mi thứ' },
    E7: { f: [0, 2, 0, 1, 0, 0], n: [0, 2, 0, 1, 0, 0], d: 'Mi bảy' },
    Em7: { f: [0, 2, 0, 0, 0, 0], n: [0, 2, 0, 0, 0, 0], d: 'Mi thứ bảy' },
    F: { f: [1, 3, 3, 2, 1, 1], n: [1, 3, 4, 2, 1, 1], d: 'Fa trưởng (chặn ngăn 1)' },
    Fm: { f: [1, 3, 3, 1, 1, 1], n: [1, 3, 4, 1, 1, 1], d: 'Fa thứ (chặn ngăn 1)' },
    G: { f: [3, 2, 0, 0, 0, 3], n: [2, 1, 0, 0, 0, 3], d: 'Sol trưởng' },
    Gm: { f: [3, 5, 5, 3, 3, 3], n: [1, 3, 4, 1, 1, 1], d: 'Sol thứ (chặn ngăn 3)' },
    G7: { f: [3, 2, 0, 0, 0, 1], n: [3, 2, 0, 0, 0, 1], d: 'Sol bảy' },
    A: { f: [-1, 0, 2, 2, 2, 0], n: [0, 0, 1, 2, 3, 0], d: 'La trưởng' },
    Am: { f: [-1, 0, 2, 2, 1, 0], n: [0, 0, 2, 3, 1, 0], d: 'La thứ' },
    A7: { f: [-1, 0, 2, 0, 2, 0], n: [0, 0, 2, 0, 3, 0], d: 'La bảy' },
    Am7: { f: [-1, 0, 2, 0, 1, 0], n: [0, 0, 2, 0, 1, 0], d: 'La thứ bảy' },
    B: { f: [-1, 2, 4, 4, 4, 2], n: [0, 1, 2, 3, 4, 1], d: 'Si trưởng (chặn ngăn 2)' },
    Bm: { f: [-1, 2, 4, 4, 3, 2], n: [0, 1, 3, 4, 2, 1], d: 'Si thứ (chặn ngăn 2)' },
    B7: { f: [-1, 2, 1, 2, 0, 2], n: [0, 2, 1, 3, 0, 4], d: 'Si bảy' },
    Bb: { f: [-1, 1, 3, 3, 3, 1], n: [0, 1, 2, 3, 4, 1], d: 'Si giáng trưởng (chặn ngăn 1)' },
  };

  // ---------- giao diện chung ----------
  const panel = $('tools');
  if (!panel) return;
  const toolsBtn = $('toolsBtn');
  const tabs = [...panel.querySelectorAll('.tl-tabs [data-tab]')];
  const panes = {
    beat: $('tlBeat'), strum: $('tlStrum'), ramp: $('tlRamp'), tuner: $('tlTuner'), chord: $('tlChord'),
    practice: $('tlPractice'), log: $('tlLog'), links: $('tlLinks'), pick: $('tlPick'),
  };
  const isMetroTab = (t) => t === 'beat' || t === 'strum' || t === 'ramp' || t === 'pick';
  const RHYTHM = [['beat', 'Đếm nhịp'], ['strum', 'Điệu đánh dây'], ['ramp', 'Tăng tốc dần'], ['pick', 'Tập dây']];

  function showTab(t) {
    if (t === 'rhythm') t = isMetroTab(cfg.rsub) ? cfg.rsub : 'beat';
    if (!panes[t]) t = 'beat';
    if (t !== cfg.tab) {
      if (running) stop();
      if (t !== 'tuner') stopMic();
      if (t !== 'practice') ccStop(false);
    }
    cfg.tab = t;
    if (isMetroTab(t)) cfg.rsub = t;
    save();
    const top = isMetroTab(t) ? 'rhythm' : t;
    tabs.forEach((b) => b.classList.toggle('on', b.dataset.tab === top));
    for (const k in panes) panes[k].hidden = k !== t;
    $('tlMetro').hidden = $('tlRun').hidden = $('rhythmSeg').hidden = !isMetroTab(t);
    if (isMetroTab(t)) seg($('rhythmSeg'), RHYTHM, t, showTab);
    if (t === 'strum') renderCells();
    if (t === 'ramp') renderRamp();
    if (t === 'pick') renderPick();
    if (t === 'chord') renderChord();
    if (t === 'tuner') { if (NO_MIC && !panel.hidden) loadTunerUrl(); preloadOpen(); }
    if (t === 'practice') renderPractice();
    if (t === 'log') renderLog();
    if (t === 'links') { if (NO_MIC && !panel.hidden && !tunerUrl) loadTunerUrl(); renderLinks(); }
    renderLights();
  }
  tabs.forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  toolsBtn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toolsBtn.classList.toggle('on', !panel.hidden);
    if (panel.hidden) stopMic();
    else if ((cfg.tab === 'tuner' || cfg.tab === 'links') && NO_MIC) loadTunerUrl();
  });
  // Cho menu dưới của app điện thoại (pwa/mobile.js)
  window.__tools = {
    open(t) { panel.hidden = false; showTab(t || (cfg.tab === 'log' || cfg.tab === 'links' ? 'rhythm' : cfg.tab)); },
    close() { panel.hidden = true; stopMic(); },
    busy: () => running || !!micStream || ccRunning,
  };
  $('toolsClose').addEventListener('click', () => { panel.hidden = true; toolsBtn.classList.remove('on'); stopMic(); });

  // ---------- âm thanh ----------
  let ac = null;
  function audio() {
    if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  // Tiếng gõ mõ gỗ, âm trầm ấm (Minh không thích tiếng chát tai); bộ nén mềm giúp to mà không rè trên loa điện thoại
  let clickIn = null, clickVol = null, clickNoise = null;
  function clickBus() {
    if (clickIn) return;
    clickIn = ac.createWaveShaper();
    clickIn.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 2.4));
    clickVol = ac.createGain();
    clickIn.connect(clickVol).connect(ac.destination);
    clickNoise = ac.createBuffer(1, Math.round(ac.sampleRate * 0.012), ac.sampleRate);
    const d = clickNoise.getChannelData(0);
    d.forEach((_, i) => { d[i] = (Math.random() * 2 - 1) * (1 - i / d.length); });
  }
  function click(t, level) {          // level: 2 phách đầu, 1 phách, 0 phách phụ
    clickBus();
    clickVol.gain.value = 0.95 * (cfg.vol / 100);
    const f = level === 2 ? 1320 : level === 1 ? 980 : 784;
    const v = level === 2 ? 1 : level === 1 ? 0.6 : 0.22;
    const len = level === 0 ? 0.06 : 0.12;
    const part = (src, amount, dur) => {
      const g = ac.createGain();
      g.gain.setValueAtTime(v * amount, t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
      src.connect(g).connect(clickIn);
      src.start(t); src.stop(t + dur + 0.01);
    };
    for (const [ratio, amount, type] of [[1, 0.7, 'sine'], [1.5, 0.22, 'sine']]) {
      const o = ac.createOscillator();
      o.type = type; o.frequency.value = f * ratio;
      part(o, amount, len);
    }
    const n = ac.createBufferSource();
    n.buffer = clickNoise;
    part(n, 0.12, 0.012);
  }
  // Tạo tiếng dây sắt gảy (Karplus-Strong có chỉnh cao độ lẻ bằng bộ lọc allpass)
  function steelString(sr, freq, opts = {}) {
    const dur = opts.dur || 3.2;
    const len = Math.floor(sr * dur);
    const out = new Float32Array(len);
    const P = sr / freq;
    const N = Math.max(2, Math.floor(P - 0.5 - 0.15));
    const d = P - 0.5 - N;                       // phần lẻ do allpass đảm nhận
    const C = (1 - d) / (1 + d);
    const t60 = 3.8 - Math.min(2.2, Math.max(0, (freq - 82) / 110));
    const g = Math.pow(0.001, 1 / (freq * t60));
    // kích thích: nhiễu trắng, khử thành phần theo vị trí gảy (gần ngựa đàn), lọc nhẹ cho bớt chói
    const pickPos = Math.max(1, Math.round(N * 0.22));
    const noise = new Float32Array(N);
    for (let i = 0; i < N; i++) noise[i] = Math.random() * 2 - 1;
    let lp = 0;
    const bright = opts.bright == null ? 0.28 : opts.bright;
    for (let i = 0; i < N; i++) {
      const v = noise[i] - (i >= pickPos ? noise[i - pickPos] : 0);
      lp += bright * (v - lp);
      out[i] = lp;
    }
    let mean = 0; for (let i = 0; i < N; i++) mean += out[i]; mean /= N;
    for (let i = 0; i < N; i++) out[i] -= mean;
    let apX = 0, apY = 0;
    for (let n = N; n < len; n++) {
      const x = g * 0.5 * (out[n - N] + out[n - N - 1 >= 0 ? n - N - 1 : 0]);
      const y = C * x + apX - C * apY;
      apX = x; apY = y;
      out[n] = y;
    }
    // chuẩn hóa
    let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
    if (peak > 0) for (let i = 0; i < len; i++) out[i] /= peak;
    // tắt nhẹ ở cuối để khỏi "bụp"
    const fade = Math.floor(sr * 0.05);
    for (let i = 0; i < fade; i++) out[len - 1 - i] *= i / fade;
    return out;
  }
  // Tiếng đàn: dây gảy + thùng đàn (EQ) + nén nhẹ cho khỏi rè khi quét cả 6 dây
  const strCache = new Map();
  let body = null;
  function guitarOut() {
    if (body) return body;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 3; comp.attack.value = 0.003; comp.release.value = 0.25;
    const low = ac.createBiquadFilter(); low.type = 'peaking'; low.frequency.value = 105; low.Q.value = 1.2; low.gain.value = 4;
    const mid = ac.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 230; mid.Q.value = 1.4; mid.gain.value = 2.5;
    const box = ac.createBiquadFilter(); box.type = 'peaking'; box.frequency.value = 600; box.Q.value = 1; box.gain.value = -3;
    const air = ac.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 2500; air.gain.value = -5;
    const soft = ac.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 4200; soft.Q.value = 0.6;
    const out = ac.createGain(); out.gain.value = 0.8;
    low.connect(mid).connect(box).connect(air).connect(soft).connect(comp).connect(out).connect(ac.destination);
    body = low;
    return body;
  }
  // Tiếng đàn dây sắt thu âm thật: FluidR3 GM (Frank Wen, CC BY 3.0), bản mp3 của gleitz/midi-js-soundfonts.
  // Tải từng nốt khi cần (~17 KB/nốt), giữ trong bộ nhớ; tải không được thì dùng tiếng tổng hợp ở trên.
  const SAMPLE_URL = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/acoustic_guitar_steel-mp3/';
  const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const samples = new Map();          // midi -> Promise<AudioBuffer|null>
  const sampleReady = new Map();      // midi -> AudioBuffer
  let sampleFails = 0;
  function loadSample(m) {
    if (samples.has(m)) return samples.get(m);
    const p = (async () => {
      if (sampleFails >= 3) return null;
      try {
        const r = await fetch(SAMPLE_URL + FLAT[m % 12] + (Math.floor(m / 12) - 1) + '.mp3');
        if (!r.ok) throw new Error(r.status);
        const ab = await r.arrayBuffer();
        const b = await new Promise((ok, no) => audio().decodeAudioData(ab, ok, no));
        sampleReady.set(m, b);
        renderSoundNote();
        return b;
      } catch {
        sampleFails++; samples.delete(m);
        renderSoundNote();
        return null;
      }
    })();
    samples.set(m, p);
    return p;
  }
  // chờ tải các nốt (tối đa ms), rồi trả về
  const preload = (ms, list) => Promise.race([Promise.all(list.map(loadSample)), new Promise((r) => setTimeout(r, ms))]);
  const preloadOpen = () => { if (ac) OPEN.forEach(loadSample); };
  function renderSoundNote() {
    const e = $('soundNote');
    if (!e) return;
    e.textContent = sampleReady.size
      ? 'Tiếng đàn thu âm: FluidR3 GM (Frank Wen), giấy phép CC BY 3.0, qua gleitz/midi-js-soundfonts.'
      : sampleFails >= 3 ? 'Không tải được tiếng đàn thu âm (mạng chặn?), đang dùng tiếng tổng hợp.' : '';
  }
  let sampOut = null;
  function sampleOut() {
    if (sampOut) return sampOut;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 2.5; comp.attack.value = 0.005; comp.release.value = 0.3;
    const out = ac.createGain(); out.gain.value = 1.3;
    comp.connect(out).connect(ac.destination);
    sampOut = comp;
    return sampOut;
  }
  function pluck(f, t, len, vol) {
    const m = Math.round(69 + 12 * Math.log2(f / 440));
    const sb = sampleReady.get(m);
    if (sb) {
      const src = ac.createBufferSource(), g = ac.createGain();
      src.buffer = sb;
      src.playbackRate.value = f / hz(m);
      const end = Math.min(len, sb.duration);
      g.gain.setValueAtTime(Math.max(0.0002, vol), t);
      g.gain.setValueAtTime(Math.max(0.0002, vol), t + end - 0.12);
      g.gain.linearRampToValueAtTime(0, t + end);
      src.connect(g).connect(sampleOut());
      src.start(t); src.stop(t + end + 0.02);
      return;
    }
    if (m >= 28 && m <= 96) loadSample(m);   // lần sau sẽ có tiếng thật
    const key = Math.round(f * 100);
    let b = strCache.get(key);
    if (!b) {
      const data = steelString(ac.sampleRate, f);
      b = ac.createBuffer(1, data.length, ac.sampleRate);
      b.copyToChannel(data, 0);
      strCache.set(key, b);
    }
    const src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = b;
    g.gain.setValueAtTime(Math.max(0.0002, vol), t);
    if (len < b.duration) { g.gain.setValueAtTime(Math.max(0.0002, vol), t + len - 0.08); g.gain.linearRampToValueAtTime(0, t + len); }
    src.connect(g).connect(guitarOut());
    src.start(t); src.stop(t + Math.min(len, b.duration) + 0.02);
  }

  // ---------- bộ đếm nhịp ----------
  const clampB = (v) => Math.max(30, Math.min(240, Math.round(+v || 0)));
  const tempoName = (b) => (b < 66 ? 'Chậm' : b < 100 ? 'Vừa' : b < 140 ? 'Hơi nhanh' : 'Nhanh');
  let running = false, timer = 0, nextT = 0, n = 0, pos = -1, bar = 0, bpm = cfg.bpm;
  const pattern = () => {
    const p = PATTERNS[cfg.pat] || PATTERNS.slow;
    const c = cfg.custom[cfg.pat];
    return { ...p, cells: Array.isArray(c) && c.length === p.cells.length ? c : p.cells };
  };
  const steps = () => (cfg.tab === 'strum' ? { meter: pattern().meter, sub: 2 }
    : cfg.tab === 'pick' ? { meter: 4, sub: cfg.pkLen } : { meter: cfg.meter, sub: cfg.sub });

  function setBpm(v) {
    bpm = clampB(v);
    if (cfg.tab !== 'ramp' || !running) { cfg.bpm = bpm; save(); }
    $('bpmValue').textContent = bpm;
    $('bpmName').textContent = 'BPM · ' + tempoName(bpm);
    $('bpmRange').value = bpm;
    $('toolsMiniBpm').textContent = bpm;
  }
  $('bpmMinus').addEventListener('click', () => setBpm(bpm - 1));
  $('bpmPlus').addEventListener('click', () => setBpm(bpm + 1));
  $('bpmRange').addEventListener('input', (e) => setBpm(e.target.value));
  let taps = [];
  $('tapBtn').addEventListener('click', () => {
    const now = performance.now();
    taps = taps.filter((t) => now - t < 3000).concat(now).slice(-6);
    if (taps.length >= 2) setBpm(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)));
  });
  $('volRange').value = cfg.vol;
  $('volRange').addEventListener('input', (e) => { cfg.vol = +e.target.value; save(); });

  function seg(box, items, cur, onPick) {
    box.innerHTML = '';
    for (const [v, label] of items) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.classList.toggle('on', v === cur);
      b.addEventListener('click', () => onPick(v));
      box.appendChild(b);
    }
  }
  function renderSegs() {
    seg($('meterSeg'), [[1, '1/4'], [2, '2/4'], [3, '3/4'], [4, '4/4'], [6, '6/8']], cfg.meter, (v) => { cfg.meter = v; save(); renderSegs(); renderLights(); });
    seg($('subSeg'), [[1, '♩ Đen'], [2, '♫ Móc đơn'], [3, 'Chùm ba'], [4, 'Móc kép']], cfg.sub, (v) => { cfg.sub = v; save(); renderSegs(); });
  }

  function renderLights() {
    const { meter, sub } = steps();
    const box = $('beatLights');
    if (box.children.length !== meter) {
      box.innerHTML = '';
      for (let i = 0; i < meter; i++) {
        const s = document.createElement('span');
        if (i === 0 && meter > 1) s.className = 'acc';
        box.appendChild(s);
      }
    }
    const beat = pos < 0 ? -1 : Math.floor(pos / sub);
    [...box.children].forEach((s, i) => s.classList.toggle('on', i === beat));
    const mini = $('toolsMini').querySelector('i');
    mini.className = beat === 0 && meter > 1 ? 'b0' : beat >= 0 ? 'b1' : '';
  }

  function pump() {
    const { meter, sub } = steps();
    const per = meter * sub;
    const cells = cfg.tab === 'strum' ? pattern().cells : null;
    while (nextT < ac.currentTime + 0.1) {
      const i = n % per;
      const onBeat = i % sub === 0;
      const beat = Math.floor(i / sub);
      const level = !onBeat ? 0 : (beat === 0 && meter > 1) ? 2 : (meter === 6 && beat === 3) ? 1.5 : 1;
      if (!cells || onBeat || cells[i]) click(nextT, level === 1.5 ? 1 : level);
      if (cfg.tab === 'pick' && pk.steps.length) {
        const f = pkFrets();
        for (const str of pk.steps[n % pk.steps.length]) {
          const k = 6 - str;
          if (f[k] >= 0) pluck(hz(OPEN[k] + f[k]), nextT, 1.8, 0.38 * (cfg.vol / 100 + 0.15));
        }
      }
      const delay = Math.max(0, (nextT - ac.currentTime) * 1000);
      const k = n;
      setTimeout(() => { if (running) tick(k % per, k); }, delay);
      nextT += 60 / bpm / sub;
      n++;
    }
  }
  function tick(p, k) {
    pos = p;
    if (p === 0 && k > 0 && cfg.tab === 'ramp') {
      bar++;
      if (bar % cfg.rBars === 0 && bpm < cfg.rTo) setBpm(Math.min(cfg.rTo, bpm + cfg.rStep));
      renderRamp();
    }
    renderLights();
    if (cfg.tab === 'strum') markCell();
    if (cfg.tab === 'pick') markPick(pk.steps.length ? k % pk.steps.length : -1);
  }
  function start() {
    audio();
    running = true; n = 0; pos = -1; bar = 0;
    if (cfg.tab === 'ramp') setBpm(cfg.rFrom);
    nextT = ac.currentTime + 0.08;
    timer = setInterval(pump, 25);
    pump();
    $('runBtn').textContent = '■ Dừng'; $('runBtn').classList.add('stop');
    $('toolsMini').hidden = false;
    renderRamp();
  }
  function stop() {
    running = false; clearInterval(timer); timer = 0; pos = -1;
    $('runBtn').textContent = '▶ Bắt đầu'; $('runBtn').classList.remove('stop');
    $('toolsMini').hidden = true;
    if (cfg.tab === 'ramp') setBpm(cfg.bpm);
    renderLights(); markCell(); renderRamp(); markPick(-1);
  }
  // Tập dây: tải trước tiếng các dây cần gảy rồi mới chạy (tối đa ~1,2 giây)
  let starting = false;
  async function startRun() {
    if (running || starting) return;
    if (cfg.tab === 'pick') {
      if (!pk.steps.length || pk.bad.length) { renderPickErr(true); $('pkSeq').focus(); return; }
      audio();
      starting = true;
      try { await preload(1200, pkNotes()); } finally { starting = false; }
      if (cfg.tab !== 'pick' || running) return;
    }
    start();
  }
  $('runBtn').addEventListener('click', () => (running ? stop() : startRun()));
  $('toolsMini').addEventListener('click', () => { if (running) stop(); });
  $('toolsMini').title = 'Bấm để dừng bộ đếm';
  // Phím cách: chạy/dừng (khi bảng công cụ đang mở, không gõ trong ô nhập)
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || panel.hidden) return;
    // đang tập chuyển hợp âm: phím cách luôn là "đếm 1 lần", kể cả khi vừa bấm nút Bắt đầu
    if (cfg.tab === 'practice' && cfg.drill === 'change' && ccRunning && (e.target === $('ccRun') || e.target === $('ccHit'))) { e.preventDefault(); if (!e.repeat) ccHit(); return; }
    if (e.target.closest && e.target.closest('input, textarea, select, button, [contenteditable]')) return;
    if (isMetroTab(cfg.tab)) { e.preventDefault(); if (!e.repeat) (running ? stop() : startRun()); }
    else if (cfg.tab === 'practice' && cfg.drill === 'change') { e.preventDefault(); if (!e.repeat) (ccRunning ? ccHit() : ccStart()); }
  });

  // ---------- điệu đánh dây ----------
  const patSel = $('patSel');
  for (const k in PATTERNS) {
    const o = document.createElement('option');
    o.value = k; o.textContent = PATTERNS[k].label;
    patSel.appendChild(o);
  }
  patSel.value = PATTERNS[cfg.pat] ? cfg.pat : 'slow';
  patSel.addEventListener('change', () => {
    cfg.pat = patSel.value; save();
    if (running) { stop(); }
    renderCells(); renderLights();
  });
  $('patReset').addEventListener('click', () => { delete cfg.custom[cfg.pat]; save(); renderCells(); });
  function renderCells() {
    const p = pattern();
    const box = $('patCells');
    box.innerHTML = '';
    box.style.gridTemplateColumns = `repeat(${Math.min(8, p.cells.length)}, minmax(0, 1fr))`;
    p.cells.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = c; b.dataset.i = i;
      b.title = 'Bấm để đổi: xuống / lên / chặn / bass / nghỉ';
      const s = document.createElement('b'); s.textContent = SYM[c];
      const t = document.createElement('small'); t.textContent = i % 2 === 0 ? String(i / 2 + 1) : 'và';
      b.append(s, t);
      b.addEventListener('click', () => {
        const cells = pattern().cells.slice();
        cells[i] = CYCLE[(CYCLE.indexOf(cells[i]) + 1) % CYCLE.length];
        cfg.custom[cfg.pat] = cells; save();
        renderCells();
      });
      box.appendChild(b);
    });
    markCell();
  }
  function markCell() {
    for (const b of $('patCells').children) {
      const on = running && cfg.tab === 'strum' && +b.dataset.i === pos;
      b.classList.toggle('on', on);
      b.classList.toggle('hit', on && !!pattern().cells[pos]);
    }
  }

  // ---------- tập dây (gảy từng dây theo nhịp) ----------
  const PK_PRESETS = [
    ['Lên xuống 6 dây', '6 5 4 3 2 1 1 2 3 4 5 6', ''],
    ['Rải 4/4', '5 3 2 3 1 3 2 3', 'Am'],
    ['Rải 3/4', '5 3 2 1 2 3', 'Am'],
    ['Bass xen kẽ', '5 3 2 3 4 3 2 3', 'C'],
    ['Gảy chùm', '5 321 - 321', 'C'],
  ];
  function parsePick(seq) {
    const toks = String(seq || '').trim().split(/[\s,]+/).filter(Boolean).slice(0, 64);
    const bad = toks.filter((t) => !/^(-|\.|[1-6]+)$/.test(t));
    return { toks, bad, steps: bad.length ? [] : toks.map((t) => (/^[-.]$/.test(t) ? [] : [...new Set(t.split('').map(Number))])) };
  }
  let pk = parsePick(cfg.pkSeq);
  const pkFrets = () => (CHORDS[cfg.pkChord] ? CHORDS[cfg.pkChord].f : [0, 0, 0, 0, 0, 0]);
  function pkNotes() {
    const f = pkFrets(), used = new Set(pk.steps.flat());
    return [...used].map((str) => (f[6 - str] >= 0 ? OPEN[6 - str] + f[6 - str] : -1)).filter((m) => m > 0);
  }
  const pkSel = $('pkChord');
  [['', 'Không bấm (dây buông)'], ...Object.keys(CHORDS).map((k) => [k, k])].forEach(([v, label]) => {
    const o = document.createElement('option'); o.value = v; o.textContent = label; pkSel.appendChild(o);
  });
  pkSel.addEventListener('change', () => { cfg.pkChord = pkSel.value; save(); renderPick(); });
  const pkInput = $('pkSeq');
  pkInput.addEventListener('input', () => {
    cfg.pkSeq = pkInput.value; save();
    pk = parsePick(cfg.pkSeq);
    renderPickErr(false); renderPickSteps(); renderPresets();
    if (running && cfg.tab === 'pick' && !pk.steps.length) stop();
  });
  function renderPickErr(force) {
    const bad = pk.bad.length > 0, empty = !pk.toks.length;
    pkInput.classList.toggle('bad', bad || (force && empty));
    $('pkErr').textContent = bad ? `Chưa hiểu "${pk.bad.slice(0, 5).join(' ')}". Chỉ gõ số 1 đến 6, dấu - để nghỉ, cách nhau bằng dấu cách.`
      : force && empty ? 'Gõ thứ tự dây trước, ví dụ: 6 5 4 3 2 1' : '';
  }
  function renderPresets() {
    seg($('pkPresets'), PK_PRESETS.map(([label, seq], i) => [i, label]), PK_PRESETS.findIndex(([, seq]) => seq === pk.toks.join(' ')), (i) => {
      const [, seq, chord] = PK_PRESETS[i];
      cfg.pkSeq = seq; cfg.pkChord = chord; save();
      pkInput.value = seq; pk = parsePick(seq);
      if (running) { stop(); }
      renderPick();
    });
  }
  function renderPickSteps() {
    const box = $('pkSteps');
    box.innerHTML = '';
    if (pk.bad.length) return;
    pk.toks.forEach((t, i) => {
      const e = document.createElement('span');
      const rest = /^[-.]$/.test(t);
      e.textContent = rest ? '–' : t;
      if (rest) e.classList.add('rest');
      if (i > 0 && i % (cfg.pkLen * 4) === 0) e.classList.add('bar');   // cách ra mỗi 4 phách
      box.appendChild(e);
    });
  }
  function renderStringsPick() {
    const box = $('pkStrings');
    box.innerHTML = '';
    const f = pkFrets();
    for (let num = 1; num <= 6; num++) {
      const k = 6 - num, muted = f[k] < 0;
      const row = document.createElement('div');
      row.className = 'pk-row' + (muted ? ' mute' : cfg.pkChord ? ' tag' : '');
      row.dataset.s = num;
      const b = document.createElement('b'); b.textContent = `${num} ${k === 5 ? 'e' : STR[k]}`;
      const wrap = document.createElement('div');
      const line = document.createElement('i'); line.style.setProperty('--t', (1 + (6 - k) * 0.5) + 'px');
      const tag = document.createElement('span');
      tag.textContent = muted ? '✕ không đánh' : NOTE[(OPEN[k] + f[k]) % 12] + (f[k] > 0 ? ` · ngăn ${f[k]}` : '');
      wrap.append(line, tag);
      row.append(b, wrap);
      box.appendChild(row);
    }
  }
  function markPick(i) {
    const lit = i >= 0 && pk.steps[i] ? pk.steps[i] : [];
    [...$('pkSteps').children].forEach((e, j) => e.classList.toggle('on', j === i));
    for (const row of $('pkStrings').children) row.classList.toggle('on', lit.includes(+row.dataset.s) && !row.classList.contains('mute'));
  }
  function renderPick() {
    if (document.activeElement !== pkInput) pkInput.value = cfg.pkSeq;
    pkSel.value = CHORDS[cfg.pkChord] ? cfg.pkChord : '';
    seg($('pkLen'), [[1, '1 phách'], [2, 'Nửa phách'], [3, 'Chùm ba']], cfg.pkLen, (v) => {
      cfg.pkLen = v; save(); if (running) stop(); renderPick();
    });
    renderPickErr(false); renderPresets(); renderPickSteps(); renderStringsPick();
    markPick(-1);
    if (ac) pkNotes().forEach(loadSample);
  }

  // ---------- tăng tốc dần ----------
  for (const k of ['rFrom', 'rTo', 'rStep', 'rBars']) {
    const inp = $(k);
    inp.value = cfg[k];
    inp.addEventListener('change', () => {
      const lim = k === 'rStep' ? [1, 50] : k === 'rBars' ? [1, 64] : [30, 240];
      cfg[k] = Math.max(lim[0], Math.min(lim[1], Math.round(+inp.value || lim[0])));
      inp.value = cfg[k]; save(); renderRamp();
    });
  }
  function renderRamp() {
    const total = Math.max(1, Math.ceil(Math.max(0, cfg.rTo - cfg.rFrom) / cfg.rStep) * cfg.rBars);
    const on = running && cfg.tab === 'ramp';
    $('rampBar').style.width = on ? Math.min(100, Math.round((bar / total) * 100)) + '%' : '0%';
    $('rampText').textContent = on
      ? (bpm >= cfg.rTo ? `Đã lên ${cfg.rTo} BPM, giữ tốc độ này.` : `Ô nhịp ${bar + 1} · đang ${bpm} BPM, còn ${cfg.rBars - (bar % cfg.rBars)} ô nhịp nữa lên ${Math.min(cfg.rTo, bpm + cfg.rStep)}.`)
      : `Bắt đầu ${cfg.rFrom} BPM, cứ ${cfg.rBars} ô nhịp tăng ${cfg.rStep}, đến ${cfg.rTo} BPM thì giữ nguyên. Nhịp lấy theo thẻ Đếm nhịp.`;
  }

  // ---------- chỉnh dây ----------
  let tStr = -1;              // -1 = tự nhận dây
  let micStream = null, analyser = null, micTimer = 0, buf = null, recent = [], lastHeard = 0;
  function renderStrings() {
    const box = $('strBtns');
    box.innerHTML = '';
    OPEN.forEach((m, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.title = `Dây ${6 - i} (${STR[i]}) – ${hz(m).toFixed(1)} Hz. Bấm lần nữa để app tự nhận dây.`;
      b.classList.toggle('on', tStr === i);
      const s = document.createElement('b'); s.textContent = STR[i];
      const t = document.createElement('small'); t.textContent = 'dây ' + (6 - i);
      b.append(s, t);
      b.addEventListener('click', () => {
        tStr = tStr === i ? -1 : i;
        renderStrings();
        if (!micStream) showTarget();
      });
      box.appendChild(b);
    });
  }
  function showTarget() {
    const i = tStr < 0 ? 0 : tStr;
    $('tnNote').textContent = tStr < 0 ? '–' : STR[i];
    $('tnNote').className = '';
    $('tnHz').textContent = tStr < 0 ? 'Tự nhận dây khi bật micro' : `Dây ${6 - i} · chuẩn ${hz(OPEN[i]).toFixed(1)} Hz`;
  }
  $('refBtn').addEventListener('click', async () => {
    audio();
    const i = tStr < 0 ? lastStr : tStr;
    await preload(1500, [OPEN[i]]);
    pluck(hz(OPEN[i]), ac.currentTime + 0.02, 3.2, 0.6 * (cfg.vol / 100 + 0.15));
  });
  let lastStr = 0;

  function setNeedle(cents) {
    const c = Math.max(-50, Math.min(50, cents));
    $('tnNeedle').style.left = (50 + c) + '%';
    const arc = $('tnArc');                     // kim tròn, chỉ có ở app điện thoại
    if (arc) arc.style.transform = `rotate(${c * 1.2}deg)`;
  }
  function setColor(cls) {
    for (const id of ['tnNote', 'tnNeedle', 'tnArc', 'tnAdvice']) {
      const e = $(id);
      if (!e) continue;
      e.classList.remove('ok-c', 'mid-c', 'bad-c');
      if (cls) e.classList.add(cls);
    }
  }
  function autoCorrelate(b, sr) {
    let size = b.length, rms = 0;
    for (let i = 0; i < size; i++) rms += b[i] * b[i];
    if (Math.sqrt(rms / size) < 0.01) return -1;
    let r1 = 0, r2 = size - 1;
    for (let i = 0; i < size / 2; i++) if (Math.abs(b[i]) < 0.2) { r1 = i; break; }
    for (let i = 1; i < size / 2; i++) if (Math.abs(b[size - i]) < 0.2) { r2 = size - i; break; }
    b = b.slice(r1, r2); size = b.length;
    const c = new Float32Array(size);
    for (let i = 0; i < size; i++) { let s = 0; for (let j = 0; j < size - i; j++) s += b[j] * b[j + i]; c[i] = s; }
    let d = 0; while (d < size - 1 && c[d] > c[d + 1]) d++;
    let maxv = -1, maxp = -1;
    for (let i = d; i < size; i++) if (c[i] > maxv) { maxv = c[i]; maxp = i; }
    if (maxp <= 0 || maxp >= size - 1) return -1;
    const x1 = c[maxp - 1], x2 = c[maxp], x3 = c[maxp + 1];
    const a = (x1 + x3 - 2 * x2) / 2, bb = (x3 - x1) / 2;
    const t0 = a ? maxp - bb / (2 * a) : maxp;
    return sr / t0;
  }
  function listen() {
    analyser.getFloatTimeDomainData(buf);
    const f = autoCorrelate(buf, ac.sampleRate);
    const now = performance.now();
    if (f > 60 && f < 1000) {
      recent.push(f); if (recent.length > 5) recent.shift();
      lastHeard = now;
      const med = recent.slice().sort((a, b) => a - b)[recent.length >> 1];
      const midi = 69 + 12 * Math.log2(med / 440);
      let i = tStr;
      if (i < 0) { i = 0; OPEN.forEach((m, k) => { if (Math.abs(midi - m) < Math.abs(midi - OPEN[i])) i = k; }); }
      lastStr = i;
      const cents = (midi - OPEN[i]) * 100;
      const near = Math.round(midi);
      const ok = Math.abs(cents) < 5;
      const cls = ok ? 'ok-c' : Math.abs(cents) < 20 ? 'mid-c' : 'bad-c';
      $('tnNote').textContent = STR[i];
      $('tnHz').textContent = `Dây ${6 - i} · nghe được ${med.toFixed(1)} Hz (${NOTE[((near % 12) + 12) % 12]}) · lệch ${cents > 0 ? '+' : ''}${Math.round(cents)}`;
      setNeedle(cents);
      $('tnAdvice').textContent = ok ? '✓ Chuẩn rồi'
        : Math.abs(cents) > 150 ? (cents < 0 ? 'Thấp quá nhiều: vặn chặt dây lên' : 'Cao quá nhiều: nới dây ra (cẩn thận đứt dây)')
          : cents < 0 ? 'Hơi thấp: vặn chặt dây lên một chút' : 'Hơi cao: nới dây ra một chút';
      setColor(cls);
    } else if (now - lastHeard > 1200) {
      recent = [];
      $('tnAdvice').textContent = 'Đang nghe… gảy một dây';
      setNeedle(0);
      setColor('');
    }
  }
  async function startMic() {
    $('tnHint').textContent = 'Chọn dây để nghe nốt chuẩn. Bật micro để app tự nhận dây đang gảy.';
    try {
      audio();
      micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch (e) {
      micStream = null;
      $('tnHint').textContent = NO_MIC
        ? 'Trang web Google Apps Script không cho dùng micro. Hãy chỉnh bằng tai với nút "Nghe nốt chuẩn", hoặc chỉnh dây trong bản chạy bằng start.bat trên máy tính.'
        : (location.protocol === 'file:'
          ? 'Mở trực tiếp file thì trình duyệt không cho dùng micro. Hãy chạy start.bat, hoặc chỉnh bằng tai với nút "Nghe nốt chuẩn".'
          : 'Không bật được micro (chưa cho phép, hoặc máy không có micro). Bấm biểu tượng ổ khóa cạnh địa chỉ trang để cho phép micro.');
      return;
    }
    const src = ac.createMediaStreamSource(micStream);
    analyser = ac.createAnalyser();
    analyser.fftSize = 2048;
    buf = new Float32Array(analyser.fftSize);
    src.connect(analyser);
    recent = []; lastHeard = 0;
    micTimer = setInterval(listen, 80);
    $('micBtn').textContent = '■ Tắt micro'; $('micBtn').classList.add('stop');
  }
  function stopMic() {
    clearInterval(micTimer); micTimer = 0;
    if (micStream) micStream.getTracks().forEach((t) => t.stop());
    micStream = null; analyser = null;
    $('micBtn').textContent = NO_MIC && tunerUrl ? 'Chỉnh bằng micro ↗' : 'Bật micro'; $('micBtn').classList.remove('stop');
    setNeedle(0);
    $('tnAdvice').textContent = '';
    setColor('');
    showTarget();
  }
  // Bản web (Apps Script): Google chặn micro -> mở trang chỉnh dây riêng (GitHub Pages)
  let tunerUrl = '';
  async function loadTunerUrl() {
    if (!NO_MIC || !window.__gasApi) return;
    try { tunerUrl = (await window.__gasApi('getTunerUrl')) || ''; } catch { tunerUrl = ''; }
    renderTunerLink();
  }
  function renderTunerLink() {
    if (!NO_MIC) return;
    $('tnWeb').hidden = false;
    $('tnLink').value = tunerUrl;
    $('micBtn').textContent = tunerUrl ? 'Chỉnh bằng micro ↗' : 'Bật micro';
    $('tnLinkMsg').textContent = tunerUrl ? 'Đã lưu link. Đổi link thì dán link mới rồi bấm Lưu.' : 'Chưa có link: làm theo phần "Chỉnh dây bằng micro" trong HUONG-DAN.md để tạo trang, rồi dán link vào đây.';
    $('tnHint').hidden = true;
  }
  $('tnLinkSave').addEventListener('click', async () => {
    const v = $('tnLink').value.trim();
    if (v && !/^https:\/\/\S+$/.test(v)) { $('tnLinkMsg').textContent = 'Link phải bắt đầu bằng https://'; return; }
    $('tnLinkMsg').textContent = 'Đang lưu…';
    try { tunerUrl = await window.__gasApi('setTunerUrl', v); renderTunerLink(); }
    catch (e) { $('tnLinkMsg').textContent = 'Không lưu được: ' + (e && e.message ? e.message : e); }
  });
  $('micBtn').addEventListener('click', () => {
    if (NO_MIC) {
      if (tunerUrl) window.open(tunerUrl, '_blank', 'noopener');
      else { $('tnLinkMsg').textContent = 'Chưa có link trang chỉnh dây. Dán link vào ô phía trên rồi bấm Lưu.'; $('tnLink').focus(); }
      return;
    }
    micStream ? stopMic() : startMic();
  });

  // ---------- tra hợp âm ----------
  const search = $('chordSearch');
  search.value = cfg.chord;
  search.addEventListener('input', () => { cfg.chord = search.value; save(); renderChord(); });
  function findChord(q) {
    q = q.trim().replace(/\s+/g, '');
    if (!q) return null;
    const norm = q[0].toUpperCase() + q.slice(1);
    return Object.keys(CHORDS).find((k) => k === norm) || Object.keys(CHORDS).find((k) => k.toLowerCase() === q.toLowerCase()) || null;
  }
  const chordNotes = (c) => c.f.map((f, i) => (f >= 0 ? OPEN[i] + f : -1)).filter((m) => m > 0);
  function renderChord() {
    const key = findChord(cfg.chord);
    const chips = $('chordChips');
    chips.innerHTML = '';
    for (const k of Object.keys(CHORDS)) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = k;
      b.classList.toggle('on', k === key);
      b.addEventListener('click', () => { cfg.chord = k; search.value = k; save(); renderChord(); });
      chips.appendChild(b);
    }
    const view = $('chordView');
    view.innerHTML = '';
    if (!key) {
      if (cfg.chord.trim()) {
        const p = document.createElement('div');
        p.className = 'tl-muted';
        p.textContent = `Chưa có hợp âm "${cfg.chord.trim()}". Chọn một hợp âm trong danh sách phía trên.`;
        view.appendChild(p);
      }
      return;
    }
    const c = CHORDS[key];
    const played = c.f.filter((x) => x > 0);
    const base = played.length && Math.max(...played) > 5 ? Math.min(...played) : 1;
    const W = 150, H = 190, L = 24, T = 30, cw = W / 5, rh = H / 5;
    let s = `<svg width="${W + L + 20}" height="${H + T + 10}" viewBox="0 0 ${W + L + 20} ${H + T + 10}" role="img" aria-label="Hình bấm hợp âm ${key}">`;
    for (let j = 0; j <= 5; j++) s += `<line x1="${L}" x2="${L + W}" y1="${T + j * rh}" y2="${T + j * rh}" stroke="#6b6f78" stroke-width="1"/>`;
    if (base === 1) s += `<rect x="${L - 3}" y="${T - 5}" width="${W + 6}" height="6" rx="2" fill="#e3e5e8"/>`;
    else s += `<text x="${L - 6}" y="${T + rh / 2 + 4}" text-anchor="end" font-size="12" fill="#9a9ca3">${base}fr</text>`;
    for (let i = 0; i < 6; i++) {
      const x = L + i * cw, f = c.f[i];
      s += `<line x1="${x}" x2="${x}" y1="${T}" y2="${T + H}" stroke="#a3a6ad" stroke-width="${1.6 - i * 0.15}"/>`;
      if (f < 0) s += `<text x="${x}" y="${T - 12}" text-anchor="middle" font-size="14" fill="#f07a7a">✕</text>`;
      else if (f === 0) s += `<circle cx="${x}" cy="${T - 17}" r="6" fill="none" stroke="#a3a6ad" stroke-width="1.5"/>`;
      else {
        const y = T + (f - base + 0.5) * rh;
        s += `<circle cx="${x}" cy="${y}" r="12" fill="#f0a63a"/>`;
        if (c.n[i]) s += `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e1f22">${c.n[i]}</text>`;
      }
    }
    s += '</svg>';
    view.insertAdjacentHTML('beforeend', s);
    const info = document.createElement('div');
    info.className = 'info';
    const nm = document.createElement('div'); nm.className = 'name'; nm.textContent = key;
    const d = document.createElement('div'); d.className = 'tl-muted'; d.textContent = c.d;
    const h = document.createElement('div'); h.className = 'tl-muted';
    h.textContent = 'Số trong chấm = ngón tay (1 trỏ, 2 giữa, 3 áp út, 4 út). ○ = dây buông, ✕ = không đánh dây đó.';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tl-big'; b.textContent = 'Nghe thử';
    b.addEventListener('click', async () => {
      audio();
      await preload(1500, chordNotes(c));
      const t0 = ac.currentTime + 0.03;
      c.f.forEach((f, i) => { if (f >= 0) pluck(hz(OPEN[i] + f), t0 + i * 0.03, 3.2, (0.24 + Math.random() * 0.05) * (cfg.vol / 100 + 0.15)); });
    });
    if (ac) chordNotes(c).forEach(loadSample);
    info.append(nm, d, h, b);
    view.appendChild(info);
  }


  // =====================================================================
  // ---------- dữ liệu luyện tập: nhật ký, kỷ lục, link hay ----------
  // Bản web: lưu trên Drive (tien do/luyen-tap.json), chỉ giữ trong bộ nhớ khi đang đăng nhập.
  // Bản chạy máy (start.bat): lưu trên trình duyệt (localStorage).
  // =====================================================================
  const PKEY = 'practiceData';
  const blankP = () => ({ v: 1, log: {}, cc: {}, ccHist: [], fq: { ok: 0, total: 0, best: 0 }, links: null });
  const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  function normP(d) {
    const b = blankP();
    if (!obj(d)) return b;
    if (obj(d.log)) for (const k in d.log) {
      const e = d.log[k];
      if (/^\d{4}-\d\d-\d\d$/.test(k) && obj(e)) b.log[k] = { s: Math.max(0, +e.s || 0), note: String(e.note || '').slice(0, 300) };
    }
    if (obj(d.cc)) for (const k in d.cc) if (+d.cc[k] > 0) b.cc[k] = Math.round(+d.cc[k]);
    if (Array.isArray(d.ccHist)) b.ccHist = d.ccHist.filter(obj).slice(0, 8).map((h) => ({ p: String(h.p || ''), n: +h.n || 0, d: String(h.d || '') }));
    if (obj(d.fq)) b.fq = { ok: +d.fq.ok || 0, total: +d.fq.total || 0, best: +d.fq.best || 0 };
    if (Array.isArray(d.links)) b.links = d.links.filter((l) => obj(l) && /^https?:\/\//i.test(l.u)).slice(0, 60)
      .map((l) => ({ n: String(l.n || '').slice(0, 80), u: String(l.u).slice(0, 500), t: l.t ? 1 : 0 }));
    return b;
  }
  let P = blankP(), pLoaded = false, pAuthed = !IS_GAS, pDirty = false, pTimer = 0;
  const pReady = () => pLoaded && pAuthed;
  function loadLocalP() {
    try { P = normP(JSON.parse(localStorage.getItem(PKEY) || 'null')); } catch { P = blankP(); }
    pLoaded = true;
  }
  async function loadGasP() {
    pLoaded = false;
    try {
      const raw = await window.__gasApi('getPractice');
      if (!pAuthed) return;
      P = normP(raw ? JSON.parse(raw) : null);
      pLoaded = true;
    } catch { pLoaded = false; }
    rerender();
  }
  function savePSoon(ms) {
    pDirty = true;
    clearTimeout(pTimer);
    pTimer = setTimeout(flushP, ms == null ? 3000 : ms);
  }
  function flushP() {
    clearTimeout(pTimer);
    if (!pDirty || !pReady()) return;
    pDirty = false;
    // chỉ giữ 400 ngày gần nhất
    const old = dayKey(new Date(Date.now() - 400 * 864e5));
    for (const k in P.log) if (k < old) delete P.log[k];
    const json = JSON.stringify(P);
    if (IS_GAS) window.__gasApi('savePractice', json).catch(() => { pDirty = true; });
    else try { localStorage.setItem(PKEY, json); } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushP(); });
  window.addEventListener('pagehide', flushP);
  window.addEventListener('gas-auth', (e) => {
    const on = !!(e.detail && e.detail.on);
    if (on && !pAuthed) { pAuthed = true; loadGasP(); }
    else if (!on) {
      // đăng xuất: bỏ dữ liệu khỏi bộ nhớ (không ghi gì ra máy)
      pAuthed = false; pLoaded = false; pDirty = false; clearTimeout(pTimer);
      P = blankP(); ccStop(false); $('lgNote').value = ''; $('lkMsg').textContent = ''; rerender();
    }
  });
  function rerender() {
    if (panel.hidden) return;
    if (cfg.tab === 'log') renderLog();
    if (cfg.tab === 'links') renderLinks();
    if (cfg.tab === 'practice') renderPractice();
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const today = () => { const k = dayKey(); return P.log[k] || (P.log[k] = { s: 0, note: '' }); };

  // ---------- video: tốc độ + lặp đoạn A–B (điều khiển trình phát YouTube qua postMessage) ----------
  const frame = $('playerFrame'), lb = $('loopBar');
  const yt = { t: 0, at: 0, rate: 1, state: -1, ok: false };
  let loopA = null, loopB = null, loopOn = false, lsnTimer = 0;
  const isYt = () => !!frame && !frame.hidden && /^https:\/\/www\.youtube(-nocookie)?\.com\/embed\//.test(frame.getAttribute('src') || '');
  const ytPlaying = () => isYt() && yt.ok && yt.state === 1;
  const ytNow = () => (yt.state === 1 ? yt.t + ((performance.now() - yt.at) / 1000) * yt.rate : yt.t);
  const fmt = (t) => { t = Math.max(0, Math.floor(t)); return Math.floor(t / 60) + ':' + pad2(t % 60); };
  function ytPost(msg) {
    if (!isYt() || !frame.contentWindow) return;
    try { frame.contentWindow.postMessage(JSON.stringify(msg), new URL(frame.src).origin); } catch {}
  }
  const ytCmd = (func, args) => ytPost({ event: 'command', func, args: args || [], id: 1, channel: 'widget' });
  function ytSeek(t) { ytCmd('seekTo', [t, true]); yt.t = t; yt.at = performance.now(); }
  function resetVideo() {
    Object.assign(yt, { t: 0, at: 0, rate: 1, state: -1, ok: false });
    loopA = loopB = null; loopOn = false;
    if (lb) lb.hidden = !isYt();
    renderLoop();
  }
  function renderSpeeds() {
    seg($('lbSpeeds'), [0.5, 0.75, 1, 1.25].map((v) => [v, v + 'x']), cfg.speed, (v) => {
      cfg.speed = v; save(); ytCmd('setPlaybackRate', [v]); renderSpeeds();
    });
  }
  function renderLoop(msg) {
    if (!lb) return;
    $('lbA').classList.toggle('on', loopA != null);
    $('lbB').classList.toggle('on', loopB != null);
    $('lbLoop').classList.toggle('on', loopOn);
    $('lbA').textContent = loopA != null ? 'A ' + fmt(loopA) : 'A';
    $('lbB').textContent = loopB != null ? 'B ' + fmt(loopB) : 'B';
    $('lbInfo').textContent = msg != null ? msg
      : loopOn && loopA != null && loopB != null ? `Đang lặp ${fmt(loopA)} → ${fmt(loopB)}. Bấm "⟲ Lặp" để thôi lặp.`
        : 'Bấm A ở chỗ bắt đầu đoạn khó, B ở chỗ kết thúc: app tự quay lại A. Chọn 0.5x / 0.75x để tập chậm.';
    renderLoopTime();
  }
  function renderLoopTime() { if (lb && !lb.hidden) $('lbTime').textContent = yt.ok ? fmt(ytNow()) : '–:––'; }
  if (frame && lb) {
    renderSpeeds();
    new MutationObserver(resetVideo).observe(frame, { attributes: true, attributeFilter: ['src', 'hidden'] });
    frame.addEventListener('load', () => {
      yt.ok = false;
      clearInterval(lsnTimer);
      if (!isYt()) return;
      let k = 0;
      const hello = () => { if (yt.ok || ++k > 40 || !isYt()) clearInterval(lsnTimer); else ytPost({ event: 'listening', id: 1, channel: 'widget' }); };
      lsnTimer = setInterval(hello, 250);
      hello();
    });
    window.addEventListener('message', (e) => {
      if (e.source !== frame.contentWindow || !/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
      let d;
      try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      if (!obj(d) || !/^(onReady|initialDelivery|infoDelivery|onStateChange)$/.test(d.event)) return;
      if (!yt.ok) {
        yt.ok = true;
        if (cfg.speed !== 1) ytCmd('setPlaybackRate', [cfg.speed]);
      }
      const i = obj(d.info) ? d.info : {};
      if (typeof i.currentTime === 'number') { yt.t = i.currentTime; yt.at = performance.now(); }
      if (typeof i.playbackRate === 'number') yt.rate = i.playbackRate;
      if (typeof i.playerState === 'number') {
        if (yt.state === 1 && i.playerState !== 1) yt.t = ytNow();
        yt.state = i.playerState; yt.at = performance.now();
      } else if (d.event === 'onStateChange' && typeof d.info === 'number') { yt.t = ytNow(); yt.state = d.info; yt.at = performance.now(); }
      renderLoopTime();
    });
    setInterval(() => {
      if (lb.hidden) return;
      renderLoopTime();
      if (loopOn && loopA != null && loopB != null && yt.state === 1 && ytNow() >= loopB) ytSeek(loopA);
    }, 100);
    $('lbA').addEventListener('click', () => {
      if (!yt.ok) return renderLoop('Chờ video chạy đã rồi bấm A.');
      loopA = Math.max(0, ytNow());
      if (loopB != null && loopB <= loopA + 0.5) { loopB = null; loopOn = false; }
      renderLoop();
    });
    $('lbB').addEventListener('click', () => {
      if (!yt.ok) return renderLoop('Chờ video chạy đã rồi bấm B.');
      const t = ytNow();
      if (loopA == null) loopA = 0;
      if (t <= loopA + 0.5) return renderLoop('B phải ở sau A. Cho video chạy tới cuối đoạn rồi bấm B.');
      loopB = t; loopOn = true;
      ytSeek(loopA);
      renderLoop();
    });
    $('lbLoop').addEventListener('click', () => {
      if (loopA == null || loopB == null) return renderLoop('Đánh dấu A và B trước, rồi bật lặp.');
      loopOn = !loopOn;
      if (loopOn) ytSeek(loopA);
      renderLoop();
    });
    resetVideo();
  }

  // ---------- luyện tập: chuyển hợp âm 1 phút ----------
  let ccRunning = false, ccTimer = 0, ccEnd = 0, ccN = 0, ccMsg = '';
  const ccKey = () => [cfg.ccA, cfg.ccB].sort().join('-');
  for (const id of ['ccA', 'ccB']) {
    const sel = $(id);
    for (const k of Object.keys(CHORDS)) { const o = document.createElement('option'); o.value = o.textContent = k; sel.appendChild(o); }
    if (!CHORDS[cfg[id]]) cfg[id] = id === 'ccA' ? 'Am' : 'C';
    sel.value = cfg[id];
    sel.addEventListener('change', () => { cfg[id] = sel.value; save(); ccMsg = ''; renderChange(); });
  }
  function ccStart() {
    if (ccRunning) return;
    if (cfg.ccA === cfg.ccB) { ccMsg = 'Chọn 2 hợp âm khác nhau.'; renderChange(); return; }
    audio();
    if (running) stop();
    ccRunning = true; ccN = 0; ccMsg = '';
    ccEnd = performance.now() + 60000;
    click(ac.currentTime + 0.02, 2);
    ccTimer = setInterval(ccTick, 200);
    renderChange();
  }
  function ccTick() {
    const left = Math.max(0, Math.ceil((ccEnd - performance.now()) / 1000));
    $('ccLeft').textContent = left;
    $('ccLeft').classList.toggle('warn', left <= 10);
    if (left <= 0) ccStop(true);
  }
  function ccHit() {
    if (!ccRunning) return;
    ccN++;
    $('ccCount').textContent = ccN;
  }
  function ccStop(done) {
    if (!ccRunning) return;
    ccRunning = false; clearInterval(ccTimer);
    if (done) {
      if (ac) { click(ac.currentTime + 0.02, 2); click(ac.currentTime + 0.22, 2); }
      const k = ccKey(), best = P.cc[k] || 0;
      ccMsg = ccN > best && best ? `Xong! ${ccN} lần, phá kỷ lục cũ (${best}).` : `Xong! ${ccN} lần chuyển trong 1 phút.`;
      if (pReady()) {
        if (ccN > best) P.cc[k] = ccN;
        P.ccHist.unshift({ p: `${cfg.ccA} ↔ ${cfg.ccB}`, n: ccN, d: dayKey() });
        P.ccHist = P.ccHist.slice(0, 8);
        savePSoon(1000);
      } else if (IS_GAS) ccMsg += ' (Chưa đăng nhập nên không lưu.)';
    }
    renderChange();
  }
  $('ccRun').addEventListener('click', () => (ccRunning ? ccStop(false) : ccStart()));
  $('ccHit').addEventListener('click', () => (ccRunning ? ccHit() : ccStart()));
  function renderChange() {
    $('ccRun').textContent = ccRunning ? '■ Dừng' : '▶ Bắt đầu 60 giây';
    $('ccRun').classList.toggle('stop', ccRunning);
    $('ccHit').classList.toggle('on', ccRunning);
    if (!ccRunning) { $('ccLeft').textContent = '60'; $('ccLeft').classList.remove('warn'); $('ccCount').textContent = ccN; }
    $('ccBest').textContent = P.cc[ccKey()] || 0;
    const box = $('ccHist');
    box.innerHTML = '';
    if (ccMsg) { const m = document.createElement('div'); m.className = 'tl-muted'; m.textContent = ccMsg; box.appendChild(m); }
    if (!P.ccHist.length) {
      const m = document.createElement('div'); m.className = 'tl-muted';
      m.textContent = 'Chưa có lần nào. Đặt tay ở hợp âm đầu, bấm Bắt đầu, mỗi lần đổi xong hợp âm thì bấm ô lớn (hoặc phím cách).';
      box.appendChild(m);
      return;
    }
    const max = Math.max(1, ...P.ccHist.map((h) => h.n));
    for (const h of P.ccHist) {
      const row = document.createElement('div');
      const a = document.createElement('span');
      const dd = h.d.split('-');
      a.textContent = `${h.p} · ${dd[2] || ''}/${dd[1] || ''}`;
      const bar = document.createElement('i'), fill = document.createElement('b');
      fill.style.width = Math.round((h.n / max) * 100) + '%';
      const best = P.cc[h.p.split(' ↔ ').sort().join('-')] || 0;
      if (h.n && h.n >= best) fill.className = 'best';
      bar.appendChild(fill);
      const n = document.createElement('span'); n.textContent = h.n;
      row.append(a, bar, n);
      box.appendChild(row);
    }
  }

  // ---------- luyện tập: tìm nốt trên cần đàn ----------
  const NAT = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  let fq = null, fqStreak = 0, fqNext = 0;
  function fqNew() {
    clearTimeout(fqNext);
    let s, note;
    do { s = Math.floor(Math.random() * 6); note = NAT[Math.floor(Math.random() * NAT.length)]; }
    while (fq && fq.s === s && fq.note === note);
    fq = { s, note, pick: -1 };
    renderFret();
  }
  function fqAnswer(f) {
    if (!fq || fq.pick >= 0) return;
    fq.pick = f;
    const m = OPEN[fq.s] + f;
    const ok = NOTE[m % 12] === fq.note;
    fq.ok = ok;
    if (ok) {
      fqStreak++;
      audio(); pluck(hz(m), ac.currentTime + 0.02, 1.6, 0.5 * (cfg.vol / 100 + 0.15));
      fqNext = setTimeout(fqNew, 1100);
    } else fqStreak = 0;
    if (pReady()) {
      P.fq.total++; if (ok) P.fq.ok++;
      P.fq.best = Math.max(P.fq.best, fqStreak);
      savePSoon();
    }
    renderFret();
  }
  function renderFret() {
    if (!fq) { fqNew(); return; }
    const q = $('fqQ');
    q.textContent = '';
    const e1 = document.createElement('em'); e1.textContent = fq.note;
    const e2 = document.createElement('em'); e2.textContent = `${6 - fq.s} (${STR[fq.s]})`;
    q.append('Tìm nốt ', e1, ' trên dây ', e2);
    $('fqScore').textContent = `Đúng ${P.fq.ok}/${P.fq.total} · chuỗi ${fqStreak} · kỷ lục ${P.fq.best}`;
    const box = $('fqBoard');
    box.innerHTML = '';
    const head = document.createElement('div'); head.className = 'h'; box.appendChild(head);
    for (let f = 0; f <= 12; f++) {
      const h = document.createElement('div'); h.className = 'h';
      h.textContent = f === 0 ? 'buông' : [3, 5, 7, 9, 12].includes(f) ? f + ' •' : f;
      box.appendChild(h);
    }
    const answered = fq.pick >= 0;
    for (let s = 5; s >= 0; s--) {
      const lab = document.createElement('div');
      lab.className = 's' + (s === fq.s ? ' q' : '');
      lab.textContent = `${6 - s} ${STR[s]}`;
      box.appendChild(lab);
      for (let f = 0; f <= 12; f++) {
        const m = OPEN[s] + f, name = NOTE[m % 12];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = f === 0 ? 'f0' : '';
        const right = s === fq.s && name === fq.note;
        if (s === fq.s && !answered) b.classList.add('q');
        if (answered && s === fq.s && f === fq.pick) b.classList.add(fq.ok ? 'ans' : 'bad');
        if (answered && !fq.ok && right) b.classList.add('ans');
        if (cfg.fqNames || (answered && s === fq.s)) b.textContent = name;
        b.title = `Dây ${6 - s}, ${f === 0 ? 'buông' : 'ngăn ' + f}`;
        if (s === fq.s && !answered) b.addEventListener('click', () => fqAnswer(f));
        else b.tabIndex = -1;
        box.appendChild(b);
      }
    }
    const fb = $('fqFb');
    if (!answered) fb.textContent = 'Bấm vào ngăn có nốt đó trên dây đang sáng.';
    else if (fq.ok) fb.textContent = `✓ Đúng! ${fq.note} ở ${fq.pick === 0 ? 'dây buông' : 'ngăn ' + fq.pick}.`;
    else {
      const frets = [];
      for (let f = 0; f <= 12; f++) if (NOTE[(OPEN[fq.s] + f) % 12] === fq.note) frets.push(f === 0 ? 'buông' : 'ngăn ' + f);
      fb.textContent = `✗ Chỗ đó là ${NOTE[(OPEN[fq.s] + fq.pick) % 12]}. Nốt ${fq.note} trên dây này ở ${frets.join(' và ')} (ô xanh). Bấm "Câu khác" để tiếp.`;
    }
    $('fqNames').textContent = cfg.fqNames ? 'Ẩn tên nốt' : 'Hiện tên nốt (để học)';
    $('fqNames').classList.toggle('on', !!cfg.fqNames);
  }
  $('fqNext').addEventListener('click', fqNew);
  $('fqNames').addEventListener('click', () => { cfg.fqNames = !cfg.fqNames; save(); renderFret(); });

  function renderPractice() {
    seg($('drillSeg'), [['change', 'Chuyển hợp âm 1 phút'], ['fret', 'Nốt trên cần đàn']], cfg.drill, (v) => {
      if (v !== 'change') ccStop(false);
      cfg.drill = v; save(); renderPractice();
    });
    $('drChange').hidden = cfg.drill !== 'change';
    $('drFret').hidden = cfg.drill !== 'fret';
    if (cfg.drill === 'change') renderChange(); else renderFret();
  }

  // ---------- nhật ký tập ----------
  // Cộng 15 giây mỗi lần nếu trang đang mở và có thao tác trong 5 phút qua (hoặc đang chạy nhịp / phát video / tập 1 phút).
  let lastAct = Date.now();
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) document.addEventListener(ev, () => { lastAct = Date.now(); }, { passive: true, capture: true });
  setInterval(() => {
    if (!pReady() || document.visibilityState !== 'visible') return;
    if (!(running || ccRunning || ytPlaying()) && Date.now() - lastAct > 5 * 60e3) return;
    today().s += 15;
    savePSoon(60000);
    if (cfg.tab === 'log' && !panel.hidden) renderLog();
  }, 15000);
  const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  function renderLog() {
    const stats = $('lgStats');
    stats.innerHTML = '';
    if (!pReady()) {
      const m = document.createElement('div'); m.className = 'tl-muted';
      m.textContent = IS_GAS && !pAuthed ? 'Đăng nhập để xem nhật ký tập.' : 'Đang tải nhật ký…';
      stats.appendChild(m);
      $('lgWeek').innerHTML = '';
      $('lgNote').value = '';
      $('lgNote').disabled = true;
      return;
    }
    $('lgNote').disabled = false;
    const mins = (d) => Math.floor(((P.log[dayKey(d)] || {}).s || 0) / 60);
    const d = new Date();
    if (mins(d) < 1) d.setDate(d.getDate() - 1);          // hôm nay chưa đủ 1 phút thì tính chuỗi từ hôm qua
    let streak = 0;
    while (streak < 400 && mins(d) >= 1) { streak++; d.setDate(d.getDate() - 1); }
    const days = [];
    for (let i = 6; i >= 0; i--) { const x = new Date(); x.setDate(x.getDate() - i); days.push(x); }
    const week = days.reduce((a, x) => a + mins(x), 0);
    for (const [v, label] of [[mins(new Date()), 'phút hôm nay'], [streak, 'ngày tập liên tiếp'], [week, 'phút trong 7 ngày']]) {
      const c = document.createElement('div');
      const b = document.createElement('b'); b.textContent = v;
      const s = document.createElement('span'); s.textContent = label;
      c.append(b, s); stats.appendChild(c);
    }
    const wk = $('lgWeek');
    wk.innerHTML = '';
    const max = Math.max(30, ...days.map(mins));
    days.forEach((x, i) => {
      const c = document.createElement('div');
      if (i === 6) c.className = 'today';
      const n = document.createElement('b'); n.textContent = mins(x) || '';
      const bar = document.createElement('i'); bar.style.height = Math.round((80 * mins(x)) / max) + 'px';
      const l = document.createElement('span'); l.textContent = i === 6 ? 'Hôm nay' : DOW[x.getDay()];
      c.append(n, bar, l); wk.appendChild(c);
    });
    const note = $('lgNote');
    if (document.activeElement !== note) note.value = (P.log[dayKey()] || {}).note || '';
  }
  $('lgNote').addEventListener('input', () => {
    if (!pReady()) return;
    today().note = $('lgNote').value.slice(0, 300);
    savePSoon(1500);
  });

  // ---------- link hay ----------
  const DEFAULT_LINKS = [
    { n: 'Trang chỉnh dây bằng micro', u: 'https://hm9988.github.io/guitar/', t: 1 },
    { n: 'Justin Guitar: khóa học từ số 0 (tiếng Anh)', u: 'https://www.justinguitar.com/' },
    { n: 'Hợp Âm Chuẩn: hợp âm bài hát Việt', u: 'https://hopamchuan.com/' },
    { n: 'Ultimate Guitar: tab và hợp âm', u: 'https://www.ultimate-guitar.com/' },
    { n: 'Songsterr: tab có phát nhạc theo', u: 'https://www.songsterr.com/' },
  ];
  const COLORS = ['#f0a63a', '#6fcf97', '#7aa7f0', '#f07a7a', '#c39af0', '#5fd3d0'];
  const linkList = () => (P.links || DEFAULT_LINKS).map((l) => (l.t && tunerUrl ? { ...l, u: tunerUrl } : l));
  function renderLinks() {
    const box = $('lkList');
    box.innerHTML = '';
    const list = linkList();
    if (!list.length) { const e = document.createElement('div'); e.className = 'lk-empty'; e.textContent = 'Chưa có link nào.'; box.appendChild(e); }
    list.forEach((l, i) => {
      if (!/^https?:\/\//i.test(l.u)) return;
      const row = document.createElement('div'); row.className = 'lk-item';
      const dot = document.createElement('span'); dot.className = 'dot';
      let h = 0; for (const ch of l.n) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      dot.style.background = COLORS[h % COLORS.length];
      dot.textContent = (l.n.trim()[0] || '?').toUpperCase();
      const txt = document.createElement('div'); txt.className = 'txt';
      const a = document.createElement('a'); a.href = l.u; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = l.n || l.u;
      const d = document.createElement('div'); d.className = 'd';
      try { d.textContent = new URL(l.u).hostname.replace(/^www\./, ''); } catch { d.textContent = l.u; }
      txt.append(a, d);
      const del = document.createElement('button'); del.type = 'button'; del.textContent = '×';
      del.title = 'Xóa link này'; del.setAttribute('aria-label', 'Xóa ' + (l.n || l.u));
      del.addEventListener('click', () => {
        if (!pReady()) { $('lkMsg').textContent = 'Đăng nhập để sửa danh sách.'; return; }
        P.links = (P.links || DEFAULT_LINKS).slice();
        P.links.splice(i, 1);
        savePSoon(500); renderLinks();
        $('lkMsg').textContent = 'Đã xóa.';
      });
      row.append(dot, txt, del);
      box.appendChild(row);
    });
  }
  $('lkForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const msg = $('lkMsg');
    if (!pReady()) { msg.textContent = IS_GAS ? 'Đăng nhập để lưu link.' : 'Đang tải, thử lại sau.'; return; }
    let u = $('lkUrl').value.trim();
    if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
    let url = null;
    try { url = new URL(u); } catch {}
    if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.') || /\s/.test(u)) { msg.textContent = 'Link chưa đúng, ví dụ: https://www.youtube.com/@kenh'; return; }
    P.links = (P.links || DEFAULT_LINKS).slice();
    if (P.links.length >= 60) { msg.textContent = 'Tối đa 60 link.'; return; }
    P.links.push({ n: ($('lkName').value.trim() || url.hostname.replace(/^www\./, '')).slice(0, 80), u: url.href.slice(0, 500), t: 0 });
    savePSoon(500);
    $('lkName').value = $('lkUrl').value = '';
    msg.textContent = 'Đã thêm.';
    renderLinks();
  });

  // ---------- khởi động ----------
  setBpm(cfg.bpm);
  renderSegs();
  renderStrings();
  showTarget();
  if (!IS_GAS) loadLocalP();
  renderSoundNote();
  showTab(panes[cfg.tab] ? cfg.tab : 'beat');
})();
