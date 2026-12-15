
function addPipeStep(parent, dotColor, titleTxt, subTxt) {
  const row = document.createElement("div");
  row.style.cssText = "display:flex;gap:8px;align-items:flex-start;margin-bottom:7px;";
  const dot = document.createElement("span");
  dot.style.cssText = "width:9px;height:9px;border-radius:50%;background:" + dotColor + ";margin-top:4px;flex-shrink:0;";
  const col = document.createElement("div");
  const t = document.createElement("div");
  t.style.cssText = "color:#f8fafc;font-weight:700;font-size:0.74rem;";
  t.textContent = titleTxt;
  const s = document.createElement("div");
  s.style.cssText = "color:#94a3b8;font-family:monospace;font-size:0.69rem;line-height:1.35;";
  s.textContent = subTxt;
  col.appendChild(t);
  col.appendChild(s);
  row.appendChild(dot);
  row.appendChild(col);
  parent.appendChild(row);
}

async function openPipeIoSummary(kind, rect) {
  let box = document.getElementById("pipe-node-editor");
  if (!box) {
    box = document.createElement("div");
    box.id = "pipe-node-editor";
    document.body.appendChild(box);
  }
  box.style.cssText = "position:fixed;z-index:9999;min-width:300px;max-width:380px;max-height:80vh;overflow-y:auto;padding:12px;background:#0b1120;border:1px solid #38bdf8;border-radius:8px;box-shadow:0 12px 28px rgba(0,0,0,0.65);font-size:0.74rem;";
  box.textContent = "Cargando resumen...";
  positionPipePopover(box, rect);
  const r = await fetch("/api/pipeline/summary");
  const d = await r.json();
  box.textContent = "";
  const hdr = document.createElement("div");
  hdr.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid #1e293b;";
  const title = document.createElement("strong");
  title.style.color = "#38bdf8";
  title.textContent = kind === "input" ? "Ruta de la senal: Mejorado (64-bit)" : "Resumen de Ajustes Activos (Output)";
  const closeBtn = document.createElement("button");
  closeBtn.className = "s-btn";
  closeBtn.style.cssText = "width:auto;padding:2px 7px;";
  closeBtn.textContent = "X";
  closeBtn.onclick = closePipeEditor;
  hdr.appendChild(title);
  hdr.appendChild(closeBtn);
  box.appendChild(hdr);
  if (!d.ok) {
    box.appendChild(document.createTextNode("Error: " + (d.error || "")));
    return;
  }
  if (kind === "input") {
    addPipeStep(box, "#c084fc", "Origen Digital", "Roon / HQPlayer NAA -> ALSA Loopback (" + d.samplerate_khz + " kHz - " + d.cap_fmt + " - " + d.cap_ch + "ch)");
    addPipeStep(box, "#c084fc", "Conversion de Resolucion", d.cap_fmt + " PCM a 64-bit Float (IEEE-754 Doble Precision)");
    addPipeStep(box, "#38bdf8", "Divisor Activo (" + d.vias + " Vias)", "Crossover Linkwitz-Riley - " + d.pb_ch + " canales discretos");
    addPipeStep(box, "#38bdf8", "Ecualizacion y Convolucion", d.filter_count + " filtros activos - FIR: " + d.fir_label);
    addPipeStep(box, "#38bdf8", "Control de Volumen Maestro", d.volume_db + " dB - Clipped samples: " + d.clipped);
    addPipeStep(box, "#c084fc", "Conversion de Resolucion", "64-bit Float a " + d.pb_fmt + " PCM");
    addPipeStep(box, "#c084fc", "Salida DAC Multicanal", d.pb_dev + " (" + d.pb_ch + "ch / " + d.pb_fmt + ")");
  } else {
    const sp = d.spatial || {};
    addPipeStep(box, "#4ade80", "Salida y Topologia", d.vias + " vias (" + d.pb_ch + " ch) - " + d.pb_dev + " - " + d.samplerate_khz + " kHz");
    addPipeStep(box, "#38bdf8", "Volumen y Proteccion", "Maestro: " + d.volume_db + " dB - Mute: " + (d.mute ? "ON" : "OFF") + " - Clipped: " + d.clipped);
    addPipeStep(box, "#c084fc", "Escena Espacial (D)", "Modo: " + String(sp.mode || "off").toUpperCase() + " - Dry/Wet: " + (sp.wet_pct ?? 100) + "% - Auto-Gain: " + (sp.auto_gain !== false ? "ON" : "OFF"));
    addPipeStep(box, "#f59e0b", "Foco y Solo Side", "Balance: " + (sp.bal_db ?? 0) + " dB / " + (sp.bal_ms ?? 0) + " ms - Solo Side: " + (sp.solo_side ? "ON" : "OFF"));
    addPipeStep(box, "#38bdf8", "Bloques Activos (" + d.filter_count + " filtros, " + d.mixer_count + " mixers)", (d.filters_list || []).join(", "));
  }
  positionPipePopover(box, rect);
}

