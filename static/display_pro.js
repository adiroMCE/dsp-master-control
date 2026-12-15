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
  const arr = (vals && vals.length) ? vals : new Array(6).fill(minDb);
  const bw = g.w / arr.length;
  g.ctx.fillStyle = col;
  arr.forEach((v, i) => {
    const n = Math.max(0.03, Math.min(1, (Number(v) - minDb) / (maxDb - minDb)));
    const bh = n * (g.h - 4);
    g.ctx.fillRect(i * bw + 1, g.h - bh - 2, Math.max(2, bw - 2), bh);
  });
}
function addDotStep(box, col, t, sub) {
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px;align-items:flex-start;padding:4px 6px;border-left:2px solid #1e293b;margin-left:5px;";
  const dot = document.createElement("span");
  dot.style.cssText = "width:9px;height:9px;border-radius:50%;background:" + col + ";margin-top:4px;margin-left:-11px;flex-shrink:0;";
  const info = document.createElement("div");
  const h = document.createElement("div");
  h.style.cssText = "color:#f8fafc;font-weight:700;font-size:.74rem;";
  h.textContent = t;
  const s = document.createElement("div");
  s.style.cssText = "color:#94a3b8;font-family:monospace;font-size:.66rem;";
  s.textContent = sub;
  info.appendChild(h);
  info.appendChild(s);
  row.appendChild(dot);
  row.appendChild(info);
  box.appendChild(row);
}
async function tickDisp() {
  try {
    const s = await (await fetch("/api/status")).json();
    const m = s.media || {};
    const set = (id, v) => { const e = document.getElementById(id); if (e && v) e.textContent = v; };
    set("d-track", m.title || m.track || "Roon PCM");
    set("d-artist", m.artist || "-");
    set("d-album", m.album || "-");
    set("d-rev-text", m.credits || m.review || "");
    const cv = document.getElementById("d-cover");
    if (cv && (m.cover || m.art)) cv.src = m.cover || m.art;
    set("d-cpu", Number(s.load || 0).toFixed(1) + "% / " + (s.temp || "-") + "C");
    drawBars("d-rta-right", s.cap_rms, "#38bdf8", -60, 0);
    drawBars("d-ch-out", s.pb_rms, "#4ade80", -60, 0);
  } catch (e) {}
}
async function tickPipe() {
  try {
    const sm = await (await fetch("/api/pipeline/summary")).json();
    const pv = document.getElementById("d-signal-pipe");
    const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    if (!sm.ok) return;
    set("d-vol", sm.volume_db.toFixed(1) + " dB");
    set("d-sr", sm.samplerate_khz + " kHz / 64b");
    set("d-fir", sm.fir_label);
    set("d-dac", sm.pb_dev);
    if (!pv) return;
    pv.textContent = "";
    addDotStep(pv, "#c084fc", "Origen Digital", "Roon / ALSA (" + sm.samplerate_khz + " kHz - " + sm.cap_fmt + " - " + sm.cap_ch + "ch)");
    addDotStep(pv, "#c084fc", "Conversion de Resolucion", sm.cap_fmt + " PCM a 64-bit Float");
    addDotStep(pv, "#38bdf8", "Divisor Activo (" + sm.vias + " Vias)", "Linkwitz-Riley - " + sm.pb_ch + " ch");
    addDotStep(pv, "#38bdf8", "EQ y Convolucion", sm.filter_count + " filtros - FIR: " + sm.fir_label);
    addDotStep(pv, "#38bdf8", "Volumen Maestro", sm.volume_db + " dB - Clipped: " + sm.clipped);
    addDotStep(pv, "#c084fc", "Conversion de Resolucion", "64-bit Float a " + sm.pb_fmt + " PCM");
    addDotStep(pv, "#c084fc", "Salida DAC Multicanal", sm.pb_dev + " (" + sm.pb_ch + "ch)");
  } catch (e) {}
}
document.addEventListener("DOMContentLoaded", () => {
  tickDisp(); tickPipe();
  setInterval(tickDisp, 1200);
  setInterval(tickPipe, 1800);
});
