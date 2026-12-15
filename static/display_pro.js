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
function drawBars(id, vals, col, minDb, maxDb) {
  const g = fitCv(id);
  if (!g) return;
  const arr = (vals && vals.length) ? vals : new Array(24).fill(minDb);
  const bw = g.w / arr.length;
  g.ctx.fillStyle = col;
  arr.forEach((v, i) => {
    const n = Math.max(0.03, Math.min(1, (Number(v) - minDb) / (maxDb - minDb)));
    const bh = n * (g.h - 4);
    g.ctx.fillRect(i * bw + 1, g.h - bh - 2, Math.max(2, bw - 2), bh);
  });
}
function drawEqCurve(id, flts) {
  const g = fitCv(id);
  if (!g) return;
  g.ctx.strokeStyle = "#1e293b";
  g.ctx.beginPath();
  g.ctx.moveTo(0, g.h / 2);
  g.ctx.lineTo(g.w, g.h / 2);
  g.ctx.stroke();
  g.ctx.strokeStyle = "#38bdf8";
  g.ctx.lineWidth = 2;
  g.ctx.beginPath();
  for (let x = 0; x <= g.w; x += 4) {
    const f = 20 * Math.pow(1000, x / g.w);
    let db = 0;
    (flts || []).forEach(fl => {
      const p = fl.parameters || {};
      if (p.freq && p.gain) {
        const d = Math.log2(f / p.freq) * (p.q || 1.2);
        db += p.gain / (1 + d * d * 4);
      }
    });
    const y = g.h / 2 - Math.max(-12, Math.min(12, db)) * (g.h / 28);
    if (x === 0) g.ctx.moveTo(x, y); else g.ctx.lineTo(x, y);
  }
  g.ctx.stroke();
}
function drawXover(id) {
  const g = fitCv(id);
  if (!g) return;
  const bands = [["#38bdf8", 20, 300], ["#4ade80", 300, 3000], ["#f59e0b", 3000, 20000]];
  bands.forEach(b => {
    g.ctx.strokeStyle = b[0];
    g.ctx.lineWidth = 2;
    g.ctx.beginPath();
    for (let x = 0; x <= g.w; x += 4) {
      const f = 20 * Math.pow(1000, x / g.w);
      const lo = f < b[1] ? Math.pow(b[1] / f, 2) : 0;
      const hi = f > b[2] ? Math.pow(f / b[2], 2) : 0;
      const att = Math.min(24, 10 * Math.log10(1 + lo + hi));
      const y = 6 + (att / 24) * (g.h - 12);
      if (x === 0) g.ctx.moveTo(x, y); else g.ctx.lineTo(x, y);
    }
    g.ctx.stroke();
  });
}
function addPipeV(box, cls, txt) {
  const d = document.createElement("div");
  d.className = "p-node" + (cls ? " " + cls : "");
  d.textContent = txt;
  box.appendChild(d);
}
async function tickDisplay() {
  try {
    const s = await (await fetch("/api/status")).json();
    const m = s.now_playing || s.meta || s;
    const set = (id, v) => { const e = document.getElementById(id); if (e && v) e.textContent = v; };
    set("d-track", m.track || m.title);
    set("d-artist", m.artist);
    set("d-album", m.album);
    set("d-year", m.year ? String(m.year) : "");
    set("d-rev-text", m.review || m.summary || m.bio);
    const cv = document.getElementById("d-cover");
    if (cv && (m.cover || m.art_url)) cv.src = m.cover || m.art_url;
  } catch (e) {}
}
async function tickPipe() {
  try {
    const sm = await (await fetch("/api/pipeline/summary")).json();
    const ins = await (await fetch("/api/camilla/pipeline_inspector")).json();
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    if (sm.ok) {
      set("d-vol", sm.volume_db.toFixed(1) + " dB");
      set("d-sr", sm.samplerate_khz + " kHz / 64b");
      set("d-fir", sm.fir_label);
      set("d-dac", sm.pb_dev);
    }
    const pv = document.getElementById("d-signal-pipe");
    if (pv && sm.ok) {
      pv.textContent = "";
      addPipeV(pv, "lossless", "Origen Digital: Roon / ALSA (" + sm.samplerate_khz + " kHz / " + sm.cap_fmt + " / " + sm.cap_ch + "ch)");
      addPipeV(pv, "lossless", "Conversion: " + sm.cap_fmt + " PCM a 64-bit Float");
      addPipeV(pv, "", "Divisor Activo (" + sm.vias + " Vias): Linkwitz-Riley " + sm.pb_ch + "ch");
      addPipeV(pv, "", "EQ y Convolucion: " + sm.filter_count + " filtros | FIR: " + sm.fir_label);
      addPipeV(pv, "", "Volumen Maestro: " + sm.volume_db + " dB | Clipped: " + sm.clipped);
      addPipeV(pv, "lossless", "Conversion: 64-bit Float a " + sm.pb_fmt + " PCM");
      addPipeV(pv, "lossless", "Salida DAC: " + sm.pb_dev + " (" + sm.pb_ch + "ch / " + sm.pb_fmt + ")");
    }
    drawBars("d-rta-left", null, "#38bdf8", -60, 0);
    drawBars("d-rta-right", null, "#38bdf8", -60, 0);
    drawBars("d-ch-out", null, "#4ade80", -60, 0);
    drawEqCurve("d-eq-curve", []);
    drawXover("d-xover-curve");
  } catch (e) {}
}
document.addEventListener("DOMContentLoaded", () => {
  tickDisplay(); tickPipe();
  setInterval(tickDisplay, 2500);
  setInterval(tickPipe, 1500);
});