function closePipeEditor() {
  const box = document.getElementById("pipe-node-editor");
  if (box) box.remove();
}

function positionPipePopover(box, rect) {
  const pad = 10;
  const bw = box.offsetWidth || 270;
  const bh = box.offsetHeight || 150;
  let left = rect ? (rect.right + 8) : 40;
  let top = rect ? rect.top : 90;
  if (left + bw > window.innerWidth - pad) {
    left = rect ? (rect.left - bw - 8) : (window.innerWidth - bw - pad);
  }
  if (left < pad) left = pad;
  if (top + bh > window.innerHeight - pad) {
    top = window.innerHeight - bh - pad;
  }
  if (top < pad) top = pad;
  box.style.left = Math.round(left) + "px";
  box.style.top = Math.round(top) + "px";
}

async function openPipeNodeEditor(name, rect) {
  if (!name) return;
  let box = document.getElementById("pipe-node-editor");
  if (!box) {
    box = document.createElement("div");
    box.id = "pipe-node-editor";
    document.body.appendChild(box);
  }
  box.style.cssText = "position:fixed;z-index:9999;min-width:240px;max-width:310px;padding:10px 12px;background:#0b1120;border:1px solid #38bdf8;border-radius:8px;box-shadow:0 12px 28px rgba(0,0,0,0.65);font-size:0.75rem;";
  box.textContent = "Cargando " + name + "...";
  positionPipePopover(box, rect);

  const r = await fetch("/api/pipeline/node?name=" + encodeURIComponent(name));
  const d = await r.json();
  box.textContent = "";
  if (!d.ok) {
    box.textContent = "Bloque informativo: " + name;
    positionPipePopover(box, rect);
    return;
  }

  const hdr = document.createElement("div");
  hdr.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;";
  const title = document.createElement("strong");
  title.style.color = "#38bdf8";
  const realName = d.name || name;
  name = realName;
  title.textContent = (d.kind === "mixer" ? "Mezclador: " : "Filtro: ") + realName;
  const closeBtn = document.createElement("button");
  closeBtn.className = "s-btn";
  closeBtn.style.cssText = "width:auto;padding:2px 7px;";
  closeBtn.textContent = "X";
  closeBtn.onclick = closePipeEditor;
  hdr.appendChild(title);
  hdr.appendChild(closeBtn);
  box.appendChild(hdr);

  const body = document.createElement("div");
  body.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;";
  const msg = document.createElement("div");
  msg.style.cssText = "margin-top:6px;color:#4ade80;";

  if (d.kind === "filter") {
    const params = (d.data && d.data.parameters) || {};
    Object.keys(params).forEach(k => {
      const v = Object.prototype.hasOwnProperty.call(params, k) ? Reflect.get(params, k) : undefined;
      if (typeof v !== "number" && typeof v !== "boolean") return;
      const lbl = document.createElement("label");
      lbl.style.cssText = "display:flex;flex-direction:column;gap:2px;";
      lbl.textContent = k;
      const inp = document.createElement("input");
      inp.setAttribute("data-pk", k);
      if (typeof v === "boolean") {
        inp.type = "checkbox";
        inp.checked = v;
      } else {
        inp.type = "number";
        inp.step = "any";
        inp.value = String(v);
        inp.style.cssText = "width:88px;background:#030712;color:#f8fafc;border:1px solid #334155;border-radius:4px;padding:3px 5px;";
      }
      lbl.appendChild(inp);
      body.appendChild(lbl);
    });
  } else if (d.kind === "mixer") {
    body.style.flexDirection = "column";
    body.style.alignItems = "stretch";
    body.style.maxHeight = "240px";
    body.style.overflowY = "auto";
    ((d.data && d.data.mapping) || []).forEach(mp => {
      ((mp && mp.sources) || []).forEach((s, sIdx) => {
        const row = document.createElement("div");
        row.setAttribute("data-dest", String(mp.dest));
        row.setAttribute("data-src", String(sIdx));
        row.style.cssText = "display:flex;gap:6px;align-items:center;flex-wrap:wrap;";
        const tag = document.createElement("span");
        tag.style.cssText = "color:#94a3b8;min-width:86px;";
        tag.textContent = "Out " + mp.dest + " <- In " + s.channel;
        const gInp = document.createElement("input");
        gInp.type = "number";
        gInp.step = "0.1";
        gInp.className = "pm-g";
        gInp.value = String(s.gain ?? 0);
        gInp.style.cssText = "width:62px;background:#030712;color:#f8fafc;border:1px solid #334155;border-radius:4px;padding:2px 4px;";
        const mLbl = document.createElement("label");
        const mInp = document.createElement("input");
        mInp.type = "checkbox";
        mInp.className = "pm-m";
        mInp.checked = Boolean(s.mute);
        mLbl.appendChild(mInp);
        mLbl.appendChild(document.createTextNode(" M"));
        const iLbl = document.createElement("label");
        const iInp = document.createElement("input");
        iInp.type = "checkbox";
        iInp.className = "pm-i";
        iInp.checked = Boolean(s.inverted);
        iLbl.appendChild(iInp);
        iLbl.appendChild(document.createTextNode(" Inv"));
        row.appendChild(tag);
        row.appendChild(gInp);
        row.appendChild(mLbl);
        row.appendChild(iLbl);
        body.appendChild(row);
      });
    });
  }

  const saveBtn = document.createElement("button");
  saveBtn.className = "s-btn on";
  saveBtn.style.cssText = "width:auto;padding:4px 12px;";
  saveBtn.textContent = "Aplicar";
  saveBtn.onclick = async () => {
    const payload = {kind: d.kind, name: name};
    if (d.kind === "filter") {
      const params = {};
      body.querySelectorAll("input").forEach(el => {
        const k = el.getAttribute("data-pk");
        if (k) Reflect.set(params, k, el.type === "checkbox" ? el.checked : parseFloat(el.value));
      });
      payload.params = params;
    } else {
      const sources = [];
      body.querySelectorAll("div").forEach(row => {
        const dest = row.getAttribute("data-dest");
        const src = row.getAttribute("data-src");
        if (dest === null || src === null) return;
        sources.push({
          dest: parseInt(dest, 10),
          src: parseInt(src, 10),
          gain: parseFloat(row.querySelector(".pm-g").value),
          mute: row.querySelector(".pm-m").checked,
          inverted: row.querySelector(".pm-i").checked
        });
      });
      payload.sources = sources;
    }
    const sr = await fetch("/api/pipeline/node", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(payload)});
    const sd = await sr.json();
    msg.textContent = sd.ok ? "Aplicado en CamillaDSP" : ("Error: " + (sd.error || ""));
    if (sd.ok && typeof loadCamillaInspector === "function") loadCamillaInspector();
  };

  box.appendChild(body);
  const foot = document.createElement("div");
  foot.style.marginTop = "8px";
  foot.appendChild(saveBtn);
  box.appendChild(foot);
  box.appendChild(msg);
  positionPipePopover(box, rect);
}

