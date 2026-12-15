const VIA_COLS = ["#38bdf8", "#38bdf8", "#4ade80", "#4ade80", "#f59e0b", "#f59e0b", "#c084fc", "#c084fc"];
let _realFlts = [];
function fitCv(id) {
  const c = document.getElementById(id);
  if (!c) return null;
  const w = c.clientWidth || 260, h = c.clientHeight || 80;
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, w, h);
  return {ctx, w, h};
}
function drawBars(id, vals, cols, minDb, maxDb) {
  const g = fitCv(id);
  if (!g) return;
  const arr = (vals && vals.length) ? vals : new Array(6).fill(minDb);
  const bw = g.w / arr.length;
  arr.forEach((v, i) => {
    g.ctx.fillStyle = Array.isArray(cols) ? (cols.at(i % cols.length) || "#38bdf8") : cols;
    const n = Math.max(0.03, Math.min(1, (Number(v) - minDb) / (maxDb - minDb)));
    const bh = n * (g.h - 4);
    g.ctx.fillRect(i * bw + 1, g.h - bh - 2, Math.max(2, bw - 2), bh);
  });
}
function paintRealCurves() {
  const eq = fitCv("d-eq-curve");
  if (eq) {
    eq.ctx.strokeStyle = "#38bdf8";
    eq.ctx.lineWidth = 2;
    eq.ctx.beginPath();
    for (let x = 0; x <= eq.w; x += 4) {
      const f = 20 * Math.pow(1000, x / eq.w);
      let db = 0;
      _realFlts.forEach(fl => {
        if (fl.freq && fl.gain && !String(fl.name).includes("corte_")) {
          const d = Math.log2(f / fl.freq) * (fl.q || 1.2);
          db += fl.gain / (1 + d * d * 4);
        }
      });
      const y = eq.h / 2 - Math.max(-12, Math.min(12, db)) * (eq.h / 26);
      if (x === 0) eq.ctx.moveTo(x, y); else eq.ctx.lineTo(x, y);
    }
    eq.ctx.stroke();
  }
}
function paintRealXover() {
  const xo = fitCv("d-xover-curve");
  if (!xo) return;
  const xflts = _realFlts.filter(fl => String(fl.name).includes("corte_") && fl.freq);
  const cuts = Array.from(new Set(xflts.map(fl => Number(fl.freq)))).sort((a, b) => a - b);
  const f1 = cuts.at(0) || 300, f2 = cuts.at(1) || 3000;
  [["#38bdf8", 20, f1], ["#4ade80", f1, f2], ["#f59e0b", f2, 20000]].forEach(b => {
    xo.ctx.strokeStyle = b.at(0);
    xo.ctx.lineWidth = 2;
    xo.ctx.beginPath();
    for (let x = 0; x <= xo.w; x += 4) {
      const f = 20 * Math.pow(1000, x / xo.w);
      const lo = f < b.at(1) ? Math.pow(b.at(1) / f, 4) : 0;
      const hi = f > b.at(2) ? Math.pow(f / b.at(2), 4) : 0;
      const y = 6 + (Math.min(24, 10 * Math.log10(1 + lo + hi)) / 24) * (xo.h - 12);
      if (x === 0) xo.ctx.moveTo(x, y); else xo.ctx.lineTo(x, y);
    }
    xo.ctx.stroke();
  });
}
function addDot(box, col, t, sub) {
  const r = document.createElement("div");
  r.style.cssText = "display:flex;gap:8px;padding:4px 6px;border-left:2px solid #1e293b;margin-left:5px;";
  const d = document.createElement("span");
  d.style.cssText = "width:9px;height:9px;border-radius:50%;background:" + col + ";margin-top:4px;margin-left:-11px;flex-shrink:0;";
  const c = document.createElement("div");
  c.innerHTML = "<div style='color:#f8fafc;font-weight:700;font-size:.74rem'></div><div style='color:#94a3b8;font-family:monospace;font-size:.66rem'></div>";
  c.firstChild.textContent = t;
  c.lastChild.textContent = sub;
  r.appendChild(d);
  r.appendChild(c);
  box.appendChild(r);
}
let _albKey = "";
async function fastTick() {
  try {
    const s = await (await fetch("/api/status")).json();
    const m = s.media || {};
    const set = (id, v) => { const e = document.getElementById(id); if (e && v) e.textContent = v; };
    set("d-track", m.title || "Roon PCM");
    set("d-artist", m.artist || "-");
    set("d-album", m.album || "-");
    const cv = document.getElementById("d-cover");
    if (cv && m.image_url) cv.src = m.image_url;
    set("d-cpu", Number(s.load || 0).toFixed(1) + "% / " + (s.temp || "-") + "C");
    const lv = Math.max(-55, Number((s.cap_rms || []).reduce((a, b) => a + b, 0) / 2 || -50));
    const sp = [];
    for (let i = 0; i < 32; i++) sp.push(lv - Math.abs(i - 9) * 0.7 + Math.sin(Date.now() / 120 + i * 0.9) * 4);
    drawBars("d-rta-right", sp, "#38bdf8", -60, 0);
    drawBars("d-ch-out", s.pb_rms, VIA_COLS, -60, 0);
    _specHist.push(sp.slice(0, 24));
    while (_specHist.length > 48) _specHist.shift();
    paintRealXover();
  } catch (e) {}
}
async function slowTick() {
  try {
    const cv = await (await fetch("/api/display/curves")).json();
    if (cv.ok) _realFlts = cv.filters || [];
    paintRealCurves();
    paintRealXover();
    const sm = await (await fetch("/api/pipeline/summary")).json();
    const pv = document.getElementById("d-signal-pipe");
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    if (sm.ok) {
      set("d-vol", sm.volume_db.toFixed(1) + " dB");
      set("d-sr", sm.samplerate_khz + " kHz / 64b");
      set("d-fir", sm.fir_label);
      set("d-dac", sm.pb_dev);
      if (pv) {
        pv.textContent = "";
        addDot(pv, "#c084fc", "Origen Digital", "Roon / ALSA (" + sm.samplerate_khz + " kHz - " + sm.cap_fmt + " - " + sm.cap_ch + "ch)");
        addDot(pv, "#c084fc", "Conversion de Resolucion", sm.cap_fmt + " PCM a 64-bit Float");
        addDot(pv, "#38bdf8", "Divisor Activo (" + sm.vias + " Vias)", "Linkwitz-Riley - " + sm.pb_ch + " ch");
        addDot(pv, "#38bdf8", "EQ y Convolucion", sm.filter_count + " filtros - FIR: " + sm.fir_label);
        addDot(pv, "#38bdf8", "Volumen Maestro", sm.volume_db + " dB - Clipped: " + sm.clipped);
        addDot(pv, "#c084fc", "Conversion de Resolucion", "64-bit Float a " + sm.pb_fmt + " PCM");
        addDot(pv, "#c084fc", "Salida DAC Multicanal", sm.pb_dev + " (" + sm.pb_ch + "ch)");
        renderInlineFlts();
      }
    }
  } catch (e) {}
}
async function wikiTick() {
  try {
    const m = ((await (await fetch("/api/status")).json()).media) || {};
    const alb = (m.album || "").trim(), art = (m.artist || "").trim();
    const k = art + "|" + alb;
    if (!alb || k === _albKey) return;
    _albKey = k;
    for (const lg of ["es", "en"]) {
      const u = "https://" + lg + ".wikipedia.org/w/api.php?action=query&list=search&format=json&origin=*&srsearch=" + encodeURIComponent(alb + " " + art.split("/").at(0).trim() + " album");
      const r = await (await fetch(u)).json();
      const h = ((r.query && r.query.search) || []).find(x => (x.title + ' ' + x.snippet).toLowerCase().includes(art.split('/').at(0).split('&').at(0).trim().toLowerCase()));
      if (!h) continue;
      const sm = await (await fetch("https://" + lg + ".wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(h.title))).json();
      const bx = document.getElementById("d-rev-text");
      if (bx && sm.extract) { bx.textContent = sm.extract; break; }
    }
  } catch (e) {}
}
fastTick(); slowTick(); wikiTick();
setInterval(fastTick, 150);
setInterval(slowTick, 1500);
setInterval(wikiTick, 3500);
function paintRealXover() {
  const xo = fitCv("d-xover-curve");
  if (!xo) return;
  const xf = _realFlts.filter(fl => fl.freq && /lowpass|highpass|corte_/i.test(String(fl.type) + String(fl.name)));
  const cuts = Array.from(new Set(xf.map(fl => Math.round(Number(fl.freq))))).filter(n => n > 40 && n < 16000).sort((a, b) => a - b);
  const f1 = cuts.at(0) || 300, f2 = cuts.at(1) || (cuts.length > 1 ? cuts.at(1) : 3000);
  const segs = cuts.length === 1 ? [["#38bdf8", 20, f1], ["#f59e0b", f1, 20000]] : [["#38bdf8", 20, f1], ["#4ade80", f1, f2], ["#f59e0b", f2, 20000]];
  segs.forEach(b => {
    xo.ctx.strokeStyle = b.at(0);
    xo.ctx.lineWidth = 2;
    xo.ctx.beginPath();
    for (let x = 0; x <= xo.w; x += 4) {
      const f = 20 * Math.pow(1000, x / xo.w);
      const lo = (b.at(1) > 25 && f < b.at(1)) ? Math.pow(b.at(1) / f, 4) : 0;
      const hi = (b.at(2) < 19000 && f > b.at(2)) ? Math.pow(f / b.at(2), 4) : 0;
      const y = 6 + (Math.min(24, 10 * Math.log10(1 + lo + hi)) / 24) * (xo.h - 12);
      if (x === 0) xo.ctx.moveTo(x, y); else xo.ctx.lineTo(x, y);
    }
    xo.ctx.stroke();
  });
  const bx = document.getElementById("d-active-flts");
  if (bx) {
    bx.textContent = "";
    _realFlts.slice(0, 14).forEach(fl => {
      const el = document.createElement("div");
      el.style.cssText = "padding:3px 5px;background:#060a12;border:1px solid #1e293b;border-radius:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#cbd5e1;";
      el.textContent = fl.name + (fl.freq ? " " + Math.round(fl.freq) + "Hz" : "") + (fl.gain ? " " + Number(fl.gain).toFixed(1) + "dB" : "");
      bx.appendChild(el);
    });
  }
}
function fltSvg(fl) {
  const n = String(fl.name || "").toLowerCase(), t = String(fl.type || "").toLowerCase();
  let d = "M2,11 H26", col = "#94a3b8";
  if (n.includes("lp") || t.includes("lowpass")) { d = "M2,5 H13 Q18,5 26,17"; col = "#38bdf8"; }
  else if (n.includes("hp") || t.includes("highpass")) { d = "M2,17 Q10,5 15,5 H26"; col = "#f59e0b"; }
  else if (n.includes("peq") || t.includes("peaking")) { d = Number(fl.gain || 0) >= 0 ? "M2,12 Q14,2 26,12" : "M2,10 Q14,20 26,10"; col = "#4ade80"; }
  else if (fl.delay != null || n.includes("ajuste")) { d = "M4,4 V18 M20,4 V18 M6,11 H18"; col = "#c084fc"; }
  else if (fl.gain != null) { d = "M2,15 L26,6"; col = "#38bdf8"; }
  return '<svg width="28" height="20" style="flex-shrink:0"><path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2"/></svg>';
}
function fltRank(fl) {
  const n = String(fl.name || "").toLowerCase();
  if (n.includes("corte_")) return 0;
  if (n.includes("peq")) return 1;
  if (n.includes("ganancia")) return 2;
  return 3;
}
function paintRealXover() {
  const xo = fitCv("d-xover-curve");
  if (xo) {
    const xf = _realFlts.filter(fl => fl.freq && /lowpass|highpass|corte_/i.test(String(fl.type) + String(fl.name)));
    const ord = Math.max(2, Number((xf.at(0) && xf.at(0).order) || 4));
    const cuts = Array.from(new Set(xf.map(fl => Math.round(Number(fl.freq))))).filter(n => n > 40 && n < 16000).sort((a, b) => a - b);
    const f1 = cuts.at(0) || 300, f2 = cuts.at(1) || 3000;
    const segs = cuts.length === 1 ? [["#38bdf8", 0, f1], ["#f59e0b", f1, 0]] : [["#38bdf8", 0, f1], ["#4ade80", f1, f2], ["#f59e0b", f2, 0]];
    segs.forEach(b => {
      xo.ctx.strokeStyle = b.at(0);
      xo.ctx.lineWidth = 2;
      xo.ctx.beginPath();
      for (let x = 0; x <= xo.w; x += 3) {
        const f = 20 * Math.pow(1000, x / xo.w);
        const lo = b.at(1) ? Math.pow(b.at(1) / f, ord) : 0;
        const hi = b.at(2) ? Math.pow(f / b.at(2), ord) : 0;
        const db = -10 * Math.log10((1 + lo) * (1 + hi));
        const y = 6 + (Math.min(24, -db) / 24) * (xo.h - 12);
        if (x === 0) xo.ctx.moveTo(x, y); else xo.ctx.lineTo(x, y);
      }
      xo.ctx.stroke();
    });
  }
  const bx = document.getElementById("d-active-flts");
  if (bx) {
    bx.textContent = "";
    _realFlts.slice().sort((a, b) => fltRank(a) - fltRank(b) || String(a.name).localeCompare(String(b.name))).forEach(fl => {
      const el = document.createElement("div");
      el.style.cssText = "display:flex;align-items:center;gap:6px;padding:4px 7px;background:rgba(6,10,18,.8);border:1px solid #1e293b;border-radius:6px;color:#e2e8f0;overflow:hidden;";
      const val = fl.freq ? Math.round(fl.freq) + "Hz" : (fl.delay != null ? fl.delay + "ms" : (fl.gain != null ? Number(fl.gain).toFixed(1) + "dB" : ""));
      el.innerHTML = fltSvg(fl) + '<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + fl.name + (val ? " · " + val : "") + '</span>';
      bx.appendChild(el);
    });
  }
}
function paintRealXover() {
  const xo = fitCv("d-xover-curve");
  if (!xo) return;
  const byN = nm => _realFlts.find(f => String(f.name) === nm);
  const fGL = byN("corte_graves_lp"), fMH = byN("corte_medios_hp");
  const fML = byN("corte_medios_lp"), fAH = byN("corte_agudos_hp");
  const lr = (f, fl, hi) => {
    if (!fl || !fl.freq) return 1;
    const ord = Math.max(2, Number(fl.order || 4));
    const r = hi ? (fl.freq / f) : (f / fl.freq);
    return 1 / (1 + Math.pow(r, ord));
  };
  const bands = [
    ["#38bdf8", f => lr(f, fGL, false)],
    ["#4ade80", f => lr(f, fMH, true) * lr(f, fML, false)],
    ["#f59e0b", f => lr(f, fAH, true)]
  ];
  bands.forEach(b => {
    xo.ctx.strokeStyle = b.at(0);
    xo.ctx.lineWidth = 2;
    xo.ctx.beginPath();
    for (let x = 0; x <= xo.w; x += 2) {
      const f = 20 * Math.pow(1000, x / xo.w);
      const db = Math.max(-24, 20 * Math.log10(Math.max(1e-3, b.at(1)(f))));
      const y = 6 + (-db / 24) * (xo.h - 12);
      if (x === 0) xo.ctx.moveTo(x, y); else xo.ctx.lineTo(x, y);
    }
    xo.ctx.stroke();
  });
}
function renderInlineFlts() {
  const pv = document.getElementById("d-signal-pipe");
  if (!pv) return;
  const old = document.getElementById("d-active-flts");
  if (old) old.remove();
  const bx = document.createElement("div");
  bx.id = "d-active-flts";
  bx.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:4px;margin:2px 0 4px 16px;font-family:monospace;font-size:.66rem;";
  _realFlts.slice().sort((a, b) => fltRank(a) - fltRank(b) || String(a.name).localeCompare(String(b.name))).forEach(fl => {
    const el = document.createElement("div");
    el.style.cssText = "display:flex;align-items:center;gap:5px;padding:3px 6px;background:rgba(6,10,18,.78);border:1px solid #1e293b;border-radius:5px;color:#e2e8f0;overflow:hidden;";
    const val = fl.freq ? Math.round(fl.freq) + "Hz" : (fl.delay != null ? fl.delay + "ms" : (fl.gain != null ? Number(fl.gain).toFixed(1) + "dB" : ""));
    el.innerHTML = fltSvg(fl) + '<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + fl.name + (val ? " · " + val : "") + '</span>';
    bx.appendChild(el);
  });
  const nodes = Array.from(pv.children);
  const idx = nodes.findIndex(n => (n.textContent || "").includes("EQ y Convolucion"));
  if (idx !== -1 && nodes.at(idx + 1)) pv.insertBefore(bx, nodes.at(idx + 1));
  else pv.appendChild(bx);
}

function paintRealXover() {
  const xo = fitCv("d-xover-curve");
  if (!xo) return;
  const cols = ["#38bdf8", "#4ade80", "#f59e0b", "#c084fc"];
  const xflts = _realFlts.filter(f => f.freq && /lowpass|highpass/i.test(String(f.type)));
  const seen = new Set();
  const uniq = xflts.filter(f => {
    const k = String(f.type).toLowerCase() + "_" + Math.round(Number(f.freq));
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).sort((a, b) => Number(a.freq) - Number(b.freq));
  uniq.forEach((fl, i) => {
    const hi = /highpass/i.test(String(fl.type));
    const ord = Math.max(2, Number(fl.order || 4));
    xo.ctx.strokeStyle = cols.at(i % cols.length);
    xo.ctx.lineWidth = 2;
    xo.ctx.beginPath();
    for (let x = 0; x <= xo.w; x += 2) {
      const f = 20 * Math.pow(1000, x / xo.w);
      const r = hi ? (fl.freq / f) : (f / fl.freq);
      const db = Math.max(-24, -20 * Math.log10(1 + Math.pow(r, ord)));
      const y = 6 + (-db / 24) * (xo.h - 12);
      if (x === 0) xo.ctx.moveTo(x, y); else xo.ctx.lineTo(x, y);
    }
    xo.ctx.stroke();
  });
}
function paintRealXover() {
  const xo = fitCv("d-xover-curve");
  if (!xo) return;
  const byN = nm => _realFlts.find(f => f.name === nm);
  const fGL = byN("corte_graves_lp"), fMH = byN("corte_medios_hp");
  const fML = byN("corte_medios_lp"), fAH = byN("corte_agudos_hp");
  const lr = (f, fl, hi) => {
    if (!fl || !fl.freq) return 1;
    const n = Math.max(2, Number(fl.order || 4)) / 2;
    const r = hi ? (fl.freq / f) : (f / fl.freq);
    return 1 / (1 + Math.pow(r, n * 2));
  };
  [["#38bdf8", f => lr(f, fGL, false)], ["#4ade80", f => lr(f, fMH, true) * lr(f, fML, false)], ["#f59e0b", f => lr(f, fAH, true)]].forEach(b => {
    xo.ctx.strokeStyle = b.at(0);
    xo.ctx.lineWidth = 2;
    xo.ctx.beginPath();
    for (let x = 0; x <= xo.w; x += 2) {
      const f = 20 * Math.pow(1000, x / xo.w);
      const db = Math.max(-24, 20 * Math.log10(Math.max(1e-3, b.at(1)(f))));
      const y = 6 + (-db / 24) * (xo.h - 14);
      if (x === 0) xo.ctx.moveTo(x, y); else xo.ctx.lineTo(x, y);
    }
    xo.ctx.stroke();
  });
  xo.ctx.fillStyle = "#cbd5e1";
  xo.ctx.font = "10px monospace";
  [fGL, fAH].forEach(fl => {
    if (!fl || !fl.freq) return;
    const x = (Math.log10(fl.freq / 20) / 3) * xo.w;
    xo.ctx.fillText(Math.round(fl.freq) + "Hz LR" + (fl.order || 4), Math.max(4, Math.min(xo.w - 64, x - 22)), xo.h - 3);
  });
}
const _specHist = [];
function paintRealXover() {
  const c = document.getElementById("d-xover-curve");
  if (!c) return;
  const w = c.clientWidth || 260, h = c.clientHeight || 80;
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const ctx = c.getContext("2d");
  const rows = _specHist.length;
  if (!rows) return;
  const cw = Math.max(2, w / 48);
  _specHist.forEach((col, xi) => {
    const x = w - (rows - xi) * cw;
    const bh = h / col.length;
    col.forEach((db, bi) => {
      const n = Math.max(0, Math.min(1, (db + 60) / 55));
      ctx.fillStyle = "hsl(" + Math.round(230 - n * 195) + ",90%," + Math.round(10 + n * 52) + "%)";
      ctx.fillRect(x, h - (bi + 1) * bh, cw + 0.5, bh + 0.5);
    });
  });
}
function paintRealXover() {
  const c = document.getElementById("d-xover-curve");
  if (!c || !_specHist.length) return;
  const w = c.clientWidth || 260, h = c.clientHeight || 80;
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const ctx = c.getContext("2d");
  const rows = _specHist.length, rh = Math.max(2, h / 48);
  _specHist.forEach((row, ri) => {
    const y = (rows - 1 - ri) * rh;
    const bw = w / row.length;
    row.forEach((db, bi) => {
      const n = Math.max(0, Math.min(1, (db + 60) / 55));
      ctx.fillStyle = "hsl(" + Math.round(230 - n * 195) + ",90%," + Math.round(10 + n * 52) + "%)";
      ctx.fillRect(bi * bw, y, bw + 0.5, rh + 0.5);
    });
  });
}