document.addEventListener("click", ev => {
  const ed = document.getElementById("pipe-node-editor");
  if (ed && ed.contains(ev.target)) return;
  const board = document.getElementById("camilla-pipeline-board");
  if (!board || !board.contains(ev.target)) {
    closePipeEditor();
    return;
  }
  let el = ev.target;
  let card = null;
  while (el && el !== board) {
    if (el.tagName === "DIV" && el.style && (el.style.minWidth === "105px" || el.style.flexShrink === "0")) {
      card = el;
      break;
    }
    el = el.parentElement;
  }
  if (!card) return;
  const hdr = card.querySelector("div");
  const raw = ((hdr && hdr.textContent) || "").trim();
  if (!raw || raw.startsWith("Channel ")) return;
  const lowRaw = raw.toLowerCase();
  if (lowRaw.includes("input") || lowRaw.includes("capture") || lowRaw.includes("entrada")) {
    openPipeIoSummary("input", card.getBoundingClientRect());
    return;
  }
  if (lowRaw.includes("output") || lowRaw.includes("playback") || lowRaw.includes("salida")) {
    openPipeIoSummary("output", card.getBoundingClientRect());
    return;
  }
  openPipeNodeEditor(raw, card.getBoundingClientRect());
});


function mountChannelCheckBar() {
  if (window.location.pathname.includes("/display")) return;
  const board = document.getElementById("camilla-pipeline-board");
  if (!board || document.getElementById("chk-out-bar")) return;
  const bar = document.createElement("div");
  bar.id = "chk-out-bar";
  bar.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;padding:7px 9px;background:rgba(0,0,0,0.28);border:1px solid #1e293b;border-radius:8px;font-size:0.72rem;";
  const lbl = document.createElement("span");
  lbl.style.cssText = "color:#f59e0b;font-weight:700;";
  lbl.textContent = "Test salidas (-24 dB):";
  bar.appendChild(lbl);
  const st = document.createElement("span");
  st.style.cssText = "margin-left:6px;color:#94a3b8;";
  const outBtns = [];
  const paintActive = activeIdx => {
    outBtns.forEach((b, idx) => {
      const on = idx === activeIdx;
      b.style.background = on ? "#f59e0b" : "";
      b.style.color = on ? "#0b101b" : "";
      b.style.fontWeight = on ? "800" : "";
      b.textContent = on ? ("PROBANDO OUT " + (idx + 1)) : ("OUT " + (idx + 1));
    });
  };
  for (let i = 0; i < 8; i++) {
    const btn = document.createElement("button");
    btn.className = "s-btn";
    btn.style.cssText = "width:auto;padding:3px 8px;font-size:0.7rem;";
    btn.textContent = "OUT " + (i + 1);
    btn.onclick = async () => {
      const r = await fetch("/api/channel_check", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({action: "start", ch: i})});
      const d = await r.json();
      if (d.ok) {
        paintActive(i);
        st.style.color = "#fbbf24";
        st.textContent = "Activo OUT " + (i + 1) + " a -24 dB (resto silenciado)";
        if (typeof loadCamillaInspector === "function") loadCamillaInspector();
      } else {
        st.style.color = "#f87171";
        st.textContent = d.error || "Fuera de rango";
      }
    };
    outBtns.push(btn);
    bar.appendChild(btn);
  }
  const stopBtn = document.createElement("button");
  stopBtn.className = "s-btn on";
  stopBtn.style.cssText = "width:auto;padding:3px 10px;font-size:0.7rem;";
  stopBtn.textContent = "PARAR PRUEBA";
  stopBtn.onclick = async () => {
    const r = await fetch("/api/channel_check", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({action: "stop"})});
    const d = await r.json();
    if (d.ok) {
      paintActive(-1);
      st.style.color = "#4ade80";
      st.textContent = "Pipeline normal restaurado";
      if (typeof loadCamillaInspector === "function") loadCamillaInspector();
    } else {
      st.style.color = "#f87171";
      st.textContent = d.error || "";
    }
  };
  bar.appendChild(stopBtn);
  bar.appendChild(st);
  board.parentNode.insertBefore(bar, board);
}
document.addEventListener("DOMContentLoaded", mountChannelCheckBar);

function mountAbCompareBar() {
  if (window.location.pathname.includes("/display")) return;
  const helpBtn = document.getElementById("globalHelpBtn");
  if (!helpBtn || !helpBtn.parentNode || document.getElementById("ab-toggle-btn")) return;
  const abBtn = document.createElement("button");
  abBtn.id = "ab-toggle-btn";
  abBtn.className = "tab-btn";
  abBtn.title = "Comparar A/B con volumen igualado (Barra espaciadora)";
  abBtn.textContent = "A/B: A";
  const saveB = document.createElement("button");
  saveB.id = "ab-saveb-btn";
  saveB.className = "tab-btn";
  saveB.title = "Copiar estado actual a la ranura B";
  saveB.textContent = "->B";
  abBtn.onclick = async () => {
    const r = await fetch("/api/ab_compare", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({action: "toggle"})});
    const d = await r.json();
    if (d.ok) {
      abBtn.textContent = "A/B: " + d.active;
      if (typeof loadCamillaInspector === "function") loadCamillaInspector();
    }
  };
  saveB.onclick = async () => {
    const r = await fetch("/api/ab_compare", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({action: "store", slot: "B"})});
    const d = await r.json();
    if (d.ok) {
      saveB.textContent = "B OK";
      setTimeout(() => { saveB.textContent = "->B"; }, 1100);
    }
  };
  helpBtn.parentNode.insertBefore(abBtn, helpBtn);
  helpBtn.parentNode.insertBefore(saveB, helpBtn);
}

document.addEventListener("DOMContentLoaded", mountAbCompareBar);
document.addEventListener("keydown", ev => {
  if (ev.code !== "Space" || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  const tag = (ev.target && ev.target.tagName) ? ev.target.tagName.toUpperCase() : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (ev.target && ev.target.isContentEditable)) return;
  const abBtn = document.getElementById("ab-toggle-btn");
  if (!abBtn) return;
  ev.preventDefault();
  abBtn.click();
});


async function refreshUndoLabel() {
  const b = document.getElementById("pipe-undo-btn");
  if (!b) return;
  try {
    const r = await fetch("/api/pipeline/undo");
    const d = await r.json();
    if (d.ok) b.textContent = "Deshacer (" + (d.count || 0) + ")";
  } catch (e) {}
}

function mountPipeUndoBtn() {
  if (window.location.pathname.includes("/display")) return;
  const old = document.getElementById("pipe-undo-btn");
  if (old) old.remove();
  const updBtn = Array.from(document.querySelectorAll("#tab-pipeline button")).find(
    x => (x.textContent || "").toUpperCase().includes("ACTUALIZAR PIPELINE")
  );
  if (!updBtn || !updBtn.parentNode) return;
  let grp = document.getElementById("pipe-hdr-actions");
  if (!grp) {
    grp = document.createElement("div");
    grp.id = "pipe-hdr-actions";
    grp.style.cssText = "display:flex;gap:8px;align-items:center;flex-shrink:0;";
    updBtn.parentNode.insertBefore(grp, updBtn);
    grp.appendChild(updBtn);
  }
  const uBtn = document.createElement("button");
  uBtn.id = "pipe-undo-btn";
  uBtn.className = "s-btn";
  uBtn.style.cssText = "width:auto;padding:5px 10px;font-size:0.72rem;border-color:#38bdf8;color:#38bdf8;white-space:nowrap;";
  uBtn.textContent = "Deshacer (0)";
  uBtn.title = "Revertir el ultimo cambio aplicado desde el popover de PIPELINE (hasta 10 pasos)";
  uBtn.onclick = async () => {
    const r = await fetch("/api/pipeline/undo", {method: "POST"});
    const d = await r.json();
    uBtn.textContent = "Deshacer (" + (d.count || 0) + ")";
    if (d.ok && typeof loadCamillaInspector === "function") loadCamillaInspector();
  };
  grp.insertBefore(uBtn, updBtn);
  refreshUndoLabel();
}

document.addEventListener("DOMContentLoaded", () => { setTimeout(mountPipeUndoBtn, 120); });
document.addEventListener("click", ev => {
  if (ev.target && ev.target.textContent === "Aplicar") {
    setTimeout(refreshUndoLabel, 250);
  }
});


async function refreshDisplaySpatialBadge() {
  if (!window.location.pathname.includes("/display")) return;
  let badge = document.getElementById("display-sp3d-badge");
  if (!badge) {
    badge = document.createElement("div");
    badge.id = "display-sp3d-badge";
    badge.style.cssText = "position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:9999;padding:6px 16px;border-radius:8px;font-family:monospace;font-size:0.8rem;font-weight:700;letter-spacing:0.4px;background:rgba(15,23,42,0.92);border:1px solid #334155;color:#cbd5e1;box-shadow:0 6px 18px rgba(0,0,0,0.45);";
    document.body.appendChild(badge);
  }
  try {
    const r = await fetch("/api/spatial3d");
    const d = await r.json();
    if (!d.ok || !d.state) return;
    const sp = d.state;
    const mode = String(sp.mode || "off").toLowerCase();
    const wet = sp.wet_pct ?? 100;
    if (sp.solo_side) {
      badge.style.borderColor = "#f59e0b";
      badge.style.color = "#fbbf24";
      badge.textContent = "AVISO: SOLO SIDE (L - R) ACTIVO";
    } else if (mode === "race") {
      badge.style.borderColor = "#a855f7";
      badge.style.color = "#d8b4fe";
      badge.textContent = "ESCENA: RACE 3D · " + wet + "% · " + (sp.delay_ms ?? 0.22) + " ms";
    } else if (mode === "ms") {
      badge.style.borderColor = "#38bdf8";
      badge.style.color = "#7dd3fc";
      badge.textContent = "ESCENA: M/S · Side " + (sp.side_db ?? 0) + " dB · " + wet + "%";
    } else if (mode === "conv2x2") {
      badge.style.borderColor = "#4ade80";
      badge.style.color = "#86efac";
      badge.textContent = "ESCENA: CONV 2x2 · " + wet + "%";
    } else {
      badge.style.borderColor = "#334155";
      badge.style.color = "#94a3b8";
      badge.textContent = "ESCENA: OFF (Estereo directo)";
    }
  } catch (e) {}
}
if (window.location.pathname.includes("/display")) {
  document.addEventListener("DOMContentLoaded", () => {
    refreshDisplaySpatialBadge();
    setInterval(refreshDisplaySpatialBadge, 2000);
  });
}

function mountSaveYamlBtn() {
  const grp = document.getElementById("pipe-hdr-actions");
  if (!grp || document.getElementById("pipe-save-yaml-btn")) return;
  const b = document.createElement("button");
  b.id = "pipe-save-yaml-btn";
  b.className = "s-btn";
  b.style.cssText = "width:auto;padding:5px 10px;font-size:0.72rem;border-color:#10b981;color:#10b981;white-space:nowrap;";
  b.textContent = "Fijar YAML";
  b.title = "Guarda la configuracion activa actual en el YAML de arranque de CamillaDSP";
  b.onclick = async () => {
    const r = await fetch("/api/pipeline/save_yaml", {method: "POST"});
    const d = await r.json();
    b.textContent = d.ok ? "YAML guardado" : "Error YAML";
    setTimeout(() => { b.textContent = "Fijar YAML"; }, 1800);
  };
  grp.insertBefore(b, grp.firstChild);
}
document.addEventListener("DOMContentLoaded", () => { setTimeout(mountSaveYamlBtn, 180); });

const _fastVuCss = document.createElement("style");
_fastVuCss.textContent = "#tab-sistema [style*='height'],.meter-fill{transition:none!important}";
document.head.appendChild(_fastVuCss);
const _vuTgt = [];
const _vuCur = [];
function _findRuteoBars(sec) {
  const out = [];
  sec.querySelectorAll("div").forEach(el => {
    const h = el.style && el.style.height ? el.style.height : "";
    if (!h.endsWith("%")) return;
    const p = el.parentElement;
    if (p && p.clientHeight >= 60 && p.clientWidth <= 44) out.push(el);
  });
  return out;
}
async function _pollRuteoVu() {
  const sec = document.getElementById("tab-sistema");
  if (sec && sec.classList.contains("active")) {
    try {
      const s = await (await fetch("/api/status", {cache: "no-store"})).json();
      const vals = [].concat(s.cap_rms || [], s.pb_rms || []);
      for (let i = 0; i < vals.length; i++) {
        const db = Number(vals.at(i));
        const pct = Math.max(2, Math.min(100, ((db + 60) / 54) * 100));
        _vuTgt.splice(i, 1, pct);
      }
    } catch (e) {}
  }
  setTimeout(_pollRuteoVu, 70);
}
function _animRuteoVu() {
  const sec = document.getElementById("tab-sistema");
  if (sec && sec.classList.contains("active") && _vuTgt.length) {
    const bars = _findRuteoBars(sec);
    for (let i = 0; i < bars.length && i < _vuTgt.length; i++) {
      const tgt = _vuTgt.at(i) || 2;
      const cur = _vuCur.at(i) || tgt;
      const k = tgt > cur ? 0.55 : 0.22;
      const nxt = cur + (tgt - cur) * k;
      _vuCur.splice(i, 1, nxt);
      bars.at(i).style.height = nxt.toFixed(1) + "%";
    }
  }
  requestAnimationFrame(_animRuteoVu);
}
_pollRuteoVu();
requestAnimationFrame(_animRuteoVu);
