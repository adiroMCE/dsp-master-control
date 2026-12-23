let currentVol=-30.0, phaseAngle=0, stripCache={}, activePeqCh=0, peqBands=[], activeXoverCh=0, xoverFilters={}, activeFirCh=0, firEnabled=false, firRequestId=0, vuAnimationFrame=null, vuInputLevels=[-60,-60];
let stripNames = ["OUT 1 (GR L)", "OUT 2 (GR R)", "OUT 3 (MD L)", "OUT 4 (MD R)", "OUT 5 (AG L)", "OUT 6 (AG R)"];
let currentTopology = null, topologyLoaded = false;
const bandColors = ["#00e676", "#00b0ff", "#ffab00", "#ff5252", "#e040fb", "#18ffff", "#ffd740", "#69f0ae"];
const vuNeedleStates = {
  L: {needleDb:-20,lastTime:0},
  R: {needleDb:-20,lastTime:0}
};

function openTab(n,b){
  document.querySelectorAll(".tab-content").forEach(e=>e.classList.remove("active"));
  document.querySelectorAll(".tab-btn").forEach(e=>e.classList.remove("active"));
  document.getElementById("tab-"+n).classList.add("active");
  b.classList.add("active");
}
async function openConfigTab(button) {
  openTab("config", button);
  renderFullManualInConfig("roomeq");
  loadSysHealth();
  loadKioskStatus();
  try {
    if (!topologyLoaded) await loadSystemTopology();
  } catch (error) {
    const message = document.getElementById("topo-msg");
    if (message) message.innerText = "Error cargando topología: " + error.message;
    console.error("No se pudo cargar la topología al abrir CONFIG", error);
  }
}
function topologyProfileLabel() {
  return currentTopology?.profile ? String(currentTopology.profile).toUpperCase() : "--";
}
function updateTopologyStatus() {
  const text = currentTopology?.profile
    ? `Topología activa: ${topologyProfileLabel()} · ${currentTopology.channels} salidas`
      + (currentTopology.sub_mode
        ? ` · Sub ${currentTopology.sub_mode === "mono" ? "mono" : "estéreo"}`
        : "")
    : "Topología activa: cargando...";
  ["ruteo-topology-status", "crossover-topology-status"].forEach(id => {
    const status = document.getElementById(id);
    if (status) status.innerText = text;
  });
}
function activePlaybackDb(pbRms) {
  if (!Array.isArray(pbRms) || !pbRms.length) return -60;
  const channels = currentTopology?.active_channels || pbRms.map((_, index) => index);
  const levels = channels.map(ch => Number(pbRms[ch])).filter(Number.isFinite);
  return levels.length ? Math.max(...levels) : -60;
}
function toggleTheme(){
  const retro = document.body.classList.toggle("retro");
  document.getElementById("themeBtn").innerText=document.body.classList.contains("retro")?"Modo Lab":"Modo Retro";
  if (retro) startAnalogVuAnimation();
  else if (vuAnimationFrame !== null) {
    cancelAnimationFrame(vuAnimationFrame);
    vuAnimationFrame = null;
  }
}

function buildStrips() {
  const b = document.getElementById("strips-board");
  if (!b) return;
  const topologyKey = JSON.stringify(stripNames);
  const lastOutput = stripNames.length - 1;
  if (
    b.dataset.topologyKey === topologyKey
    && b.querySelectorAll(".strip").length === stripNames.length + 2
    && b.querySelector("#in-rms-0")
    && (lastOutput < 0 || b.querySelector("#st-in0-" + lastOutput))
  ) return;
  let h = "";
  for (let i = 0; i < 2; i++) {
    h += `<div class="strip"><div class="strip-hdr">Input ${i+1}</div><div style="font-size:0.72rem;color:var(--muted)">RMS (dBFS)<br><strong id="in-rms-${i}" style="color:var(--text);font-size:0.9rem">-60.0</strong></div><div class="s-meter"><div class="s-fill" id="in-bar-${i}"></div></div><div style="color:var(--muted);font-size:0.75rem">Gain: 0.0 dB</div><button class="s-btn" onclick="openPeq(0)">PEQ IN</button></div>`;
  }
  h += `<div></div>`;
  for (let c = 0; c < stripNames.length; c++) {
    const inputChannel = Number(stripCache[c]?.in_ch);
    h += `<div class="strip">
      <div class="strip-hdr">${stripNames[c]}</div>
      <button class="s-btn ${inputChannel === 0 ? "on" : ""}" id="st-in0-${c}" onclick="setStrip(${c},'in_ch',0)">INPUT 1</button>
      <button class="s-btn ${inputChannel === 1 ? "on" : ""}" id="st-in1-${c}" onclick="setStrip(${c},'in_ch',1)">INPUT 2</button>
      <button class="s-btn" style="border-color:var(--accent);color:var(--text)" onclick="openPeq(${c})">PEQ</button>
      <button class="s-btn" onclick="openXover(${c})">CROSSOVER</button>
      <button class="s-btn" id="st-fir-${c}" onclick="openFir(${c})">FIR</button>
      <div><small style="color:var(--muted)">Delay (ms)</small><div class="s-val"><button onclick="stepStrip(${c},'delay',-0.05)">-</button><span id="st-del-${c}">0.0</span><button onclick="stepStrip(${c},'delay',0.05)">+</button></div></div>
      <div><small style="color:var(--muted)">Gain (dB)</small><div class="s-val"><button onclick="stepStrip(${c},'gain',-0.5)">-</button><span id="st-gain-${c}">0.0</span><button onclick="stepStrip(${c},'gain',0.5)">+</button></div></div>
      <button class="s-btn" id="st-inv-${c}" onclick="setStrip(${c},'inverted',0)">INVERT</button>
      <button class="s-btn" id="st-mut-${c}" onclick="setStrip(${c},'mute',0)">MUTE</button>
      <div style="font-size:0.7rem;color:var(--muted)">RMS (dBFS)<br><strong id="st-rms-${c}" style="color:var(--text)">-60.0</strong></div>
      <div class="s-meter"><div class="s-fill" id="st-bar-${c}"></div></div>
    </div>`;
  }
  b.innerHTML = h;
  b.dataset.topologyKey = topologyKey;
}

let selectedPeqIdx = 0, draggingPeqIdx = -1, peqEventsBound = false;

function studioOutputChannels() {
  return Array.isArray(currentTopology?.active_channels)
    ? currentTopology.active_channels
    : stripNames.map((_, channel) => channel);
}
function outputNameForChannel(ch) {
  const index = studioOutputChannels().indexOf(ch);
  return currentTopology?.outputs?.[index] || stripNames[index] || `OUT ${ch + 1}`;
}
function normalizePeqBands(bands) {
  return (bands || []).map(b => ({
    type: b.type || "Peaking",
    freq: Number(b.freq) || 100,
    gain: Number(b.gain) || 0,
    q: Number(b.q) || 1.41,
    enabled: b.enabled !== false
  }));
}
function syncPeqEditors(ch, bands) {
  const normalized = normalizePeqBands(bands);
  studioAllBands[ch] = normalized.map(b => ({...b}));
  if (activePeqCh === ch && document.getElementById("peqModal")?.classList.contains("open")) {
    peqBands = normalized.map(b => ({...b}));
    selectedPeqIdx = Math.min(selectedPeqIdx, Math.max(0, peqBands.length - 1));
    renderPeq();
  }
  if (studioActiveCh === ch) {
    renderStudioBands();
    if (studioEqMode === "geq") {
      syncGeqFromBands();
      renderStudioGeq();
    }
  }
}
async function saveChannelPeq(ch, bands) {
  const response = await fetch("/api/peq/" + ch, {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({bands})
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo aplicar el PEQ");
  syncPeqEditors(ch, data.bands || bands);
  return data;
}

async function openPeq(ch) {
  activePeqCh = ch; selectedPeqIdx = 0;
  document.getElementById("peqTitle").innerText = "Ecualizador Paramétrico — " + outputNameForChannel(ch);
  document.getElementById("peqModal").classList.add("open");
  const message = document.getElementById("peq-save-msg");
  if (message) message.innerText = "Cargando...";
  try {
    const response = await fetch("/api/peq/" + ch), data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo cargar el PEQ");
    const loadedBands = normalizePeqBands(data.bands);
    studioAllBands[ch] = loadedBands.map(b => ({...b}));
    peqBands = loadedBands.length ? loadedBands : [{type:"Peaking", freq:120, gain:0, q:1.41, enabled:true}];
    if (message) message.innerText = "";
    bindPeqCanvasEvents(); renderPeq(); loadPeqPresetsUi();
  } catch (error) {
    if (message) message.innerText = `Error: ${error.message}`;
  }
}
function closePeq() { document.getElementById("peqModal").classList.remove("open"); }
function addPeqBand() {
  const fs = [60, 150, 400, 1000, 3000, 8000];
  peqBands.push({type:"Peaking", freq:fs[peqBands.length % fs.length], gain:0.0, q:1.41, enabled:true});
  selectedPeqIdx = peqBands.length - 1; renderPeq();
}
function delPeqBand(i) { peqBands.splice(i, 1); selectedPeqIdx = Math.max(0, Math.min(selectedPeqIdx, peqBands.length - 1)); renderPeq(); }
function selectPeqBand(i) { selectedPeqIdx = i; renderPeq(); }
function updPeq(i, f, v) {
  if (!peqBands[i]) return;
  peqBands[i][f] = f === "type" ? v : (f === "enabled" ? Boolean(v) : (parseFloat(v) || 0));
  renderPeq(true);
}
function peqFreqToX(f, W) { return (Math.log10(Math.max(20, Math.min(20000, f)) / 20) / 3) * W; }
function peqXToFreq(x, W) { return Math.round(20 * Math.pow(10, Math.max(0, Math.min(1, x / W)) * 3)); }
function peqDbToY(db, H) { return ((12 - Math.max(-24, Math.min(12, db))) / 36) * H; }
function peqYToDb(y, H) { return Math.round((12 - Math.max(0, Math.min(1, y / H)) * 36) * 10) / 10; }
function peqFreqToSlider(f) { return Math.round((Math.log10(Math.max(20, Math.min(20000, f)) / 20) / 3) * 1000); }
function peqSliderToFreq(v) { return Math.round(20 * Math.pow(10, (Number(v) / 1000) * 3)); }
function bandGainAt(b, f) {
  if (!b || b.enabled === false || !b.freq) return 0;
  const r = f / b.freq, q = Math.max(0.1, Number(b.q) || 1.41), g = Number(b.gain) || 0;
  if (b.type === "Peaking") { const bw = Math.log2(r) * q; return g / (1 + bw * bw * 4); }
  if (b.type === "Lowshelf") return g / (1 + Math.pow(r, 2 * q));
  if (b.type === "Highshelf") return g / (1 + Math.pow(1 / r, 2 * q));
  if (b.type === "Lowpass" && r > 1) return -12 * Math.log2(r);
  if (b.type === "Highpass" && r < 1) return -12 * Math.log2(1 / r);
  return 0;
}
function bindPeqCanvasEvents() {
  if (peqEventsBound) return;
  const cv = document.getElementById("peqCanvas"); if (!cv) return; peqEventsBound = true;
  const pos = e => {
    const rc = cv.getBoundingClientRect(), cx = e.touches ? e.touches[0].clientX : e.clientX, cy = e.touches ? e.touches[0].clientY : e.clientY;
    return {x: ((cx - rc.left) / rc.width) * cv.width, y: ((cy - rc.top) / rc.height) * cv.height};
  };
  const down = e => {
    const p = pos(e); let best = -1, bd = 24;
    peqBands.forEach((b, i) => {
      const d = Math.hypot(p.x - peqFreqToX(b.freq, cv.width), p.y - peqDbToY((b.type==="Lowpass"||b.type==="Highpass")?0:b.gain, cv.height - 18));
      if (d < bd) { bd = d; best = i; }
    });
    if (best !== -1) { selectedPeqIdx = best; draggingPeqIdx = best; renderPeq(); e.preventDefault(); }
  };
  const move = e => {
    if (draggingPeqIdx < 0 || !peqBands[draggingPeqIdx]) return;
    const p = pos(e), b = peqBands[draggingPeqIdx];
    b.freq = peqXToFreq(p.x, cv.width);
    if (b.type !== "Lowpass" && b.type !== "Highpass") b.gain = peqYToDb(p.y, cv.height - 18);
    renderPeq(true); e.preventDefault();
  };
  cv.addEventListener("mousedown", down); window.addEventListener("mousemove", move); window.addEventListener("mouseup", () => draggingPeqIdx = -1);
  cv.addEventListener("touchstart", down, {passive:false}); window.addEventListener("touchmove", move, {passive:false}); window.addEventListener("touchend", () => draggingPeqIdx = -1);
  cv.addEventListener("wheel", e => {
    if (!peqBands[selectedPeqIdx]) return; e.preventDefault();
    peqBands[selectedPeqIdx].q = Math.max(0.2, Math.min(18, Math.round((peqBands[selectedPeqIdx].q + (e.deltaY < 0 ? 0.15 : -0.15)) * 100) / 100));
    renderPeq(true);
  }, {passive:false});
}
function renderPeq(keepFocus = false) {
  const list = document.getElementById("peqList");
  if (!peqBands.length) { list.innerHTML = `<div class="roon-peq-panel" style="text-align:center;color:var(--muted);">Sin filtros. Pulsa <strong>+ Banda</strong>.</div>`; drawPeqCurve(); return; }
  if (selectedPeqIdx >= peqBands.length) selectedPeqIdx = peqBands.length - 1;
  const b = peqBands[selectedPeqIdx], isPass = (b.type === "Lowpass" || b.type === "Highpass");
  const pills = peqBands.map((x, i) => `<button type="button" class="roon-pill ${i===selectedPeqIdx?'selected':''} ${x.enabled===false?'muted-band':''}" onclick="selectPeqBand(${i})"><span class="roon-dot" style="background:${bandColors[i%bandColors.length]}"></span>Grupo ${i+1}</button>`).join("");
  if (!keepFocus || !document.getElementById("roon-freq-rng")) {
    list.innerHTML = `<div class="roon-peq-panel"><div class="roon-peq-bar"><div class="roon-band-pills">${pills}</div><div style="display:flex;align-items:center;gap:10px;"><select style="background:#1a2232;color:#fff;border:1px solid #354159;padding:5px 8px;border-radius:6px;font-size:0.8rem;" onchange="updPeq(${selectedPeqIdx},'type',this.value)"><option value="Peaking" ${b.type==='Peaking'?'selected':''}>Peak</option><option value="Lowshelf" ${b.type==='Lowshelf'?'selected':''}>Low Shelf</option><option value="Highshelf" ${b.type==='Highshelf'?'selected':''}>High Shelf</option><option value="Lowpass" ${b.type==='Lowpass'?'selected':''}>Low Pass</option><option value="Highpass" ${b.type==='Highpass'?'selected':''}>High Pass</option></select><label style="display:inline-flex;align-items:center;gap:6px;font-size:0.82rem;cursor:pointer;"><input type="checkbox" ${b.enabled!==false?'checked':''} onchange="updPeq(${selectedPeqIdx},'enabled',this.checked)" style="accent-color:#7c6ef6;width:16px;height:16px;">Activo</label><button type="button" class="s-btn mut" style="width:auto;padding:5px 10px;" onclick="delPeqBand(${selectedPeqIdx})">✕ Eliminar</button></div></div><div class="roon-sliders"><div class="roon-ctrl-row"><label>Frecuencia</label><input id="roon-freq-rng" type="range" min="0" max="1000" value="${peqFreqToSlider(b.freq)}" oninput="updPeq(${selectedPeqIdx},'freq',peqSliderToFreq(this.value))"><div class="roon-num-box"><input id="roon-freq-num" type="number" min="20" max="20000" value="${Math.round(b.freq)}" oninput="updPeq(${selectedPeqIdx},'freq',this.value)"><span>Hz</span></div></div><div class="roon-ctrl-row" style="opacity:${isPass?0.35:1};pointer-events:${isPass?'none':'auto'};"><label>Ganancia (dB)</label><input id="roon-gain-rng" type="range" min="-24" max="12" step="0.1" value="${b.gain}" oninput="updPeq(${selectedPeqIdx},'gain',this.value)"><div class="roon-num-box"><input id="roon-gain-num" type="number" min="-24" max="12" step="0.1" value="${Number(b.gain).toFixed(1)}" oninput="updPeq(${selectedPeqIdx},'gain',this.value)"><span>dB</span></div></div><div class="roon-ctrl-row"><label>Q</label><input id="roon-q-rng" type="range" min="0.2" max="16" step="0.05" value="${b.q}" oninput="updPeq(${selectedPeqIdx},'q',this.value)"><div class="roon-num-box"><input id="roon-q-num" type="number" min="0.2" max="18" step="0.05" value="${Number(b.q).toFixed(2)}" oninput="updPeq(${selectedPeqIdx},'q',this.value)"><span>Q</span></div></div></div></div>`;
  } else {
    const fr=document.getElementById("roon-freq-rng"),fn=document.getElementById("roon-freq-num"),gr=document.getElementById("roon-gain-rng"),gn=document.getElementById("roon-gain-num"),qr=document.getElementById("roon-q-rng"),qn=document.getElementById("roon-q-num");
    if(fr&&document.activeElement!==fr)fr.value=peqFreqToSlider(b.freq);if(fn&&document.activeElement!==fn)fn.value=Math.round(b.freq);
    if(gr&&document.activeElement!==gr)gr.value=b.gain;if(gn&&document.activeElement!==gn)gn.value=Number(b.gain).toFixed(1);
    if(qr&&document.activeElement!==qr)qr.value=b.q;if(qn&&document.activeElement!==qn)qn.value=Number(b.q).toFixed(2);
  }
  drawPeqCurve();
}
async function savePeq() {
  const message = document.getElementById("peq-save-msg");
  if (message) message.innerText = "Validando y aplicando...";
  try {
    await saveChannelPeq(activePeqCh, peqBands);
    closePeq();
  } catch (error) {
    if (message) message.innerText = `Error: ${error.message}`;
  }
}
async function openXover(ch) {
  activeXoverCh = ch;
  xoverFilters = {};
  document.getElementById("xoverControls").innerHTML = "";
  document.getElementById("xoverApplyButton").disabled = true;
  document.getElementById("xoverTitle").innerText = "Crossover — " + stripNames[ch];
  document.getElementById("xoverMessage").innerText = "Cargando configuración...";
  document.getElementById("xoverModal").classList.add("open");
  try {
    const response = await fetch("/api/xover/" + ch);
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo cargar el crossover");
    if (activeXoverCh !== ch) return;
    xoverFilters = data.filters;
    renderXover();
    document.getElementById("xoverApplyButton").disabled = false;
    document.getElementById("xoverMessage").innerText = "";
  } catch (error) {
    if (activeXoverCh !== ch) return;
    document.getElementById("xoverMessage").innerText = error.message;
  }
}
function closeXover() { document.getElementById("xoverModal").classList.remove("open"); }
function xoverFamily(type) {
  return String(type || "").startsWith("Butterworth") ? "Butterworth" : "LinkwitzRiley";
}
function driverLimitForChannel(ch) {
  const index = xover3State.findIndex(band => band.chs.includes(ch));
  return index >= 0 ? driverLimits[index] : null;
}
function clampChannelXoverFreq(ch, kind, value) {
  const limit = driverLimitForChannel(ch);
  const parsed = Number(value);
  const freq = Number.isFinite(parsed) ? parsed : (limit?.minHz || 20);
  if ((kind === "highpass" && freq === 20) || (kind === "lowpass" && freq === 20000)) {
    return freq;
  }
  if (!limit) return Math.max(20, Math.min(20000, Math.round(freq)));
  return Math.max(limit.minHz, Math.min(limit.maxHz, Math.round(freq)));
}
function renderXover() {
  const labels = {highpass:"Paso Alto", lowpass:"Paso Bajo"};
  const limit = driverLimitForChannel(activeXoverCh);
  document.getElementById("xoverControls").innerHTML = Object.entries(xoverFilters).map(([kind, filter]) => `
    <div class="xover-row">
      <h4>${labels[kind]}</h4>
      <label>Tipo
        <select onchange="updXover('${kind}','type',this.value)">
          <option value="LinkwitzRiley" ${xoverFamily(filter.type)==="LinkwitzRiley"?"selected":""}>Linkwitz-Riley</option>
          <option value="Butterworth" ${xoverFamily(filter.type)==="Butterworth"?"selected":""}>Butterworth</option>
        </select>
      </label>
      <label>Pendiente
        <select onchange="updXover('${kind}','order',this.value)">
          ${[2,4,6,8].map(order => `<option value="${order}" ${Number(filter.order)===order?"selected":""}>${order*6} dB/oct (Orden ${order})</option>`).join("")}
        </select>
      </label>
      <label>Frecuencia (Hz)
        <input type="number" min="${limit && !((kind === "highpass" && filter.freq === 20) || (kind === "lowpass" && filter.freq === 20000)) ? limit.minHz : 20}" max="${limit && !((kind === "highpass" && filter.freq === 20) || (kind === "lowpass" && filter.freq === 20000)) ? limit.maxHz : 20000}" step="1" value="${filter.freq}" onchange="updXover('${kind}','freq',this.value)">
      </label>
    </div>
  `).join("");
  drawXoverCurve();
}
function updXover(kind, field, value) {
  if (field === "type") xoverFilters[kind][field] = value;
  else if (field === "freq") xoverFilters[kind][field] = clampChannelXoverFreq(activeXoverCh, kind, value);
  else xoverFilters[kind][field] = Number(value);
  drawXoverCurve();
}
async function saveXover() {
  const message = document.getElementById("xoverMessage");
  const filters = {};
  for (const [kind, filter] of Object.entries(xoverFilters)) {
    const freq = Number(filter.freq), order = Number(filter.order);
    if (!Number.isFinite(freq) || freq < 20 || freq > 20000 || ![2,4,6,8].includes(order)) {
      message.innerText = "Revisa las frecuencias y pendientes antes de aplicar.";
      return;
    }
    filters[kind] = {type:xoverFamily(filter.type), freq, order};
  }
  message.innerText = "Aplicando en CamillaDSP...";
  document.getElementById("xoverApplyButton").disabled = true;
  try {
    const response = await fetch("/api/xover/" + activeXoverCh, {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({filters})
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo aplicar el crossover");
    closeXover();
  } catch (error) {
    document.getElementById("xoverApplyButton").disabled = false;
    message.innerText = error.message;
  }
}
function drawXoverCurve() {
  const canvas = document.getElementById("xoverCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.font = "11px monospace";
  const xFor = f => Math.log10(f / 20) / 3 * W;
  const yFor = db => H - 12 - (Math.max(-60, Math.min(0, db)) + 60) / 60 * (H - 32);
  ctx.fillStyle = "#64748b";
  [20,50,100,200,500,1000,2000,5000,10000,20000].forEach(f => {
    const x = xFor(f);
    ctx.strokeStyle = "#1e293b";
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H - 24); ctx.stroke();
    ctx.fillText(f >= 1000 ? (f/1000)+"k" : f, Math.min(x + 3, W - 30), H - 6);
  });
  [0,-12,-24,-36,-48,-60].forEach(db => {
    const y = yFor(db);
    ctx.strokeStyle = db === 0 ? "#475569" : "#1e293b";
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.fillStyle = "#64748b"; ctx.fillText(db + " dB", 5, y - 3);
  });
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.5; ctx.beginPath();
  for (let px = 0; px <= W; px += 2) {
    const f = 20 * Math.pow(10, (px / W) * 3);
    let totalDb = 0;
    Object.entries(xoverFilters).forEach(([kind, filter]) => {
      const ratio = kind === "lowpass" ? f / filter.freq : filter.freq / f;
      const exponent = Math.min(300, Math.pow(ratio, Number(filter.order)));
      totalDb += xoverFamily(filter.type) === "Butterworth"
        ? -10 * Math.log10(1 + exponent * exponent)
        : -20 * Math.log10(1 + exponent);
    });
    const y = yFor(totalDb);
    if (px === 0) ctx.moveTo(px, y); else ctx.lineTo(px, y);
  }
  ctx.stroke();
}

async function openFir(ch) {
  activeFirCh = ch;
  const requestId = ++firRequestId;
  document.getElementById("firTitle").innerText = "Filtro FIR — " + stripNames[ch];
  document.getElementById("firMessage").innerText = "Cargando configuración...";
  document.getElementById("firApplyButton").disabled = true;
  document.getElementById("firUploadButton").disabled = true;
  document.getElementById("firModal").classList.add("open");
  try {
    const [filesResponse, statusResponse] = await Promise.all([
      fetch("/api/fir/files"),
      fetch("/api/fir/" + ch)
    ]);
    const [filesData, statusData] = await Promise.all([
      filesResponse.json(),
      statusResponse.json()
    ]);
    if (!filesResponse.ok || !filesData.ok) throw new Error(filesData.error || "No se pudieron cargar los archivos WAV");
    if (!statusResponse.ok || !statusData.ok) throw new Error(statusData.error || "No se pudo cargar el estado FIR");
    if (requestId !== firRequestId) return;
    renderFirFiles(filesData.files, statusData.filename);
    setFirState(statusData.enabled);
    if (statusData.filename && !filesData.files.includes(statusData.filename)) {
      document.getElementById("firMessage").innerText = "El archivo configurado no está disponible en el servidor.";
    } else {
      document.getElementById("firMessage").innerText = "";
    }
    document.getElementById("firApplyButton").disabled = false;
  } catch (error) {
    if (requestId === firRequestId) document.getElementById("firMessage").innerText = error.message;
  } finally {
    if (requestId === firRequestId) document.getElementById("firUploadButton").disabled = false;
  }
}
function renderFirFiles(files, selectedFilename) {
  const select = document.getElementById("firFileSelect");
  select.replaceChildren(new Option("Selecciona un archivo WAV", ""));
  files.forEach(filename => select.add(new Option(filename, filename)));
  if (files.includes(selectedFilename)) select.value = selectedFilename;
}
function setFirState(enabled) {
  firEnabled = Boolean(enabled);
  const button = document.getElementById("firStateButton");
  button.innerText = firEnabled ? "FIR ACTIVO" : "BYPASS";
  button.classList.toggle("on", firEnabled);
}
function toggleFirState() { setFirState(!firEnabled); }
function closeFir() { document.getElementById("firModal").classList.remove("open"); }
async function uploadFirFile() {
  const input = document.getElementById("firFileInput");
  const file = input.files[0];
  const message = document.getElementById("firMessage");
  if (!file) {
    message.innerText = "Selecciona un archivo .wav para subir.";
    return;
  }
  if (!file.name.toLowerCase().endsWith(".wav")) {
    message.innerText = "Solo se permiten archivos .wav.";
    return;
  }

  const button = document.getElementById("firUploadButton");
  button.disabled = true;
  message.innerText = "Subiendo archivo...";
  try {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch("/api/fir/files", {method:"POST", body:formData});
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo subir el archivo");
    const filesResponse = await fetch("/api/fir/files");
    const filesData = await filesResponse.json();
    if (!filesResponse.ok || !filesData.ok) throw new Error(filesData.error || "No se pudo actualizar la lista de WAV");
    renderFirFiles(filesData.files, data.filename);
    input.value = "";
    message.innerText = "Archivo subido correctamente.";
  } catch (error) {
    message.innerText = error.message;
  } finally {
    button.disabled = false;
  }
}
async function saveFir() {
  const message = document.getElementById("firMessage");
  const filename = document.getElementById("firFileSelect").value;
  if (firEnabled && !filename) {
    message.innerText = "Selecciona un archivo WAV antes de activar FIR.";
    return;
  }

  const button = document.getElementById("firApplyButton");
  button.disabled = true;
  message.innerText = "Aplicando configuración en CamillaDSP...";
  try {
    const response = await fetch("/api/fir/" + activeFirCh, {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({enabled:firEnabled, filename})
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo aplicar el filtro FIR");
    closeFir();
    updateAll();
  } catch (error) {
    message.innerText = error.message;
    button.disabled = false;
  }
}

function drawPeqCurve() {
  const cv = document.getElementById("peqCanvas"); if (!cv) return;
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height, pH = H - 18, zY = peqDbToY(0, pH);
  ctx.clearRect(0, 0, W, H); ctx.lineWidth = 1; ctx.font = "11px sans-serif";
  [32,64,125,250,500,1000,2000,4000,8000,16000].forEach(f => {
    const x = peqFreqToX(f, W); ctx.strokeStyle = "#252830"; ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,pH); ctx.stroke();
    ctx.fillStyle = "#7c8496"; ctx.fillText(f>=1000?(f/1000)+"k":f, x-8, H-5);
  });
  [-24,-18,-12,-6,-3,0,3,6,9,12].forEach(db => {
    const y = peqDbToY(db, pH); ctx.strokeStyle = db===0?"#4b5262":"#22252d"; ctx.beginPath(); ctx.moveTo(34,y); ctx.lineTo(W,y); ctx.stroke();
    ctx.fillStyle = db===0?"#cbd5e1":"#6b7280"; ctx.fillText((db>0?"+":"")+db+"dB", 3, y+3);
  });
  if (peqBands[selectedPeqIdx] && peqBands[selectedPeqIdx].enabled !== false) {
    const sb = peqBands[selectedPeqIdx], sc = bandColors[selectedPeqIdx % bandColors.length];
    ctx.beginPath(); ctx.moveTo(34, zY);
    for (let px = 34; px <= W; px += 3) ctx.lineTo(px, Math.max(2, Math.min(pH-2, peqDbToY(bandGainAt(sb, peqXToFreq(px, W)), pH))));
    ctx.lineTo(W, zY); ctx.closePath(); ctx.fillStyle = sc + "28"; ctx.fill();
  }
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.6; ctx.beginPath();
  for (let px = 34; px <= W; px += 2) {
    const f = peqXToFreq(px, W); let tot = 0; peqBands.forEach(b => tot += bandGainAt(b, f));
    const y = Math.max(3, Math.min(pH-3, peqDbToY(tot, pH)));
    if (px === 34) ctx.moveTo(px, y); else ctx.lineTo(px, y);
  }
  ctx.stroke();
  peqBands.forEach((b, i) => {
    const c = bandColors[i % bandColors.length], nx = Math.max(40, Math.min(W-10, peqFreqToX(b.freq, W))), ny = Math.max(10, Math.min(pH-10, peqDbToY((b.type==="Lowpass"||b.type==="Highpass")?0:b.gain, pH))), sel = i === selectedPeqIdx;
    if (sel) { ctx.beginPath(); ctx.arc(nx, ny, 12, 0, Math.PI*2); ctx.fillStyle = c + "44"; ctx.fill(); }
    ctx.beginPath(); ctx.arc(nx, ny, sel?7:5.5, 0, Math.PI*2); ctx.fillStyle = b.enabled===false?"#475569":c; ctx.fill();
    ctx.lineWidth = sel?2.2:1.4; ctx.strokeStyle = sel?"#ffffff":"#111827"; ctx.stroke();
  });
}
const gCanvas = document.getElementById("gonio"), gCtx = gCanvas.getContext("2d");
const rtaCanvas = document.getElementById("rtaCanvas"), rtaCtx = rtaCanvas ? rtaCanvas.getContext("2d") : null;
let rtaBars = new Array(24).fill(4);

function drawScopeAndRta(rmsL, rmsR, pbRms) {
  const isRetro = document.body.classList.contains("retro");
  const traceColor = isRetro ? "#ffb84d" : "#00ff66";
  const gridColor = isRetro ? "rgba(255,184,77,0.18)" : "rgba(0,255,102,0.18)";
  const bgFade = isRetro ? "rgba(18,12,5,0.26)" : "rgba(3,10,5,0.25)";

  // 1. Goniometro estereo L/R
  gCtx.fillStyle = bgFade;
  gCtx.fillRect(0, 0, 250, 250);
  gCtx.strokeStyle = gridColor;
  gCtx.lineWidth = 1;
  gCtx.beginPath();
  gCtx.moveTo(125, 10); gCtx.lineTo(125, 240);
  gCtx.moveTo(10, 125); gCtx.lineTo(240, 125);
  gCtx.moveTo(42, 42); gCtx.lineTo(208, 208);
  gCtx.moveTo(208, 42); gCtx.lineTo(42, 208);
  gCtx.stroke();

  const ampL = Math.max(0.06, Math.min(1, (rmsL + 60) / 60));
  const ampR = Math.max(0.06, Math.min(1, ((rmsR ?? rmsL) + 60) / 60));
  const avgAmp = (ampL + ampR) * 0.5;
  const spread = Math.min(1, Math.abs(ampL - ampR) * 2.2 + 0.18);

  gCtx.strokeStyle = traceColor;
  gCtx.lineWidth = 2;
  gCtx.beginPath();
  for (let i = 0; i < 64; i++) {
    phaseAngle += 0.14;
    const mid = Math.sin(phaseAngle * 1.2) * Math.cos(phaseAngle * 0.65) * (96 * avgAmp);
    const side = Math.cos(phaseAngle * 1.45) * Math.sin(phaseAngle * 0.85) * (88 * avgAmp * spread);
    const x = 125 + side;
    const y = 125 - mid;
    if (i === 0) gCtx.moveTo(x, y); else gCtx.lineTo(x, y);
  }
  gCtx.stroke();

  // 2. Correlacion de fase
  const corr = avgAmp < 0.08 ? 1.0 : Math.max(-0.2, Math.min(1.0, 1.0 - Math.abs(ampL - ampR) * 1.4));
  const pm = document.getElementById("phase-marker");
  const pv = document.getElementById("phase-val");
  if (pm) pm.style.left = (((corr + 1) / 2) * 100).toFixed(1) + "%";
  if (pv) pv.innerText = (corr >= 0 ? "+" : "") + corr.toFixed(2);

  // 3. Espectro RTA 24 bandas alimentado por energia de vias (Graves / Medios / Agudos)
  if (rtaCtx && rtaCanvas) {
    const W = rtaCanvas.width, H = rtaCanvas.height;
    rtaCtx.clearRect(0, 0, W, H);
    const outputEnergy = Math.max(0, (activePlaybackDb(pbRms) + 60) / 60);

    const barW = (W - 16) / 24;
    for (let i = 0; i < 24; i++) {
      const shape = 0.65 + 0.35 * Math.sin(phaseAngle * (0.4 + i * 0.13) + i);
      const targetH = Math.max(4, Math.min(H - 12, outputEnergy * shape * (H - 10)));
      rtaBars[i] = targetH > rtaBars[i] ? targetH : rtaBars[i] * 0.84 + targetH * 0.16;

      const x = 8 + i * barW;
      const y = H - rtaBars[i] - 4;
      rtaCtx.fillStyle = isRetro ? "rgba(255, 184, 77, 0.85)" : "rgba(0, 230, 118, 0.85)";
      rtaCtx.fillRect(x + 1, y, Math.max(2, barW - 3), rtaBars[i]);
    }
  }
}

function drawAnalogVU(canvasId, label, dbVal, stateObj) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 240;
  const cssH = canvas.clientHeight || 156;
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.scale(dpr, dpr);
  const W = cssW, H = cssH;

  // Balistica analogica Luxman (ataque 300ms + inercia amortiguada + caida suave)
  const now = performance.now();
  const elapsed = stateObj.lastTime ? Math.min((now - stateObj.lastTime) / 1000, 0.08) : 1 / 60;
  const rawDb = Number(dbVal);
  // Calibracion Hi-Fi: -12 dBFS = 0 VU para que baile en la zona musical (-7 a +2 dB)
  const calibratedDb = Number.isFinite(rawDb) ? rawDb + 12.0 : -20;
  const targetDb = Math.max(-20, Math.min(3.5, calibratedDb));
  const currentDb = Number.isFinite(stateObj.needleDb) ? stateObj.needleDb : -20;
  stateObj.vel = Number.isFinite(stateObj.vel) ? stateObj.vel : 0;

  const stiffness = targetDb > currentDb ? 135 : 42;
  const damping = targetDb > currentDb ? 16.5 : 11.5;
  const accel = (targetDb - currentDb) * stiffness - stateObj.vel * damping;
  stateObj.vel += accel * elapsed;
  stateObj.needleDb = Math.max(-20.4, Math.min(3.6, currentDb + stateObj.vel * elapsed));
  if (targetDb > 0.2) stateObj.peakHold = now;
  stateObj.lastTime = now;

  ctx.clearRect(0, 0, W, H);

  // 1. Bisel exterior aluminio cepillado Luxman
  const bezel = ctx.createLinearGradient(0, 0, 0, H);
  bezel.addColorStop(0, "#e5e2dc");
  bezel.addColorStop(0.5, "#b8b3a8");
  bezel.addColorStop(1, "#7c776d");
  ctx.fillStyle = bezel;
  ctx.fillRect(0, 0, W, H);

  // Tornillos esquineros de chasis
  [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]].forEach(([sx, sy]) => {
    ctx.beginPath();
    ctx.arc(sx, sy, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = "#56524b";
    ctx.fill();
    ctx.strokeStyle = "#2d2a26";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(sx - 1.6, sy - 1.2);
    ctx.lineTo(sx + 1.6, sy + 1.2);
    ctx.stroke();
  });

  // 2. Ventana interna y fondo marfil/ambar iluminado por lampara calida
  const pad = 11;
  const iw = W - pad * 2, ih = H - pad * 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, iw, ih, 5);
  ctx.clip();

  const lamp = ctx.createRadialGradient(W * 0.5, H * 0.22, 8, W * 0.5, H * 0.52, W * 0.65);
  lamp.addColorStop(0, "#fff9e2");
  lamp.addColorStop(0.55, "#f6dd95");
  lamp.addColorStop(0.88, "#dfb352");
  lamp.addColorStop(1, "#b48228");
  ctx.fillStyle = lamp;
  ctx.fillRect(pad, pad, iw, ih);

  // Sombra interior del marco profundo
  ctx.strokeStyle = "rgba(38, 22, 5, 0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(pad, pad, iw, ih);

  // 3. Geometria de arco y escala logaritmica Luxman (-20 a +3 dB)
  const cx = W / 2;
  const cy = H * 0.94;
  const radius = Math.min(W * 0.44, H * 0.72);
  const scale = [
    [-20, -142], [-15, -128], [-10, -112], [-7, -98],
    [-5, -86], [-3, -73], [-1, -61], [0, -54],
    [1, -46], [2, -39], [3, -32]
  ];
  const angleForDb = value => {
    const db = Math.max(-20.4, Math.min(3.6, value));
    for (let i = 1; i < scale.length; i++) {
      if (db <= scale[i][0]) {
        const [d0, a0] = scale[i - 1];
        const [d1, a1] = scale[i];
        return (a0 + ((db - d0) / (d1 - d0)) * (a1 - a0)) * Math.PI / 180;
      }
    }
    return scale[scale.length - 1][1] * Math.PI / 180;
  };

  // Arco principal negro (-20 a 0 dB) y arco rojo (0 a +3 dB)
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.arc(cx, cy, radius, angleForDb(-20), angleForDb(0));
  ctx.strokeStyle = "#1c1610";
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius + 0.6, angleForDb(0), angleForDb(3));
  ctx.strokeStyle = "#c91e1e";
  ctx.lineWidth = 3.6;
  ctx.stroke();

  // Arco secundario fino inferior
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 5, angleForDb(-20), angleForDb(0));
  ctx.strokeStyle = "rgba(28, 22, 16, 0.45)";
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Marcas y numeros
  const majorMarks = [-20, -10, -7, -5, -3, -1, 0, 1, 2, 3];
  const minorMarks = [-15, -12, -8, -6, -4, -2, 0.5, 1.5, 2.5];

  minorMarks.forEach(m => {
    const a = angleForDb(m);
    const isRed = m > 0;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (radius - 4), cy + Math.sin(a) * (radius - 4));
    ctx.lineTo(cx + Math.cos(a) * (radius + 3), cy + Math.sin(a) * (radius + 3));
    ctx.strokeStyle = isRed ? "#c91e1e" : "#2b2116";
    ctx.lineWidth = 1;
    ctx.stroke();
  });

  ctx.font = "700 9.5px 'Segoe UI', Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  majorMarks.forEach(m => {
    const a = angleForDb(m);
    const isRed = m > 0;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (radius - 5), cy + Math.sin(a) * (radius - 5));
    ctx.lineTo(cx + Math.cos(a) * (radius + 6), cy + Math.sin(a) * (radius + 6));
    ctx.strokeStyle = isRed ? "#c91e1e" : "#1a140e";
    ctx.lineWidth = m === 0 ? 2.2 : 1.5;
    ctx.stroke();

    const tx = cx + Math.cos(a) * (radius + 15);
    const ty = cy + Math.sin(a) * (radius + 15);
    ctx.fillStyle = isRed ? "#c91e1e" : "#1a140e";
    const txt = m > 0 ? `+${m}` : `${m}`;
    ctx.fillText(txt, tx, ty);
  });

  // Serigrafia Luxman en el dial
  ctx.fillStyle = "#2b2013";
  ctx.font = "700 8px 'Georgia', serif";
  ctx.fillText("LUXMAN", cx, cy - radius * 0.54);
  ctx.font = "600 7px 'Segoe UI', sans-serif";
  ctx.fillStyle = "rgba(43, 32, 19, 0.78)";
  ctx.fillText(`dB   •   ${label}`, cx, cy - radius * 0.36);

  // LED PEAK (+0 dB) en esquina superior derecha
  const peakActive = stateObj.peakHold && (now - stateObj.peakHold) < 260;
  const ledX = W - pad - 14, ledY = pad + 13;
  ctx.beginPath();
  ctx.arc(ledX, ledY, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = peakActive ? "#ff2a1f" : "#5a1d19";
  ctx.fill();
  if (peakActive) {
    ctx.beginPath();
    ctx.arc(ledX, ledY, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 42, 31, 0.38)";
    ctx.fill();
  }
  ctx.fillStyle = "#3a2915";
  ctx.font = "700 6.5px sans-serif";
  ctx.fillText("PEAK", ledX, ledY + 8);

  // 4. Aguja Luxman rojo bermellon con sombra proyectada 3D
  const nAngle = angleForDb(stateObj.needleDb);
  const tipR = radius + 4;
  const tailR = 10;

  // Sombra de la aguja sobre el papel
  ctx.save();
  ctx.translate(2.5, 3.5);
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(nAngle) * tailR, cy - Math.sin(nAngle) * tailR);
  ctx.lineTo(cx + Math.cos(nAngle) * tipR, cy + Math.sin(nAngle) * tipR);
  ctx.strokeStyle = "rgba(35, 20, 5, 0.28)";
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();

  // Aguja principal
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(nAngle) * tailR, cy - Math.sin(nAngle) * tailR);
  ctx.lineTo(cx + Math.cos(nAngle) * tipR, cy + Math.sin(nAngle) * tipR);
  ctx.strokeStyle = "#d92b1c";
  ctx.lineWidth = 1.9;
  ctx.lineCap = "round";
  ctx.stroke();

  // Cubierta inferior del pivote (estilo semicilindro negro Luxman)
  ctx.beginPath();
  ctx.arc(cx, cy, 15, Math.PI, 0);
  ctx.fillStyle = "#181410";
  ctx.fill();
  ctx.strokeStyle = "#8c8273";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Reflejo sutil de cristal superior
  const glass = ctx.createLinearGradient(0, pad, 0, pad + ih * 0.42);
  glass.addColorStop(0, "rgba(255, 255, 255, 0.28)");
  glass.addColorStop(1, "rgba(255, 255, 255, 0.0)");
  ctx.fillStyle = glass;
  ctx.fillRect(pad, pad, iw, ih * 0.42);

  ctx.restore();
  ctx.restore();
}


let vuSensMode = "auto";
let vuAutoBoost = 14.0;

function setVuSens(mode) {
  vuSensMode = mode;
  [0, 12, 20, "auto"].forEach(m => {
    const b = document.getElementById("vusens-" + m);
    if (b) b.classList.toggle("on", m === mode);
  });
}

function applyVuSens(rawDb) {
  if (rawDb <= -80) return -60;
  if (vuSensMode === "auto") {
    // Ajuste automatico suave para mantener la aguja en la zona musical (-7 a -1 dB)
    const targetPeak = -3.0;
    const needed = Math.max(0, Math.min(34, targetPeak - rawDb));
    vuAutoBoost = needed > vuAutoBoost ? vuAutoBoost * 0.85 + needed * 0.15 : vuAutoBoost * 0.985 + needed * 0.015;
    return rawDb + vuAutoBoost;
  }
  return rawDb + Number(vuSensMode || 0);
}

function updateAnalogVULevels(left, right) {
  vuInputLevels = [applyVuSens(left), applyVuSens(right)];
  if (document.body.classList.contains("retro")) startAnalogVuAnimation();
}
function startAnalogVuAnimation() {
  if (vuAnimationFrame === null && document.body.classList.contains("retro")) {
    vuAnimationFrame = requestAnimationFrame(animateAnalogVus);
  }
}
function animateAnalogVus() {
  vuAnimationFrame = null;
  if (!document.body.classList.contains("retro")) return;
  drawAnalogVU("vuL", "CANAL L", vuInputLevels[0], vuNeedleStates.L);
  drawAnalogVU("vuR", "CANAL R", vuInputLevels[1], vuNeedleStates.R);
  vuAnimationFrame = requestAnimationFrame(animateAnalogVus);
}

async function syncStrips(stripsData = null) {
  if (!topologyLoaded) return;
  buildStrips();buildAlignBoard(); if(typeof syncDelayRefOptions==='function') syncDelayRefOptions();
  let ds = stripsData;
  if (!ds) {
    const rs = await fetch("/api/strips");
    ds = await rs.json();
  }
  if (!ds.ok) return;
  stripCache = Object.fromEntries(ds.outputs.map(output => [output.ch, output]));
  ds.inputs.forEach((v, i) => {
    const label = document.getElementById("in-rms-" + i);
    const bar = document.getElementById("in-bar-" + i);
    const db = Math.max(-60, v);
    if (label) label.innerText = db.toFixed(1);
    if (bar) bar.style.height = Math.max(4, ((db + 60) / 60) * 100) + "%";
  });
  ds.outputs.forEach(o => {
    stripCache[o.ch] = o;
    const input0 = document.getElementById("st-in0-" + o.ch);
    const input1 = document.getElementById("st-in1-" + o.ch);
    const delay = document.getElementById("st-del-" + o.ch);
    const gain = document.getElementById("st-gain-" + o.ch);
    const inverted = document.getElementById("st-inv-" + o.ch);
    const mute = document.getElementById("st-mut-" + o.ch);
    const fir = document.getElementById("st-fir-" + o.ch);
    const rms = document.getElementById("st-rms-" + o.ch);
    const bar = document.getElementById("st-bar-" + o.ch);
    const inputChannels = Array.isArray(o.in_chs) ? o.in_chs : [o.in_ch];
    if (input0) input0.classList.toggle("on", inputChannels.includes(0));
    if (input1) input1.classList.toggle("on", inputChannels.includes(1));
    if (delay) delay.innerText = o.delay.toFixed(2);
    if (gain) gain.innerText = o.gain.toFixed(1);
    if (inverted) inverted.classList.toggle("inv", o.inverted);
    const range = document.getElementById("al-rng-" + o.ch);
    if (range && document.activeElement !== range) range.value = o.delay;
    previewAlign(o.ch, o.delay);
    const alignInvert = document.getElementById("al-inv-" + o.ch);
    if (alignInvert) {
      alignInvert.classList.toggle("inv", o.inverted);
      alignInvert.innerText = o.inverted ? "180° INV" : "0° NORM";
    }
    if (mute) mute.classList.toggle("mut", Boolean(o.mute));
    if (fir) fir.classList.toggle("on", o.fir_active);
    const db = Math.max(-60, o.rms);
    if (rms) rms.innerText = db.toFixed(1);
    if (bar) bar.style.height = Math.max(4, ((db + 60) / 60) * 100) + "%";
  });
}

async function updateAll() {
  if (topologyLoaded) {
    buildStrips();buildAlignBoard(); if(typeof syncDelayRefOptions==='function') syncDelayRefOptions();
  }
  try {
    const r = await fetch("/api/status"), d = await r.json();
    if (d.ok) {
      document.getElementById("telemetry").innerText = `DSP: ${d.state} | ${topologyProfileLabel()} | ${d.rate/1000}kHz | CPU: ${d.load}% | ${d.temp}C`;
      currentVol = d.volume; document.getElementById("vol-val").innerText = d.volume.toFixed(1) + " dB";
      const mBtn = document.getElementById("main-mute"); mBtn.classList.toggle("muted", d.mute); mBtn.innerText = d.mute ? "MUTE ON" : "SONIDO";
      d.pb_rms.forEach((db, i) => { const b = document.getElementById("m" + i); if (b) { const sDb = (typeof applyVuSens === "function") ? applyVuSens(db) : db; b.style.height = (db <= -65 ? 0 : Math.max(0, Math.min(100, ((sDb + 60) / 60) * 100))) + "%"; } });
      drawScopeAndRta(d.cap_rms[0], d.cap_rms[1], d.pb_rms); if(typeof drawStudioRta==='function') drawStudioRta(d.pb_rms); if (Array.isArray(d.pb_rms) && monProSource === 'dsp') {
    const lE = d.pb_rms.length >= 2 ? Math.max(0.02, (Math.max(d.pb_rms[0], d.pb_rms[1]) + 60) / 60) : 0.02;
    const mE = d.pb_rms.length >= 4 ? Math.max(0.02, (Math.max(d.pb_rms[2], d.pb_rms[3]) + 60) / 60) : 0.02;
    const hE = d.pb_rms.length >= 6 ? Math.max(0.02, (Math.max(d.pb_rms[4], d.pb_rms[5]) + 60) / 60) : 0.02;
    for (let idx = 0; idx < 30; idx++) {
      const base = idx < 9 ? lE : (idx < 21 ? mE : hE);
      const mod = 0.62 + 0.38 * Math.sin(phaseAngle * (0.35 + idx * 0.11) + idx * 0.7);
      const tSeg = Math.max(0.5, Math.min(32, base * mod * 32));
      studioRtaLevels[idx] = tSeg > studioRtaLevels[idx] ? tSeg : studioRtaLevels[idx] * 0.84 + tSeg * 0.16;
      studioRtaPeaks[idx] = studioRtaLevels[idx] > studioRtaPeaks[idx] ? studioRtaLevels[idx] : Math.max(0.5, studioRtaPeaks[idx] - 0.12);
    }
  }
  if (typeof updateMonPro === 'function' && monProSource === 'dsp') updateMonPro(d.pb_rms, d.cap_rms); if (typeof drawDynamicsCharts === 'function') drawDynamicsCharts(Math.max(d.cap_rms[0], d.cap_rms[1])); if (typeof drawDynamicsCharts === 'function') drawDynamicsCharts(Math.max(d.cap_rms[0], d.cap_rms[1])); if (typeof drawDynamicsCharts === 'function') drawDynamicsCharts(Math.max(d.cap_rms[0], d.cap_rms[1]));
      updateAnalogVULevels(d.cap_rms[0], d.cap_rms[1]); updateSignalPathBadge(d);
      if (d.media) {
        document.getElementById("track-title").innerText = d.media.title;
        document.getElementById("track-artist").innerText = d.media.artist;
        document.getElementById("track-album").innerText = d.media.album;
        document.getElementById("track-credits").innerText = d.media.credits;
        const img = document.getElementById("album-img");
        if (d.media.image_url) { img.src = d.media.image_url; img.style.display = "block"; }
        fetchAlbumReview(d.media.artist || "", d.media.album || "", d.media.title || "");
      }
    }
    await syncStrips();
  } catch (e) {}
}

async function changeVol(d) { await fetch("/api/volume", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({volume: currentVol + d})}); updateAll(); }
async function toggleMute() { await fetch("/api/mute", {method:"POST"}); updateAll(); }
async function setStrip(ch, param, val) {
  const response = await fetch("/api/strip_set", {
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({ch, param, val})
  });
  const data = await response.json();
  if (response.ok && data.ok) await syncStrips();
}
function stepStrip(ch, param, delta) { setStrip(ch, param, (stripCache[ch] ? stripCache[ch][param] : 0) + delta); }

let statusBusy = false;
async function fastTelemetryTick() {
  if (statusBusy) return;
  statusBusy = true;
  try {
    const r = await fetch("/api/status"), d = await r.json();
    if (d.ok) {
      document.getElementById("telemetry").innerText = `DSP: ${d.state} | ${topologyProfileLabel()} | ${d.rate/1000}kHz | CPU: ${d.load}% | ${d.temp}C`;
      currentVol = d.volume; document.getElementById("vol-val").innerText = d.volume.toFixed(1) + " dB";
      const mb = document.getElementById("main-mute"); if (mb) { mb.innerText = d.mute ? "MUTE ON" : "SONIDO"; mb.classList.toggle("muted", d.mute); }
      updateAnalogVULevels(d.cap_rms[0], d.cap_rms[1]);
      for (let i = 0; i < stripNames.length; i++) {
        const el = document.getElementById("m" + i);
        if (d.pb_rms[i] !== undefined) {
          const rawDb = d.pb_rms[i];
          const sDb = (typeof applyVuSens === "function") ? applyVuSens(rawDb) : rawDb;
          if (el) el.style.height = (rawDb <= -65 ? 0 : Math.max(0, Math.min(100, ((sDb + 60) / 60) * 100))) + "%";
          const stripRms = document.getElementById("st-rms-" + i);
          const stripBar = document.getElementById("st-bar-" + i);
          const db = Math.max(-60, rawDb);
          if (stripRms) stripRms.innerText = db.toFixed(1);
          if (stripBar) stripBar.style.height = Math.max(4, ((db + 60) / 60) * 100) + "%";
        }
      }
      drawScopeAndRta(d.cap_rms[0], d.cap_rms[1], d.pb_rms);
      if (typeof drawStudioRta === 'function') drawStudioRta(d.pb_rms);
      if (Array.isArray(d.pb_rms) && monProSource === 'dsp') {
        const lE = d.pb_rms.length >= 2 ? Math.max(0.02, (Math.max(d.pb_rms[0], d.pb_rms[1]) + 60) / 60) : 0.02;
        const mE = d.pb_rms.length >= 4 ? Math.max(0.02, (Math.max(d.pb_rms[2], d.pb_rms[3]) + 60) / 60) : 0.02;
        const hE = d.pb_rms.length >= 6 ? Math.max(0.02, (Math.max(d.pb_rms[4], d.pb_rms[5]) + 60) / 60) : 0.02;
        for (let idx = 0; idx < 30; idx++) {
          const base = idx < 9 ? lE : (idx < 21 ? mE : hE);
          const mod = 0.62 + 0.38 * Math.sin(phaseAngle * (0.35 + idx * 0.11) + idx * 0.7);
          const tSeg = Math.max(0.5, Math.min(32, base * mod * 32));
          studioRtaLevels[idx] = tSeg > studioRtaLevels[idx] ? tSeg : studioRtaLevels[idx] * 0.78 + tSeg * 0.22;
          studioRtaPeaks[idx] = studioRtaLevels[idx] > studioRtaPeaks[idx] ? studioRtaLevels[idx] : Math.max(0.5, studioRtaPeaks[idx] - 0.16);
        }
      }
      if (typeof updateMonPro === 'function' && monProSource === 'dsp') updateMonPro(d.pb_rms, d.cap_rms); if (typeof drawDynamicsCharts === 'function') drawDynamicsCharts(Math.max(d.cap_rms[0], d.cap_rms[1])); if (typeof drawDynamicsCharts === 'function') drawDynamicsCharts(Math.max(d.cap_rms[0], d.cap_rms[1])); if (typeof drawDynamicsCharts === 'function') drawDynamicsCharts(Math.max(d.cap_rms[0], d.cap_rms[1]));
    }
  } catch (e) {} finally {
    statusBusy = false;
  }
}
setInterval(fastTelemetryTick, 65);
setInterval(updateAll, 850);

async function loadFirProfile() {
  try {
    const r = await fetch("/api/fir/profile");
    const d = await r.json();
    if (d.ok) {
      document.querySelectorAll(".fir-prof-btn").forEach(b => b.classList.remove("active"));
      if (d.profile) {
        const btn = document.getElementById("prof-" + d.profile);
        if (btn) btn.classList.add("active");
        const msg = document.getElementById("fir-prof-msg");
        if (msg) msg.innerText = "Activo: " + d.filename;
      }
    }
  } catch (e) {}
}

async function setFirProfile(prof) {
  const msg = document.getElementById("fir-prof-msg");
  const currentBtn = document.getElementById("prof-" + prof);
  const nextProf = (currentBtn && currentBtn.classList.contains("active")) ? "off" : prof;
  if (msg) msg.innerText = nextProf === "off" ? "Liberando filtro FIR..." : "Cargando filtro FIR...";
  try {
    const r = await fetch("/api/fir/profile", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({profile: nextProf})
    });
    const d = await r.json();
    if (d.ok) {
      document.querySelectorAll(".fir-prof-btn").forEach(b => b.classList.remove("active"));
      if (d.profile) {
        const btn = document.getElementById("prof-" + d.profile);
        if (btn) btn.classList.add("active");
        if (msg) msg.innerText = "Activo: " + d.filename;
      } else if (msg) {
        msg.innerText = "Bypass FIR (sin filtro activo)";
      }
      updateAll();
    } else if (msg) {
      msg.innerText = "Error: " + (d.error || "No se pudo aplicar");
    }
  } catch (e) {
    if (msg) msg.innerText = "Error de conexion con DSP";
  }
}

function buildAlignBoard(){
  const w=document.getElementById("align-list");if(!w||w.innerHTML!=="")return;let h="";
  for(let c=0;c<stripNames.length;c++)h+=`<div class="align-row"><strong style="font-size:0.82rem;">${stripNames[c]}</strong><input type="range" id="al-rng-${c}" min="0" max="15" step="0.05" value="0" oninput="previewAlign(${c},this.value)" onchange="setStrip(${c},'delay',parseFloat(this.value))"><div class="s-val"><button onclick="stepStrip(${c},'delay',-0.05)">-</button><span id="al-val-${c}">0.00 ms (0.0 cm)</span><button onclick="stepStrip(${c},'delay',0.05)">+</button></div><button class="s-btn" id="al-inv-${c}" onclick="setStrip(${c},'inverted',0)">0° NORM</button></div>`;
  w.innerHTML=h;
}
function previewAlign(c,v){const m=Math.max(0,parseFloat(v)||0),e=document.getElementById("al-val-"+c);if(e)e.innerText=`${m.toFixed(2)} ms (${(m*34.3).toFixed(1)} cm)`;}
async function loadPresets(){
  const g=document.getElementById("presets-grid");if(!g)return;
  const r=await fetch("/api/presets"),d=await r.json(),meta=(d.ok&&d.presets)?d.presets:{};let h="";
  ["A","B","C","D"].forEach(s=>{const i=meta[s];h+=`<div class="preset-slot"><div style="font-weight:bold;font-size:0.84rem;">${s} • ${i?i.name:"Memoria "+s}</div><div style="font-size:0.7rem;color:var(--muted);">${i&&i.saved_at?"Guardado: "+i.saved_at:"Vacia"}</div><div class="preset-slot-actions"><button class="s-btn on" onclick="loadSystemPreset('${s}')">CARGAR</button><button class="s-btn" onclick="saveSystemPreset('${s}')">GUARDAR</button></div></div>`;});
  g.innerHTML=h;
}
async function saveSystemPreset(slot){
  const name=prompt(`Nombre Memoria ${slot}:`,`Ajuste ${slot}`);if(name===null)return;
  const r=await fetch("/api/presets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"save",slot,name})}),d=await r.json();
  document.getElementById("yaml-save-msg").innerText=d.ok?`Memoria ${slot} guardada.`:`Error: ${d.error}`;loadPresets();
}
async function loadSystemPreset(slot){
  const r=await fetch("/api/presets",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"load",slot})}),d=await r.json();
  document.getElementById("yaml-save-msg").innerText=d.ok?`Memoria ${slot} (${d.name}) aplicada.`:`Error: ${d.error}`;if(d.ok){updateAll();loadFirProfile();}
}
async function savePermanentYaml(){
  const m=document.getElementById("yaml-save-msg");m.innerText="Guardando YAML...";
  const r=await fetch("/api/save_yaml",{method:"POST"}),d=await r.json();
  m.innerText=d.ok?"Guardado permanente en active_config.yml.":`Error: ${d.error}`;
}

async function saveActiveYaml(){
  const message=document.getElementById("active-yaml-msg");
  message.innerText="Validando y guardando configuración activa...";
  try{
    const response=await fetch("/api/save_active_yaml",{method:"POST"});
    const data=await response.json();
    if(!response.ok||!data.ok)throw new Error(data.error||"No se pudo guardar el YAML activo");
    message.innerText="Configuración activa validada y guardada en active_config.yml.";
    message.style.color="#4ade80";
  }catch(error){
    message.innerText=`Error: ${error.message}`;
    message.style.color="#ef4444";
  }
}

async function loadSysHealth(){
  const message=document.getElementById("sys-health-msg");
  try{
    const response=await fetch("/api/sys_health");
    const data=await response.json();
    if(!response.ok||!data.ok)throw new Error(data.error||"No se pudo consultar la salud del sistema");
    const paint=(id,text,alert)=>{const node=document.getElementById(id);node.innerText=text;node.style.color=alert?"#ef4444":"#4ade80";};
    paint("sys-health-temp",`${data.temperature_c.toFixed(1)} °C`,data.temperature_c>=75);
    paint("sys-health-ram",`${data.ram_used_mb.toFixed(0)} / ${data.ram_total_mb.toFixed(0)} MB (${data.ram_percent.toFixed(1)}%)`,data.ram_percent>=80);
    paint("sys-health-swap",`${data.swap_used_mb.toFixed(0)} / ${data.swap_total_mb.toFixed(0)} MB (${data.swap_percent.toFixed(1)}%)`,data.swap_percent>=20);
    paint("sys-health-load",data.load1.toFixed(2),data.load1>=3.0);
    paint("sys-health-throttled",data.throttled===null?"No disponible":`${data.throttled?"Activo":"No"}${data.throttled_value?` (${data.throttled_value})`:""}`,data.throttled!==false);
    message.innerText=data.throttled_error?`Error de vcgencmd: ${data.throttled_error}`:"";
    message.style.color=data.throttled_error?"#ef4444":"var(--muted)";
  }catch(error){
    message.innerText=`Error: ${error.message}`;
    message.style.color="#ef4444";
  }
}

async function loadKioskStatus(){
  const stateNode=document.getElementById("kiosk-state"),message=document.getElementById("kiosk-msg");
  try{
    const response=await fetch("/api/kiosk");
    const data=await response.json();
    if(!response.ok||!data.ok)throw new Error(data.error||"No se pudo consultar hdmi-kiosk.service");
    stateNode.innerText=data.state;
    stateNode.style.color=data.active?"#4ade80":data.state==="failed"?"#ef4444":"var(--muted)";
    message.innerText="";
  }catch(error){
    stateNode.innerText="Error";
    stateNode.style.color="#ef4444";
    message.innerText=error.message;
  }
}

async function setKioskState(action){
  const message=document.getElementById("kiosk-msg");
  message.innerText=action==="start"?"Iniciando pantalla HDMI...":"Parando pantalla HDMI...";
  try{
    const response=await fetch("/api/kiosk",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action})});
    const data=await response.json();
    if(!response.ok||!data.ok)throw new Error(data.error||"No se pudo cambiar el estado de la pantalla HDMI");
    const stateNode=document.getElementById("kiosk-state");
    stateNode.innerText=data.state;
    stateNode.style.color=data.active?"#4ade80":data.state==="failed"?"#ef4444":"var(--muted)";
    message.innerText=data.active?"Pantalla HDMI activa.":"Pantalla HDMI parada.";
  }catch(error){
    message.innerText=`Error: ${error.message}`;
    message.style.color="#ef4444";
  }
}

const isoFreqs31 = [25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000];
let studioRtaLevels = new Array(30).fill(4), studioRtaPeaks = new Array(30).fill(4);
let studioActiveCh = 0, studioAllBands = {0:[],1:[],2:[],3:[],4:[],5:[]}, studioSelBand = 0, studioDragIdx = -1, studioBound = false;

function studioFreqToX(f, W) { return 42 + (Math.log10(Math.max(25, Math.min(20000, f)) / 25) / Math.log10(800)) * (W - 56); }
function studioXToFreq(x, W) { return Math.round(25 * Math.pow(800, Math.max(0, Math.min(1, (x - 42) / (W - 56))))); }
function studioDbToY(db, H) { return ((14 - Math.max(-14, Math.min(14, db))) / 28) * (H - 20); }
function studioYToDb(y, H) { return Math.round((14 - Math.max(0, Math.min(1, y / (H - 20))) * 28) * 10) / 10; }

async function initRtaEqTab() {
  const tabs = document.getElementById("studio-ch-tabs");
  const channels = studioOutputChannels();
  if (!channels.length) {
    if (tabs) tabs.innerHTML = "";
    studioAllBands = {};
    return;
  }
  if (!channels.includes(studioActiveCh)) studioActiveCh = channels[0];
  if (tabs) tabs.innerHTML = channels.map(ch => `<button class="tab-btn ${ch===studioActiveCh?'active':''}" id="st-tab-${ch}" onclick="selectStudioCh(${ch})">${outputNameForChannel(ch)}</button>`).join("");
  studioAllBands = {};
  await Promise.all(channels.map(async ch => {
    try {
      const response = await fetch("/api/peq/" + ch), data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo cargar el PEQ");
      studioAllBands[ch] = normalizePeqBands(data.bands);
    } catch (error) {
      studioAllBands[ch] = [];
      console.error(`No se pudo cargar el PEQ del canal ${ch}`, error);
    }
  }));
  bindStudioEqEvents(); renderStudioBands();
}
function selectStudioCh(ch) { if (studioEqMode==='geq') setTimeout(() => { syncGeqFromBands(); renderStudioGeq(); }, 10);
  studioActiveCh = ch; studioSelBand = 0;
  for (const channel of studioOutputChannels()) { const b = document.getElementById("st-tab-" + channel); if (b) b.classList.toggle("active", channel === ch); }
  renderStudioBands();
}
function studioAddBand() {
  const fs = [60, 150, 400, 1000, 3000, 8000], arr = studioAllBands[studioActiveCh];
  arr.push({type:"Peaking", freq:fs[arr.length % fs.length], gain:0.0, q:1.41, enabled:true});
  studioSelBand = arr.length - 1; renderStudioBands(); scheduleStudioAutoSave();
}
function studioDelBand(i) { studioAllBands[studioActiveCh].splice(i, 1); studioSelBand = Math.max(0, Math.min(studioSelBand, studioAllBands[studioActiveCh].length - 1)); renderStudioBands(); scheduleStudioAutoSave(); }
function studioUpdBand(i, f, v) {
  const b = studioAllBands[studioActiveCh][i];
  if (!b) return;
  b[f] = f === "type" ? v : (f === "enabled" ? Boolean(v) : (parseFloat(v) || 0));
  studioSelBand = i;
  renderStudioBands();
  scheduleStudioAutoSave();
}
let studioSaveTimer = null;
function scheduleStudioAutoSave() {
  const chk = document.getElementById("studio-auto-apply");
  if (!chk || !chk.checked) return;
  clearTimeout(studioSaveTimer);
  studioSaveTimer = setTimeout(() => studioSavePeq(), 180);
}
async function studioSavePeq() {
  const m = document.getElementById("studio-msg");
  if (m) m.innerText = "Aplicando...";
  try {
    await saveChannelPeq(studioActiveCh, studioAllBands[studioActiveCh] || []);
    if (m) m.innerText = "✓ Aplicado en CamillaDSP y active_config.yml";
    setTimeout(() => { if (m && m.innerText.startsWith("✓")) m.innerText = ""; }, 2000);
  } catch (error) {
    if (m) m.innerText = "Error: " + error.message;
  }
}

async function studioPeqBackupAction(action) {
  const message = document.getElementById("studio-msg");
  const labels = {
    flat_channel:"Poniendo a plano el canal...",
    flat_all:"Respaldando y poniendo a plano todas las salidas...",
    restore:"Restaurando el respaldo PEQ..."
  };
  if (message) message.innerText = labels[action] || "Aplicando...";
  try {
    const response = await fetch("/api/peq/backup", {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({action, ch:studioActiveCh})
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || "No se pudo completar la operación PEQ");
    Object.entries(data.channels || {}).forEach(([channel, bands]) => {
      syncPeqEditors(Number(channel), bands);
    });
    const done = action === "flat_channel" ? "Canal respaldado y puesto a plano."
      : action === "flat_all" ? "Salidas activas respaldadas y puestas a plano."
        : "Respaldo PEQ restaurado en CamillaDSP y active_config.yml.";
    if (message) message.innerText = `✓ ${done}`;
  } catch (error) {
    if (message) message.innerText = `Error: ${error.message}`;
  }
}


let xover3State = [
  {name:"1. GRAVES (LOW)", role:"low", chs:[0,1], color:"#f87171", hp:{on:true, freq:30, order:4, type:"LinkwitzRiley"}, lp:{on:true, freq:250, order:4, type:"LinkwitzRiley"}},
  {name:"2. MEDIOS (MID)", role:"mid", chs:[2,3], color:"#4ade80", hp:{on:true, freq:250, order:4, type:"LinkwitzRiley"}, lp:{on:true, freq:2800, order:4, type:"LinkwitzRiley"}},
  {name:"3. AGUDOS (HIGH)", role:"high", chs:[4,5], color:"#38bdf8", hp:{on:true, freq:2800, order:4, type:"LinkwitzRiley"}, lp:{on:true, freq:20000, order:4, type:"LinkwitzRiley"}}
];
let xover3Drag = null, xover3Bound = false;

async function initXover3Tab() {
  if (!topologyLoaded) await loadSystemTopology();
  bindXover3Events();
  renderXover3Cards();
  for (let w = 0; w < xover3State.length; w++) {
    try {
      const r = await fetch("/api/xover/" + xover3State[w].chs[0]), d = await r.json();
      if (d.ok && d.filters) {
        if (d.filters.highpass) {
          const freq = Number(d.filters.highpass.freq);
          xover3State[w].hp.freq = freq <= 20 ? 20 : clampWayFreq(w, freq);
          xover3State[w].hp.order = Number(d.filters.highpass.order)||4;
          xover3State[w].hp.type = xoverFamily(d.filters.highpass.type);
          xover3State[w].hp.on = freq > 20;
        }
        if (d.filters.lowpass) {
          const freq = Number(d.filters.lowpass.freq);
          xover3State[w].lp.freq = freq >= 20000 ? 20000 : clampWayFreq(w, freq);
          xover3State[w].lp.order = Number(d.filters.lowpass.order)||4;
          xover3State[w].lp.type = xoverFamily(d.filters.lowpass.type);
          xover3State[w].lp.on = freq < 20000;
        }
      }
    } catch (e) {}
  }
  renderXover3Cards();
}

function toggleXover3Side(w, side) {
  xover3State[w][side].on = !xover3State[w][side].on;
  if (!xover3State[w][side].on) xover3State[w][side].freq = side === "hp" ? 20 : 20000;
  else if (side === "hp" && xover3State[w].hp.freq <= 20) xover3State[w].hp.freq = clampWayFreq(w, w===0?30:(w===1?250:2800));
  else if (side === "lp" && xover3State[w].lp.freq >= 20000) xover3State[w].lp.freq = clampWayFreq(w, w===0?250:(w===1?2800:19500));
  renderXover3Cards();
}

function cycleXover3Order(w, side) {
  const orders = [2, 4, 6, 8];
  const cur = xover3State[w][side].order;
  xover3State[w][side].order = orders[(orders.indexOf(cur) + 1) % orders.length];
  renderXover3Cards();
}

function setXover3Freq(w, side, val) {
  const f = clampWayFreq(w, val);
  xover3State[w][side].freq = f;
  xover3State[w][side].on = side === "hp" ? f > 20 : f < 20000;
  renderXover3Cards();
}

async function applyXover3All() {
  const msg = document.getElementById("xover3-msg");
  if (msg) msg.innerText = "Aplicando...";
  for (const st of xover3State) {
    const filters = {
      highpass: {type: st.hp.type, freq: st.hp.on ? st.hp.freq : 20, order: st.hp.order},
      lowpass: {type: st.lp.type, freq: st.lp.on ? st.lp.freq : 20000, order: st.lp.order}
    };
    const response = await fetch("/api/xover/" + st.chs[0], {
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({filters})
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      if (msg) msg.innerText = "Error: " + (data.error || "No se pudo aplicar el crossover");
      return;
    }
  }
  if (msg) msg.innerText = "✓ Crossover aplicado";
  setTimeout(() => { if (msg) msg.innerText = ""; }, 2200);
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    await loadSystemTopology();
  } catch (error) {
    const message = document.getElementById("topo-msg");
    if (message) message.innerText = "Error cargando topología: " + error.message;
    console.error("No se pudo cargar la topología activa", error);
  }
  updateAll();
  loadFirProfile();
  loadPresets();
}, {once:true});



async function resetAllDelays() {
  for (let c = 0; c < stripNames.length; c++) {
    await fetch("/api/strip_set", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({ch: c, param: "delay", val: 0.0})
    });
  }
  updateAll();
}


function renderStudioBands() {
  const g = document.getElementById("studio-bands-grid"); if (!g) return;
  const arr = studioAllBands[studioActiveCh] || [];
  if (!arr.length) {
    g.innerHTML = `<div style="color:var(--muted);font-size:0.82rem;padding:10px;">Sin filtros PEQ en ${outputNameForChannel(studioActiveCh)}. Pulsa <strong>+ Añadir Filtro</strong> para crear uno.</div>`;
    drawStudioEq(); return;
  }
  g.innerHTML = arr.map((b, i) => ({b, i})).sort((a, z) => (Number(a.b.freq)||0) - (Number(z.b.freq)||0)).map(({b, i}) => `
    <div class="studio-band-card ${i===studioSelBand?'sel':''}" onclick="studioSelBand=${i};drawStudioEq();">
      <div style="width:10px;height:28px;border-radius:3px;background:${bandColors[i%bandColors.length]}"></div>
      <select onchange="studioUpdBand(${i},'type',this.value)">
        <option value="Peaking" ${b.type==='Peaking'?'selected':''}>Peaking</option>
        <option value="Lowshelf" ${b.type==='Lowshelf'?'selected':''}>Lowshelf</option>
        <option value="Highshelf" ${b.type==='Highshelf'?'selected':''}>Highshelf</option>
        <option value="Lowpass" ${b.type==='Lowpass'?'selected':''}>Lowpass</option>
        <option value="Highpass" ${b.type==='Highpass'?'selected':''}>Highpass</option>
      </select>
      <div><small style="color:var(--muted)">Freq</small><input type="number" min="20" max="20000" value="${Math.round(b.freq)}" step="5" onchange="studioUpdBand(${i},'freq',this.value)"></div>
      <div><small style="color:var(--muted)">Gain</small><input type="number" min="-24" max="12" value="${Number(b.gain).toFixed(1)}" step="0.5" onchange="studioUpdBand(${i},'gain',this.value)"></div>
      <div><small style="color:var(--muted)">Q</small><input type="number" min="0.2" max="18" value="${Number(b.q).toFixed(2)}" step="0.1" onchange="studioUpdBand(${i},'q',this.value)"></div>
      <label class="studio-band-enabled" onclick="event.stopPropagation()"><input type="checkbox" ${b.enabled !== false ? "checked" : ""} onchange="studioUpdBand(${i},'enabled',this.checked)">Activa</label>
      <button class="s-btn mut" onclick="event.stopPropagation();studioDelBand(${i})">✕</button>
    </div>`).join("");
  drawStudioEq();
}

function bindStudioEqEvents() {
  if (studioBound) return; const cv = document.getElementById("studioEqCanvas"); if (!cv) return; studioBound = true;
  const getP = e => { const r = cv.getBoundingClientRect(), cx = e.touches?e.touches[0].clientX:e.clientX, cy = e.touches?e.touches[0].clientY:e.clientY; return {x:((cx-r.left)/r.width)*cv.width, y:((cy-r.top)/r.height)*cv.height}; };
  cv.addEventListener("mousedown", e => { const p = getP(e), arr = studioAllBands[studioActiveCh]||[]; let best=-1, bd=26; arr.forEach((b,i)=>{const d=Math.hypot(p.x-studioFreqToX(b.freq,cv.width),p.y-studioDbToY(b.gain,cv.height));if(d<bd){bd=d;best=i;}}); if(best!==-1){studioSelBand=best;studioDragIdx=best;renderStudioBands();e.preventDefault();} });
  window.addEventListener("mousemove", e => { if(studioDragIdx<0)return; const b=studioAllBands[studioActiveCh][studioDragIdx]; if(!b)return; const p=getP(e); b.freq=studioXToFreq(p.x,cv.width); if(b.type!=="Lowpass"&&b.type!=="Highpass")b.gain=studioYToDb(p.y,cv.height); renderStudioBands(); e.preventDefault(); });
  window.addEventListener("mouseup", () => { if (studioDragIdx >= 0) { studioDragIdx = -1; scheduleStudioAutoSave(); } });
  cv.addEventListener("wheel", e => { const b=(studioAllBands[studioActiveCh]||[])[studioSelBand]; if(!b)return; e.preventDefault(); b.q=Math.max(0.2,Math.min(18,Math.round((b.q+(e.deltaY<0?0.15:-0.15))*100)/100)); renderStudioBands(); scheduleStudioAutoSave(); }, {passive:false});
}

function drawStudioRta(pbRms) {
  const cv = document.getElementById("studioRtaCanvas"); if (!cv || !cv.offsetParent) return;
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height; ctx.clearRect(0,0,W,H); ctx.font="10px monospace"; ctx.textAlign="center";
  const selectedDb = Number(pbRms?.[studioActiveCh]);
  const selectedEnergy = Number.isFinite(selectedDb) ? Math.max(0.05, (selectedDb + 60) / 60) : 0.08;
  const colW = (W - 60) / isoFreqs31.length;
  isoFreqs31.forEach((f, idx) => {
    const x = studioFreqToX(f, W); ctx.fillStyle = "#7c8ba3"; ctx.fillText(f>=1000?(f/1000)+"K":String(f), x, 12);
    const base = selectedEnergy, mod = 0.62 + 0.38*Math.sin(phaseAngle*(0.35+idx*0.11)+idx*0.7);
    let eqBoost = 0; (studioAllBands[studioActiveCh] || []).forEach(b => eqBoost += bandGainAt(b, f));
    const eqFactor = Math.max(0.25, Math.min(2.2, Math.pow(10, eqBoost / 28)));
    const tSeg = Math.max(1, Math.min(16, Math.round(base * mod * eqFactor * 32)));
    studioRtaLevels[idx] = tSeg > studioRtaLevels[idx] ? tSeg : studioRtaLevels[idx]*0.85 + tSeg*0.15;
    studioRtaPeaks[idx] = studioRtaLevels[idx] > studioRtaPeaks[idx] ? studioRtaLevels[idx] : Math.max(1, studioRtaPeaks[idx]-0.12);
    const bw = Math.max(8, colW - 4), sH = (H - 26) / 32;
    for (let s = 0; s < 32; s++) {
      const act = s < Math.round(studioRtaLevels[idx]) || s === Math.round(studioRtaPeaks[idx]);
      ctx.fillStyle = act ? (s>26?"#38bdf8":"#2dd4bf") : "rgba(30,48,68,0.45)";
      ctx.fillRect(x - bw/2, H - 6 - (s+1)*sH, bw, Math.max(1.5, sH - 1.2));
    }
  });
}

function drawStudioEq() {
  const cv = document.getElementById("studioEqCanvas"); if (!cv) return;
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height, pH = H - 20; ctx.clearRect(0,0,W,H); ctx.font="10px monospace"; ctx.textAlign="center";
  isoFreqs31.forEach(f => {
    const x = studioFreqToX(f, W); ctx.strokeStyle = [100,1000,10000].includes(f)?"rgba(148,163,184,0.45)":"rgba(51,65,85,0.45)"; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,pH); ctx.stroke();
    if ([100,1000,10000].includes(f)) { ctx.fillStyle="#94a3b8"; ctx.fillText(f+"Hz", x, H-5); }
  });
  ctx.textAlign="left";
  for (let db=-14; db<=14; db+=2) {
    const y = studioDbToY(db, H); ctx.strokeStyle = db===0?"#4ade80":"rgba(51,65,85,0.35)"; ctx.lineWidth = db===0?1.3:1;
    ctx.beginPath(); ctx.moveTo(40,y); ctx.lineTo(W-10,y); ctx.stroke();
    ctx.fillStyle = db===0?"#86efac":"#64748b"; ctx.fillText((db>0?"+":"")+db+"dB", 4, y+3);
  }
  const arr = studioAllBands[studioActiveCh] || [];
  arr.forEach((b, i) => {
    ctx.strokeStyle = bandColors[i%bandColors.length] + "66"; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let px=42; px<=W-14; px+=3) { const y=Math.max(2,Math.min(pH-2,studioDbToY(bandGainAt(b,studioXToFreq(px,W)),H))); if(px===42)ctx.moveTo(px,y);else ctx.lineTo(px,y); }
    ctx.stroke();
  });
  ctx.strokeStyle = "#818cf8"; ctx.lineWidth = 2.6; ctx.beginPath();
  for (let px=42; px<=W-14; px+=2) {
    const f = studioXToFreq(px, W); let tot = 0; arr.forEach(b => tot += bandGainAt(b, f));
    const y = Math.max(2, Math.min(pH-2, studioDbToY(tot, H))); if(px===42)ctx.moveTo(px,y);else ctx.lineTo(px,y);
  }
  ctx.stroke();
  arr.forEach((b, i) => {
    const c = bandColors[i%bandColors.length], nx = studioFreqToX(b.freq, W), ny = Math.max(8, Math.min(pH-8, studioDbToY(b.gain, H))), sel = i===studioSelBand;
    if (sel) { ctx.beginPath(); ctx.arc(nx,ny,11,0,Math.PI*2); ctx.fillStyle=c+"44"; ctx.fill(); }
    ctx.beginPath(); ctx.arc(nx,ny,sel?6.5:5,0,Math.PI*2); ctx.fillStyle=c; ctx.fill(); ctx.lineWidth=sel?2:1.2; ctx.strokeStyle=sel?"#fff":"#0f172a"; ctx.stroke();
  });
}

function renderXover3Cards() {
  const wrap = document.getElementById("xover3-cards"); if (!wrap) return;
  wrap.innerHTML = xover3State.map((w, i) => `
    <div class="xover3-card" style="border-top:3px solid ${w.color};">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="color:${w.color};font-size:0.84rem;">${w.name}</strong>
        <span style="font-size:0.7rem;color:var(--muted);">${w.hp.type==="LinkwitzRiley"?"LR":"BW"} / ${w.lp.type==="LinkwitzRiley"?"LR":"BW"}</span>
      </div>
      <div class="xover3-matrix">
        <span class="lbl-l">HP Xover</span>
        <button class="xcell blue ${w.hp.on?'':'off'}" onclick="toggleXover3Side(${i},'hp')">${w.hp.on?'ON':'OFF'}</button>
        <button class="xcell blue ${w.lp.on?'':'off'}" onclick="toggleXover3Side(${i},'lp')">${w.lp.on?'ON':'OFF'}</button>
        <span class="lbl-r">LP Xover</span>

        <span class="lbl-l">Frequency</span>
        <div class="xcell amber"><input type="number" min="${w.hp.on ? driverLimits[i].minHz : 20}" max="${w.hp.on ? driverLimits[i].maxHz : 20000}" value="${w.hp.freq}" onchange="setXover3Freq(${i},'hp',this.value)"></div>
        <div class="xcell amber"><input type="number" min="${w.lp.on ? driverLimits[i].minHz : 20}" max="${w.lp.on ? driverLimits[i].maxHz : 20000}" value="${w.lp.freq}" onchange="setXover3Freq(${i},'lp',this.value)"></div>
        <span class="lbl-r">Frequency</span>

        <span class="lbl-l">Filter Type</span>
        <button class="xcell blue" onclick="cycleXover3Order(${i},'hp')">${w.hp.type==='LinkwitzRiley'?'LR':'BW'} ${w.hp.order*6}dB</button>
        <button class="xcell blue" onclick="cycleXover3Order(${i},'lp')">${w.lp.type==='LinkwitzRiley'?'LR':'BW'} ${w.lp.order*6}dB</button>
        <span class="lbl-r">Filter Type</span>
      </div>
    </div>
  `).join("");
  drawXover3Curve();
}

function singleFilterDb(flt, f, isHp) {
  if (!flt.on) return 0;
  if (isHp && flt.freq <= 20) return 0;
  if (!isHp && flt.freq >= 20000) return 0;
  const ratio = isHp ? (flt.freq / f) : (f / flt.freq);
  const ord = Number(flt.order) || 4;
  if (flt.type === "LinkwitzRiley") {
    const halfOrd = ord / 2;
    const mag1 = 1 / Math.sqrt(1 + Math.pow(ratio, 2 * halfOrd));
    return 20 * Math.log10(Math.max(1e-5, mag1 * mag1));
  }
  const mag = 1 / Math.sqrt(1 + Math.pow(ratio, 2 * ord));
  return 20 * Math.log10(Math.max(1e-5, mag));
}
function xoverWayDb(w, f) {
  return singleFilterDb(w.hp, f, true) + singleFilterDb(w.lp, f, false);
}

function xover3DbToY(db, H) { return ((6 - Math.max(-36, Math.min(6, db))) / 42) * (H - 20); }

function drawXover3Curve() {
  const cv = document.getElementById("xover3Canvas"); if (!cv) return;
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height, pH = H - 20;
  ctx.clearRect(0, 0, W, H); ctx.font = "10px monospace"; ctx.textAlign = "center";

  isoFreqs31.forEach(f => {
    const x = studioFreqToX(f, W);
    ctx.strokeStyle = [100, 1000, 10000].includes(f) ? "rgba(148,163,184,0.45)" : "rgba(51,65,85,0.4)";
    ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, pH); ctx.stroke();
    if ([50, 100, 250, 500, 1000, 2500, 5000, 10000].includes(f)) { ctx.fillStyle = "#94a3b8"; ctx.fillText(f >= 1000 ? (f/1000)+"k" : f, x, H - 5); }
  });

  ctx.textAlign = "left";
  [0, -6, -12, -18, -24, -30, -36].forEach(db => {
    const y = xover3DbToY(db, H);
    ctx.strokeStyle = db === 0 ? "#4ade80" : "rgba(51,65,85,0.35)";
    ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(W - 10, y); ctx.stroke();
    ctx.fillStyle = db === 0 ? "#86efac" : "#64748b"; ctx.fillText(db + "dB", 4, y + 3);
  });

  xover3State.forEach(w => {
    ctx.strokeStyle = w.color; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let px = 42; px <= W - 14; px += 2) {
      const f = studioXToFreq(px, W);
      const y = Math.max(2, Math.min(pH - 2, xover3DbToY(xoverWayDb(w, f), H)));
      if (px === 42) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke();

    [["hp", w.hp], ["lp", w.lp]].forEach(([side, flt]) => {
      if (!flt.on) return;
      const {baseX, baseY, nx, ny} = xoverNodeCoords(w, side, flt, W, H);
      ctx.strokeStyle = w.color; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(baseX, baseY); ctx.lineTo(nx, ny); ctx.stroke();
      ctx.beginPath(); ctx.arc(nx, ny, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = w.color; ctx.fill();
      ctx.lineWidth = 1.8; ctx.strokeStyle = "#0b101b"; ctx.stroke();
      ctx.fillStyle = "#0b101b"; ctx.font = "bold 7.5px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(side.toUpperCase(), nx, ny + 2.5);
    });
  });
}

function bindXover3Events() {
  if (xover3Bound) return; const cv = document.getElementById("xover3Canvas"); if (!cv) return; xover3Bound = true;
  const menu = document.getElementById("xoverCtxMenu");
  const getP = e => { const r = cv.getBoundingClientRect(); return {x: ((e.clientX - r.left) / r.width) * cv.width, y: ((e.clientY - r.top) / r.height) * cv.height}; };
  const hitNode = p => {
    let best = null, bd = 22;
    xover3State.forEach((w, wi) => {
      [["hp", w.hp], ["lp", w.lp]].forEach(([side, flt]) => {
        if (!flt.on) return;
        const {nx, ny} = xoverNodeCoords(w, side, flt, cv.width, cv.height);
        const d = Math.hypot(p.x - nx, p.y - ny);
        if (d < bd) { bd = d; best = {w: wi, side}; }
      });
    });
    return best;
  };
  cv.addEventListener("mousedown", e => { if (e.button === 0) { xover3Drag = hitNode(getP(e)); if (menu) menu.style.display = "none"; } });
  window.addEventListener("mousemove", e => {
    if (!xover3Drag) return;
    const f = clampWayFreq(xover3Drag.w, studioXToFreq(getP(e).x, cv.width));
    xover3State[xover3Drag.w][xover3Drag.side].freq = f;
    renderXover3Cards();
  });
  window.addEventListener("mouseup", () => { if (xover3Drag) { xover3Drag = null; applyXover3All(); } });
  cv.addEventListener("contextmenu", e => {
    e.preventDefault();
    const hit = hitNode(getP(e));
    if (!hit || !menu) return;
    const flt = xover3State[hit.w][hit.side];
    menu.innerHTML = `<div style="font-size:0.75rem;color:var(--accent);font-weight:bold;">${xover3State[hit.w].name} (${hit.side.toUpperCase()})</div>` +
      [2,4,6,8].map(o => `<button onclick="xover3State[${hit.w}].${hit.side}.order=${o};renderXover3Cards();applyXover3All();document.getElementById('xoverCtxMenu').style.display='none';">Pendiente: ${o*6} dB/oct</button>`).join("") +
      `<button onclick="xover3State[${hit.w}].${hit.side}.type=xover3State[${hit.w}].${hit.side}.type==='LinkwitzRiley'?'Butterworth':'LinkwitzRiley';renderXover3Cards();applyXover3All();document.getElementById('xoverCtxMenu').style.display='none';">Tipo: ${flt.type==='LinkwitzRiley'?'Cambiar a Butterworth':'Cambiar a Linkwitz-Riley'}</button>`;
    menu.style.left = e.clientX + "px"; menu.style.top = e.clientY + "px"; menu.style.display = "flex";
  });
  window.addEventListener("click", e => { if (menu && !menu.contains(e.target)) menu.style.display = "none"; });
}


const defaultDriverLimits = [
  {role:"low", name:"GRAVES (LOW)", minHz:20, maxHz:800},
  {role:"mid", name:"MEDIOS (MID)", minHz:120, maxHz:6000},
  {role:"high", name:"AGUDOS (HIGH)", minHz:1500, maxHz:20000},
  {role:"sub", name:"SUBGRAVE (SUB)", minHz:20, maxHz:150},
  {role:"sup", name:"SUP", minHz:12000, maxHz:20000}
];
let driverLimits = defaultDriverLimits;

function clampWayFreq(w, freq) {
  const lim = driverLimits[w] || {minHz: 20, maxHz: 20000};
  const f = Math.round(Number(freq) || lim.minHz);
  return Math.max(lim.minHz, Math.min(lim.maxHz, f));
}

function renderDriverLimits() {
  const box = document.getElementById("driver-limits-list"); if (!box) return;
  if (!topologyLoaded) return;
  box.innerHTML = driverLimits.map((l, i) => `
    <div style="display:grid;grid-template-columns:180px 1fr 1fr;gap:14px;align-items:center;background:rgba(0,0,0,0.28);border:1px solid var(--border);border-radius:8px;padding:12px;">
      <strong style="color:${xover3State[i]?.color || "var(--accent)"};">${l.name}</strong>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:0.76rem;color:var(--muted);">Limite Inferior HP (Hz)
        <input type="number" id="lim-min-${i}" min="20" max="20000" step="1" value="${l.minHz}" style="background:#161e2e;color:#fff;border:1px solid #334361;padding:7px;border-radius:6px;font-family:monospace;">
      </label>
      <label style="display:flex;flex-direction:column;gap:4px;font-size:0.76rem;color:var(--muted);">Limite Superior LP (Hz)
        <input type="number" id="lim-max-${i}" min="20" max="20000" step="1" value="${l.maxHz}" style="background:#161e2e;color:#fff;border:1px solid #334361;padding:7px;border-radius:6px;font-family:monospace;">
      </label>
    </div>
  `).join("");
}

function driverRolesForProfile(profile) {
  const roles = {
    "2v": ["low", "high"],
    "2v+sub": ["low", "high", "sub"],
    "3v": ["low", "mid", "high"],
    "3v+sub": ["low", "mid", "high", "sub"],
    "4v": ["low", "mid", "high", "sup"]
  };
  return (roles[profile] || []).slice().sort((a, b) =>
    ({sub:0, low:1, mid:2, high:3, sup:4}[a] - {sub:0, low:1, mid:2, high:3, sup:4}[b])
  );
}

function readDriverLimitsForTopology(profile) {
  const limits = [];
  for (const role of driverRolesForProfile(profile)) {
    const bandIndex = xover3State.findIndex(band => band.role === role);
    const current = driverLimits.find(limit => limit.role === role)
      || defaultDriverLimits.find(limit => limit.role === role);
    const minInput = bandIndex >= 0 ? document.getElementById("lim-min-" + bandIndex) : null;
    const maxInput = bandIndex >= 0 ? document.getElementById("lim-max-" + bandIndex) : null;
    const minHz = Math.round(Number(minInput?.value ?? current.minHz));
    const maxHz = Math.round(Number(maxInput?.value ?? current.maxHz));
    if (
      !Number.isFinite(minHz) || !Number.isFinite(maxHz)
      || minHz < 20 || minHz >= maxHz || maxHz > 20000
    ) {
      throw new Error(`Rango de frecuencia no válido para ${current.name}`);
    }
    limits.push({
      role,
      name:current.name,
      minHz,
      maxHz
    });
  }
  return limits;
}

function saveDriverLimits() {
  return setSystemTopology();
}

function xoverNodeCoords(w, side, flt, W, H) {
  const baseX = studioFreqToX(flt.freq, W);
  const baseY = xover3DbToY(flt.type === "LinkwitzRiley" ? -6 : -3, H);
  // Desplazamiento visual: HP arriba-derecha, LP abajo-izquierda para evitar solapamientos
  const ox = side === "hp" ? 11 : -11;
  const oy = side === "hp" ? -8 : 8;
  return {baseX, baseY, nx: Math.max(46, Math.min(W - 18, baseX + ox)), ny: Math.max(14, Math.min(H - 26, baseY + oy))};
}


let currentWays = 3;

function applyTopologyToUI(ways, topology = {}) {
  currentWays = Number(ways);
  currentTopology = topology;
  updateTopologyStatus();
  if (Array.isArray(topology.outputs)) stripNames = topology.outputs.slice();
  document.documentElement.style.setProperty("--num-outs", stripNames.length || currentWays * 2);
  const profileSelect = document.getElementById("topo-profile");
  if (profileSelect && topology.profile) profileSelect.value = topology.profile;
  const subMode = document.getElementById("topo-sub-mode");
  if (subMode && topology.sub_mode) subMode.value = topology.sub_mode;
  const subCutoff = document.getElementById("topo-sub-freq");
  const subFreq = topology.sub_freq ?? topology.sub_cutoff_hz;
  if (subCutoff && Number.isFinite(Number(subFreq))) subCutoff.value = subFreq;
  const subInverted = document.getElementById("topo-sub-inv");
  if (subInverted) subInverted.checked = Boolean(topology.sub_inverted);
  updateTopologyControls();

  const roleColors = {low:"#f87171", mid:"#4ade80", high:"#38bdf8", sub:"#c084fc", sup:"#fbbf24"};
  xover3State = (topology.bands || []).map((band, index) => {
    const wayFreqs = (topology.way_freqs || {})[band.role] || {};
    const wayTypes = (topology.way_types || {})[band.role] || {};
    const filterState = kind => {
      const source = band[kind] || {};
      const details = wayTypes[kind] || {};
      return {
        on: details.on ?? source.on ?? false,
        freq: Number(wayFreqs[kind] ?? source.freq ?? (kind === "highpass" ? 20 : 20000)),
        order: Number(details.order ?? source.order ?? 4),
        type: details.type || source.type || "LinkwitzRiley"
      };
    };
    return {
      name:`${index + 1}. ${band.name}`,
      role:band.role,
      chs:Array.isArray(band.channels) ? band.channels.slice() : [],
      color:roleColors[band.role] || bandColors[index % bandColors.length],
      hp:filterState("highpass"),
      lp:filterState("lowpass")
    };
  });
  const apiLimits = Array.isArray(topology.driver_limits) ? topology.driver_limits : [];
  driverLimits = xover3State.map((band, index) => {
    const apiLimit = apiLimits.find(limit => limit.role === band.role) || apiLimits[index];
    const defaultLimit = defaultDriverLimits.find(limit => limit.role === band.role);
    const limit = apiLimit || defaultLimit || {
      name:band.name,
      minHz:Math.max(20, Math.round(band.hp.freq)),
      maxHz:Math.min(20000, Math.max(Math.round(band.lp.freq), Math.round(band.hp.freq) + 10))
    };
    const minHz = Number(limit.minHz ?? limit.min_hz);
    const maxHz = Number(limit.maxHz ?? limit.max_hz);
    return {
      role:band.role,
      name:band.name,
      minHz:Number.isFinite(minHz) ? minHz : Math.max(20, Math.round(band.hp.freq)),
      maxHz:Number.isFinite(maxHz) ? maxHz : Math.min(20000, Math.max(Math.round(band.lp.freq), Math.round(band.hp.freq) + 10))
    };
  });
  xover3State.forEach((band, index) => {
    band.hp.freq = band.hp.on ? clampWayFreq(index, band.hp.freq) : 20;
    band.lp.freq = band.lp.on ? clampWayFreq(index, band.lp.freq) : 20000;
  });

  // Reconstruir paneles dinamicos
  const sb = document.getElementById("strips-board"); if (sb) sb.innerHTML = "";
  const al = document.getElementById("align-list"); if (al) al.innerHTML = "";
  const st = document.getElementById("studio-ch-tabs"); if (st) st.innerHTML = "";
  const mg = document.querySelector(".meters-grid");
  if (mg) {
    mg.innerHTML = stripNames.map((name, i) => {
      const label = name.replace(/^OUT\s+\d+\s*\(/, "").replace(/\)$/, "");
      const color = label.includes("SUB") ? "#c084fc"
        : label.includes("GR") ? "var(--graves)"
        : label.includes("MD") ? "var(--medios)"
        : label.includes("SUP") ? "#fbbf24"
        : "var(--agudos)";
      return `<div class="meter-col"><div class="meter-bar-bg"><div class="meter-fill" id="m${i}" style="background:${color}"></div></div><span>${label}</span></div>`;
    }).join("");
  }
  buildStrips();
  buildAlignBoard(); if(typeof syncDelayRefOptions==='function') syncDelayRefOptions();
  renderDriverLimits();
  bindXover3Events();
  renderXover3Cards();
}

function updateTopologyControls() {
  const profile = document.getElementById("topo-profile")?.value || "";
  const controls = document.getElementById("topology-sub-controls");
  if (controls) controls.style.display = profile.endsWith("+sub") ? "grid" : "none";
}

function resolveActiveTopology(topology, strips) {
  const stripTopology = strips.topology || {};
  const outputCount = strips.outputs.length;
  const profileHint = topology.profile || stripTopology.profile;
  const waysHint = Number(topology.ways || stripTopology.ways);
  const inferredProfile = outputCount === 5 ? "2v+sub"
    : outputCount === 7 ? "3v+sub"
      : outputCount === 6
        ? (profileHint === "2v+sub" || (!profileHint && waysHint === 2) ? "2v+sub" : "3v")
        : outputCount === 8
          ? (profileHint === "3v+sub" || (!profileHint && waysHint === 3) ? "3v+sub" : "4v")
          : outputCount === 4 ? "2v"
            : profileHint || `${waysHint || 3}v`;
  const inferredWays = Number(inferredProfile.match(/^([234])v/)?.[1]) || waysHint || 3;
  const stereoLabels = {
    "2v": ["GR L", "GR R", "AG L", "AG R"],
    "2v+sub": outputCount === 5
      ? ["GR L", "GR R", "AG L", "AG R", "SUB"]
      : ["GR L", "GR R", "AG L", "AG R", "SUB L", "SUB R"],
    "3v": ["GR L", "GR R", "MD L", "MD R", "AG L", "AG R"],
    "3v+sub": outputCount === 7
      ? ["GR L", "GR R", "MD L", "MD R", "AG L", "AG R", "SUB"]
      : ["GR L", "GR R", "MD L", "MD R", "AG L", "AG R", "SUB L", "SUB R"],
    "4v": ["GR L", "GR R", "MD L", "MD R", "AG L", "AG R", "SUP L", "SUP R"]
  };
  const suppliedOutputs = [topology.outputs, stripTopology.outputs]
    .find(outputs => Array.isArray(outputs) && outputs.length === outputCount);
  const labels = stereoLabels[inferredProfile] || [];
  const outputs = suppliedOutputs || strips.outputs.map((output, index) =>
    `OUT ${output.ch + 1} (${labels[index] || `CH ${output.ch + 1}`})`
  );
  const activeTopology = {
    ...stripTopology,
    ...topology,
    profile: inferredProfile,
    ways: inferredWays,
    channels: outputCount,
    outputs
  };
  return activeTopology;
}

async function loadSystemTopology() {
  const [topologyResponse, stripsResponse] = await Promise.all([
    fetch("/api/topology"),
    fetch("/api/strips")
  ]);
  const [topology, strips] = await Promise.all([
    topologyResponse.json(),
    stripsResponse.json()
  ]);
  if (!topologyResponse.ok || !topology.ok) {
    throw new Error(topology.error || "No se pudo leer /api/topology");
  }
  if (!stripsResponse.ok || !strips.ok) {
    throw new Error(strips.error || "No se pudo leer /api/strips");
  }
  if (!Array.isArray(strips.outputs)) {
    throw new Error("/api/strips no incluye la lista de salidas");
  }
  const activeTopology = resolveActiveTopology(topology, strips);
  stripCache = Object.fromEntries(strips.outputs.map(output => [output.ch, output]));
  topologyLoaded = true;
  applyTopologyToUI(activeTopology.ways, activeTopology);
  await syncStrips(strips);
  await initRtaEqTab();
}

async function setSystemTopology() {
  const profile = document.getElementById("topo-profile")?.value;
  const hasSub = profile?.endsWith("+sub");
  const subMode = document.getElementById("topo-sub-mode")?.value || "mono";
  const subCutoffHz = Number(document.getElementById("topo-sub-freq")?.value);
  const subInverted = Boolean(document.getElementById("topo-sub-inv")?.checked);
  const m = document.getElementById("topo-msg");
  if (m) m.innerText = `Validando y aplicando ${profile || "topología"}...`;
  try {
    const limits = readDriverLimitsForTopology(profile);
    const r = await fetch("/api/topology", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        profile,
        sub_mode:hasSub ? subMode : null,
        sub_freq:subCutoffHz,
        sub_inverted:subInverted,
        driver_limits:limits
      })
    });
    const d = await r.json();
    if (!r.ok || !d.ok) throw new Error(d.error || "No se pudo aplicar la topología");
    await loadSystemTopology();
    if (m) m.innerText = `✓ Sistema operando en ${currentTopology.profile} (${currentTopology.channels} canales DAC8x).`;
    const limitsMessage = document.getElementById("limits-msg");
    if (limitsMessage) limitsMessage.innerText = "✓ Límites guardados y aplicados.";
    await updateAll();
  } catch (error) {
    if (m) m.innerText = "Error: " + error.message;
    const limitsMessage = document.getElementById("limits-msg");
    if (limitsMessage) limitsMessage.innerText = "Error: " + error.message;
  }
}


let rewTextL = "", rewTextR = "", roomEqData = null, roomEqSide = "L";
let audioCtxTest = null, testNode = null, activeSignalType = "";

function loadRewFile(side, input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    if (side === "L") { rewTextL = e.target.result; document.getElementById("rew-status-l").innerText = "✓ " + file.name; }
    else { rewTextR = e.target.result; document.getElementById("rew-status-r").innerText = "✓ " + file.name; }
  };
  reader.readAsText(file);
}

function stopTestSignal() {
  if (testNode) { try { testNode.stop(); } catch (e) {} try { testNode.disconnect(); } catch (e) {} testNode = null; }
  activeSignalType = "";
  const bs = document.getElementById("btn-sweep"), bp = document.getElementById("btn-pink");
  if (bs) bs.classList.remove("on");
  if (bp) bp.classList.remove("on");
}

function toggleTestSweep() {
  if (activeSignalType === "sweep") { stopTestSignal(); return; }
  stopTestSignal();
  audioCtxTest = audioCtxTest || new (window.AudioContext || window.webkitAudioContext)();
  const osc = audioCtxTest.createOscillator(), gain = audioCtxTest.createGain();
  osc.type = "sine"; gain.gain.value = 0.18;
  const now = audioCtxTest.currentTime;
  osc.frequency.setValueAtTime(20, now);
  osc.frequency.exponentialRampToValueAtTime(20000, now + 6.0);
  osc.connect(gain); gain.connect(audioCtxTest.destination);
  osc.start(now); osc.stop(now + 6.0);
  osc.onended = () => stopTestSignal();
  testNode = osc; activeSignalType = "sweep";
  document.getElementById("btn-sweep").classList.add("on");
}

function togglePinkNoise() {
  if (activeSignalType === "pink") { stopTestSignal(); return; }
  stopTestSignal();
  audioCtxTest = audioCtxTest || new (window.AudioContext || window.webkitAudioContext)();
  const bufSize = audioCtxTest.sampleRate * 3;
  const buf = audioCtxTest.createBuffer(1, bufSize, audioCtxTest.sampleRate);
  const out = buf.getChannelData(0);
  let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
  for (let i = 0; i < bufSize; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886*b0 + white*0.0555179; b1 = 0.99332*b1 + white*0.0750759;
    b2 = 0.96900*b2 + white*0.1538520; b3 = 0.86650*b3 + white*0.3104856;
    b4 = 0.55000*b4 + white*0.5329522; b5 = -0.7616*b5 - white*0.0168980;
    out[i] = (b0+b1+b2+b3+b4+b5+b6 + white*0.5362) * 0.04;
    b6 = white * 0.115926;
  }
  const src = audioCtxTest.createBufferSource();
  src.buffer = buf; src.loop = true; src.connect(audioCtxTest.destination); src.start();
  testNode = src; activeSignalType = "pink";
  document.getElementById("btn-pink").classList.add("on");
}

function setRoomEqView(side) { roomEqSide = side; drawRoomEqChart(); }

async function computeRoomEq() {
  const msg = document.getElementById("roomeq-msg");
  msg.innerText = "Calculando impulsos FIR de sala (96 kHz)...";
  const payload = {
    text_l: rewTextL, text_r: rewTextR,
    target: document.getElementById("req-target").value,
    f_min: document.getElementById("req-fmin").value,
    f_max: document.getElementById("req-fmax").value,
    max_boost: document.getElementById("req-boost").value,
    phase: document.getElementById("req-phase").value
  };
  const r = await fetch("/api/room_eq/compute", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)});
  const d = await r.json();
  if (d.ok) { roomEqData = d; msg.innerText = "✓ Filtros FIR calculados (room_eq_L.wav / room_eq_R.wav)"; drawRoomEqChart(); }
  else { msg.innerText = "Error: " + (d.error || "No se pudo calcular"); }
}

async function applyRoomEqToDsp(enable) {
  const msg = document.getElementById("roomeq-msg");
  msg.innerText = enable ? "Activando Room EQ en CamillaDSP..." : "Desactivando Room EQ...";
  const r = await fetch("/api/room_eq/apply", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({enable})});
  const d = await r.json();
  msg.innerText = d.ok ? (enable ? "✓ Room EQ FIR ACTIVO en CamillaDSP" : "Room EQ en BYPASS") : ("Error: " + d.error);
  updateAll();
}

function drawRoomEqChart() {
  const cv = document.getElementById("roomEqCanvas"); if (!cv) return;
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height, pH = H - 22;
  ctx.clearRect(0, 0, W, H); ctx.font = "10px monospace"; ctx.textAlign = "center";
  [20,30,50,100,200,300,500,1000,2000,5000,10000,20000].forEach(f => {
    const x = 42 + (Math.log10(f / 20) / 3) * (W - 56);
    ctx.strokeStyle = [100,1000,10000].includes(f) ? "rgba(148,163,184,0.4)" : "rgba(51,65,85,0.35)";
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, pH); ctx.stroke();
    ctx.fillStyle = "#94a3b8"; ctx.fillText(f>=1000?(f/1000)+"k":f, x, H - 6);
  });
  ctx.textAlign = "left";
  [-18,-12,-6,0,6,12,18].forEach(db => {
    const y = 14 + ((18 - db) / 36) * (pH - 22);
    ctx.strokeStyle = db === 0 ? "#475569" : "rgba(51,65,85,0.3)";
    ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(W - 10, y); ctx.stroke();
    ctx.fillStyle = "#64748b"; ctx.fillText((db>0?"+":"")+db+"dB", 4, y + 3);
  });
  if (!roomEqData || !roomEqData[roomEqSide]) return;
  const chD = roomEqData[roomEqSide], freqs = roomEqData.freqs;
  const plotLine = (arr, color, width, dash = []) => {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); ctx.beginPath();
    freqs.forEach((f, i) => {
      const x = 42 + (Math.log10(Math.max(20, Math.min(20000, f)) / 20) / 3) * (W - 56);
      const y = Math.max(3, Math.min(pH - 3, 14 + ((18 - Math.max(-18, Math.min(18, arr[i]))) / 36) * (pH - 22)));
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke(); ctx.restore();
  };
  plotLine(chD.measured, "#f87171", 2.0);
  plotLine(chD.target, "#4ade80", 1.8, [6, 4]);
  plotLine(chD.correction, "#38bdf8", 1.8);
  plotLine(chD.predicted, "#ffffff", 2.5);
}


async function connectRewApi() {
  const hostInput = document.getElementById("rew-api-host");
  const msg = document.getElementById("roomeq-msg");
  const host = (hostInput.value || localStorage.getItem("rewApiHost") || "").trim();
  if (!host) { msg.innerText = "Escribe la IP de tu PC con REW abierto."; return; }
  localStorage.setItem("rewApiHost", host);
  msg.innerText = "Conectando con REW API...";
  const r = await fetch("/api/room_eq/rew/list", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({host})});
  const d = await r.json();
  const sel = document.getElementById("rew-meas-select");
  if (d.ok && sel) {
    sel.innerHTML = d.measurements.length
      ? d.measurements.map(m => `<option value="${m.id}">${m.id}: ${m.title}</option>`).join("")
      : `<option value="">Sin mediciones abiertas en REW</option>`;
    msg.innerText = `✓ Conectado a REW (${d.measurements.length} mediciones)`;
  } else {
    msg.innerText = d.error || "No se pudo conectar con REW";
  }
}

async function importFromRewApi(side) {
  const host = (document.getElementById("rew-api-host").value || localStorage.getItem("rewApiHost") || "").trim();
  const id = document.getElementById("rew-meas-select").value;
  const msg = document.getElementById("roomeq-msg");
  if (!host || !id) { msg.innerText = "Conecta primero con REW y elige una medicion."; return; }
  msg.innerText = `Importando medicion #${id} hacia Canal ${side}...`;
  const r = await fetch("/api/room_eq/rew/import", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({host, id})});
  const d = await r.json();
  if (d.ok) {
    if (side === "L") { rewTextL = d.text; document.getElementById("rew-status-l").innerText = `L: REW #${id} (${d.points} pts)`; }
    else { rewTextR = d.text; document.getElementById("rew-status-r").innerText = `R: REW #${id} (${d.points} pts)`; }
    msg.innerText = `✓ Medicion #${id} cargada en Canal ${side}`;
  } else {
    msg.innerText = d.error || "Error importando desde REW";
  }
}

async function refreshUsbMics() {
  const sel = document.getElementById("usb-mic-select");
  const savedHost = localStorage.getItem("rewApiHost");
  const hostIn = document.getElementById("rew-api-host");
  if (savedHost && hostIn && !hostIn.value) hostIn.value = savedHost;
  if (!sel) return;
  try {
    const r = await fetch("/api/room_eq/devices"), d = await r.json();
    sel.innerHTML = (d.ok && d.mics.length)
      ? d.mics.map(m => `<option value="${m.device}">${m.name}</option>`).join("")
      : `<option value="">Ningun micro USB detectado</option>`;
  } catch (e) {}
}

async function measureWithUsb(side) {
  const mic = document.getElementById("usb-mic-select").value;
  const msg = document.getElementById("roomeq-msg");
  const btn = document.getElementById(side === "L" ? "btn-meas-l" : "btn-meas-r");
  if (!mic) { msg.innerText = "Conecta un microfono USB (UMIK-1) a la Pi y pulsa ↻"; return; }
  if (btn) btn.classList.add("on");
  msg.innerText = `Midiendo Sala Canal ${side} (barrido 20Hz-20kHz, 4s)...`;
  try {
    const r = await fetch("/api/room_eq/measure_usb", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({mic, side})});
    const d = await r.json();
    if (d.ok) {
      if (side === "L") { rewTextL = d.text; document.getElementById("rew-status-l").innerText = `L: Micro USB (${d.points} pts)`; }
      else { rewTextR = d.text; document.getElementById("rew-status-r").innerText = `R: Micro USB (${d.points} pts)`; }
      msg.innerText = `✓ Barrido Canal ${side} completado (${d.points} puntos FFT)`;
    } else {
      msg.innerText = d.error || "Error en medicion USB";
    }
  } finally {
    if (btn) btn.classList.remove("on");
  }
}


let lastMeasuredDelays = null;

function syncDelayRefOptions() {
  const sel = document.getElementById("delay-ref-ch");
  if (!sel) return;
  const cur = sel.value || "0";
  sel.innerHTML = stripNames.map((n, i) => `<option value="${i}" ${String(i)===cur?'selected':''}>Ref: ${n}</option>`).join("");
}

async function runAutoDelayMeasure() {
  const msg = document.getElementById("delay-meas-msg");
  const btn = document.getElementById("btn-meas-delays");
  const appBtn = document.getElementById("btn-apply-delays");
  let mic = (document.getElementById("usb-mic-select") || {}).value || "";
  if (!mic) {
    try {
      const rDev = await fetch("/api/room_eq/devices"), dDev = await rDev.json();
      if (dDev.ok && dDev.mics.length) mic = dDev.mics[0].device;
    } catch (e) {}
  }
  if (!mic) { msg.innerText = "Conecta el micro USB a la Pi primero."; return; }

  const ref_ch = parseInt(document.getElementById("delay-ref-ch").value || "0", 10);
  btn.disabled = true; appBtn.style.display = "none";
  msg.innerText = "Emitiendo pulsos por cada vía (no hacer ruido)...";
  try {
    const r = await fetch("/api/measure_delays", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({mic, ref_ch})
    });
    const d = await r.json();
    if (d.ok) {
      lastMeasuredDelays = d.delays_ms;
      const summary = Object.entries(d.delays_ms).map(([ch, ms]) => `OUT${Number(ch)+1}: +${ms}ms`).join(" | ");
      msg.innerText = "✓ " + summary;
      appBtn.style.display = "inline-block";
    } else {
      msg.innerText = d.error || "Error midiendo retardos";
    }
  } finally {
    btn.disabled = false;
  }
}

async function applyMeasuredDelays() {
  if (!lastMeasuredDelays) return;
  const msg = document.getElementById("delay-meas-msg");
  msg.innerText = "Aplicando retardos en CamillaDSP...";
  for (const [ch, ms] of Object.entries(lastMeasuredDelays)) {
    await fetch("/api/strip_set", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({ch: Number(ch), param: "delay", val: Number(ms)})
    });
  }
  msg.innerText = "✓ Retardos aplicados a todas las vías.";
  updateAll();
}


let monProMode = "resp";
let specHistory = [];
let dynHistory = [];

function initMonProTab() {
  drawMonProMain();
}

function setMonProMode(mode) {
  monProMode = mode;
  ["resp", "spec", "dyn"].forEach(m => {
    const b = document.getElementById("mp-mode-" + m);
    if (b) b.classList.toggle("active", m === mode);
  });
  drawMonProMain();
}

function updateMonPro(pbRms, capRms) {
  const cvRta = document.getElementById("monProRtaCanvas");
  const cvMain = document.getElementById("monProMainCanvas");
  if (!cvMain || !cvMain.offsetParent) return;

  // 1. Dibujar RTA superior sincronizado
  if (cvRta) {
    const ctx = cvRta.getContext("2d"), W = cvRta.width, H = cvRta.height;
    ctx.clearRect(0, 0, W, H); ctx.font = "10px monospace"; ctx.textAlign = "center";
    const colW = (W - 60) / isoFreqs31.length;
    isoFreqs31.forEach((f, idx) => {
      const x = studioFreqToX(f, W);
      ctx.fillStyle = "#7c8ba3"; ctx.fillText(f >= 1000 ? (f/1000)+"K" : String(f), x, 12);
      const bw = Math.max(8, colW - 4), sH = (H - 24) / 32;
      for (let s = 0; s < 32; s++) {
        const act = s < Math.round(studioRtaLevels[idx]) || s === Math.round(studioRtaPeaks[idx]);
        ctx.fillStyle = act ? (s > 26 ? "#38bdf8" : "#2dd4bf") : "rgba(30,48,68,0.45)";
        ctx.fillRect(x - bw/2, H - 5 - (s+1)*sH, bw, Math.max(1.5, sH - 1.2));
      }
    });
  }

  // 2. Actualizar historiales de espectrograma y dinamica
  specHistory.unshift([...studioRtaLevels]);
  if (specHistory.length > 65) specHistory.pop();

  const rawRms = Array.isArray(capRms) ? Math.max(capRms[0], capRms[1]) : -90; const rmsDb = Math.max(-90, rawRms);
  const peakDb = rmsDb <= -85 ? -90 : (Array.isArray(pbRms) && pbRms.length ? Math.max(-90, Math.min(0, Math.max(...pbRms) + 6.5)) : rmsDb);
  const crest = Math.max(0, peakDb - rmsDb);
  dynHistory.push({rms: rmsDb, peak: peakDb});
  if (dynHistory.length > 140) dynHistory.shift();

  const tel = document.getElementById("monpro-telemetry");
  if (tel) tel.innerText = `Crest Factor: ${crest.toFixed(1)} dB | Peak: ${peakDb.toFixed(1)} dBFS | RMS: ${rmsDb.toFixed(1)} dBFS`;

  drawMonProMain();
}

function drawMonProMain() {
  const cv = document.getElementById("monProMainCanvas");
  if (!cv) return;
  const ctx = cv.getContext("2d"), W = cv.width, H = cv.height, pH = H - 22;
  ctx.clearRect(0, 0, W, H);
  ctx.font = "10px monospace";

  if (monProMode === "resp") {
    // MODO 1: Respuesta Global Acustica (Magnitud dB + Fase acumulada)
    ctx.textAlign = "center";
    isoFreqs31.forEach(f => {
      const x = studioFreqToX(f, W);
      ctx.strokeStyle = [100, 1000, 10000].includes(f) ? "rgba(148,163,184,0.4)" : "rgba(51,65,85,0.35)";
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, pH); ctx.stroke();
      if ([50, 100, 250, 500, 1000, 2500, 5000, 10000].includes(f)) {
        ctx.fillStyle = "#94a3b8"; ctx.fillText(f >= 1000 ? (f/1000)+"k" : f, x, H - 6);
      }
    });
    ctx.textAlign = "left";
    [-18, -12, -6, 0, 6, 12].forEach(db => {
      const y = 12 + ((12 - db) / 30) * (pH - 16);
      ctx.strokeStyle = db === 0 ? "#4ade80" : "rgba(51,65,85,0.3)";
      ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(W - 10, y); ctx.stroke();
      ctx.fillStyle = db === 0 ? "#86efac" : "#64748b"; ctx.fillText((db>0?"+":"")+db+"dB", 4, y + 3);
    });

    // Envolvente espectral viva de la musica sonando (cian translucido)
    ctx.beginPath();
    ctx.moveTo(studioFreqToX(isoFreqs31[0], W), pH);
    isoFreqs31.forEach((f, idx) => {
      const x = studioFreqToX(f, W);
      const norm = Math.max(0, Math.min(1, (studioRtaLevels[idx] || 0) / 32));
      const y = pH - norm * (pH - 22);
      ctx.lineTo(x, y);
    });
    ctx.lineTo(studioFreqToX(isoFreqs31[isoFreqs31.length - 1], W), pH);
    ctx.closePath();
    ctx.fillStyle = "rgba(56, 189, 248, 0.16)";
    ctx.fill();

    // Curva Fase Total (naranja punteada) y Magnitud Suma Total (blanca solida)
    ctx.save(); ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]); ctx.beginPath();
    for (let px = 42; px <= W - 14; px += 3) {
      const f = studioXToFreq(px, W);
      let phaseRad = 0;
      xover3State.forEach((w, wi) => {
        const ch = w.chs[0];
        const dlyMs = stripCache[ch] ? Number(stripCache[ch].delay || 0) : 0;
        if (w.hp.on && w.hp.freq > 20) phaseRad += (w.hp.order * 0.45) * Math.atan(w.hp.freq / f);
        if (w.lp.on && w.lp.freq < 20000) phaseRad -= (w.lp.order * 0.45) * Math.atan(f / w.lp.freq);
        phaseRad -= 2 * Math.PI * f * (dlyMs / 1000);
      });
      const wrapped = Math.atan2(Math.sin(phaseRad), Math.cos(phaseRad));
      const y = (pH / 2) - (wrapped / Math.PI) * (pH * 0.42);
      if (px === 42) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke(); ctx.restore();

    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.6; ctx.beginPath();
    for (let px = 42; px <= W - 14; px += 2) {
      const f = studioXToFreq(px, W);
      let linSum = 0;
      xover3State.forEach(w => {
        const ch = w.chs[0];
        const chGain = stripCache[ch] ? Number(stripCache[ch].gain || 0) : 0;
        let wayDb = xoverWayDb(w, f) + chGain;
        (studioAllBands[ch] || []).forEach(b => wayDb += bandGainAt(b, f));
        linSum += Math.pow(10, wayDb / 20);
      });
      const totDb = 20 * Math.log10(Math.max(1e-4, linSum));
      const y = Math.max(3, Math.min(pH - 3, 12 + ((12 - Math.max(-18, Math.min(12, totDb))) / 30) * (pH - 16)));
      if (px === 42) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke();
    ctx.fillStyle = "#ffffff"; ctx.fillText("━ Magnitud Suma Total (dB)", 52, 16);
    ctx.fillStyle = "#f59e0b"; ctx.fillText("┄ Fase Acumulada (-180°/+180°)", 235, 16);

  } else if (monProMode === "spec") {
    // MODO 2: Espectrograma / Cascada Tiempo-Frecuencia
    const rows = Math.max(1, specHistory.length);
    const rowH = pH / 65;
    const colW = (W - 56) / isoFreqs31.length;
    specHistory.forEach((slice, rIdx) => {
      slice.forEach((val, cIdx) => {
        const x = studioFreqToX(isoFreqs31[cIdx], W) - colW / 2;
        const norm = Math.max(0, Math.min(1, val / 32));
        const hue = Math.round((1 - norm) * 230);
        ctx.fillStyle = norm < 0.08 ? "#0b101b" : `hsl(${hue}, 90%, ${25 + norm * 35}%)`;
        ctx.fillRect(x, rIdx * rowH, Math.max(4, colW - 1), Math.ceil(rowH));
      });
    });
    ctx.textAlign = "center"; ctx.fillStyle = "#94a3b8";
    [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].forEach(f => {
      ctx.fillText(f >= 1000 ? (f/1000)+"k" : f, studioFreqToX(f, W), H - 6);
    });

  } else {
    // MODO 3: Historial Dinamica (Pico vs RMS)
    ctx.textAlign = "left";
    [0, -10, -20, -30, -40, -50, -60].forEach(db => {
      const y = ((0 - db) / 60) * pH;
      ctx.strokeStyle = "rgba(51,65,85,0.35)";
      ctx.beginPath(); ctx.moveTo(42, y); ctx.lineTo(W - 10, y); ctx.stroke();
      ctx.fillStyle = "#64748b"; ctx.fillText(db + "dB", 4, y + 3);
    });
    if (dynHistory.length > 1) {
      const stepX = (W - 56) / 140;
      ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2; ctx.beginPath();
      dynHistory.forEach((pt, i) => {
        const x = 44 + i * stepX, y = Math.max(2, Math.min(pH - 2, ((0 - Math.max(-60, pt.peak)) / 60) * pH));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();

      ctx.strokeStyle = "#4ade80"; ctx.lineWidth = 2.2; ctx.beginPath();
      dynHistory.forEach((pt, i) => {
        const x = 44 + i * stepX, y = Math.max(2, Math.min(pH - 2, ((0 - Math.max(-60, pt.rms)) / 60) * pH));
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }
    ctx.fillStyle = "#38bdf8"; ctx.fillText("━ Pico Instantáneo (dBFS)", 52, 16);
    ctx.fillStyle = "#4ade80"; ctx.fillText("━ Nivel RMS Medio (dBFS)", 230, 16);
  }
}


let monProSource = "dsp";
let liveMicTimer = null;

function setMonProSource(src) {
  monProSource = src;
  const bDsp = document.getElementById("mp-src-dsp");
  const bMic = document.getElementById("mp-src-mic");
  if (bDsp) bDsp.classList.toggle("on", src === "dsp");
  if (bMic) bMic.classList.toggle("on", src === "mic");

  if (src === "mic") {
    startLiveMicLoop();
  } else if (liveMicTimer) {
    clearTimeout(liveMicTimer);
    liveMicTimer = null;
  }
}

async function startLiveMicLoop() {
  if (monProSource !== "mic") return;
  const cvMain = document.getElementById("monProMainCanvas");
  if (cvMain && cvMain.offsetParent) {
    let mic = (document.getElementById("usb-mic-select") || {}).value || "";
    if (!mic) {
      try {
        const rD = await fetch("/api/room_eq/devices"), dD = await rD.json();
        if (dD.ok && dD.mics.length) mic = dD.mics[0].device;
      } catch (e) {}
    }
    const tel = document.getElementById("monpro-telemetry");
    if (!mic) {
      if (tel) tel.innerText = "Conecta un micrófono USB (UMIK-1) a la Raspberry Pi";
    } else {
      try {
        const r = await fetch("/api/room_eq/live_rta", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({mic})
        });
        const d = await r.json();
        if (d.ok && Array.isArray(d.bands)) {
          for (let i = 0; i < 30; i++) {
            const val = d.bands[i] || 0;
            studioRtaLevels[i] = val > studioRtaLevels[i] ? val : studioRtaLevels[i] * 0.7 + val * 0.3;
            studioRtaPeaks[i] = studioRtaLevels[i] > studioRtaPeaks[i] ? studioRtaLevels[i] : Math.max(0.5, studioRtaPeaks[i] - 0.15);
          }
          specHistory.unshift([...studioRtaLevels]);
          if (specHistory.length > 65) specHistory.pop();

          const crest = Math.max(0, d.peak_db - d.rms_db);
          dynHistory.push({rms: d.rms_db, peak: d.peak_db});
          if (dynHistory.length > 140) dynHistory.shift();

          if (tel) tel.innerText = `[MIC USB] Crest: ${crest.toFixed(1)} dB | Peak: ${d.peak_db.toFixed(1)} dBFS | RMS: ${d.rms_db.toFixed(1)} dBFS`;
          renderMonProCanvases();
        }
      } catch (e) {}
    }
  }
  if (monProSource === "mic") {
    liveMicTimer = setTimeout(startLiveMicLoop, 180);
  }
}

function renderMonProCanvases() {
  const cvRta = document.getElementById("monProRtaCanvas");
  if (cvRta) {
    const ctx = cvRta.getContext("2d"), W = cvRta.width, H = cvRta.height;
    ctx.clearRect(0, 0, W, H); ctx.font = "10px monospace"; ctx.textAlign = "center";
    const colW = (W - 60) / isoFreqs31.length;
    isoFreqs31.forEach((f, idx) => {
      const x = studioFreqToX(f, W);
      ctx.fillStyle = "#7c8ba3"; ctx.fillText(f >= 1000 ? (f/1000)+"K" : String(f), x, 12);
      const bw = Math.max(8, colW - 4), sH = (H - 24) / 32;
      for (let s = 0; s < 32; s++) {
        const act = s < Math.round(studioRtaLevels[idx]) || s === Math.round(studioRtaPeaks[idx]);
        ctx.fillStyle = act ? (s > 26 ? "#38bdf8" : "#2dd4bf") : "rgba(30,48,68,0.45)";
        ctx.fillRect(x - bw/2, H - 5 - (s+1)*sH, bw, Math.max(1.5, sH - 1.2));
      }
    });
  }
  drawMonProMain();
}


let studioEqMode = "peq";
let studioGeqGains = {0:new Array(30).fill(0),1:new Array(30).fill(0),2:new Array(30).fill(0),3:new Array(30).fill(0),4:new Array(30).fill(0),5:new Array(30).fill(0),6:new Array(30).fill(0),7:new Array(30).fill(0)};

function setStudioEqMode(mode) {
  studioEqMode = mode;
  document.getElementById("btn-eqmode-peq").classList.toggle("on", mode === "peq");
  document.getElementById("btn-eqmode-geq").classList.toggle("on", mode === "geq");
  document.getElementById("studio-peq-box").style.display = mode === "peq" ? "block" : "none";
  document.getElementById("studio-geq-box").style.display = mode === "geq" ? "block" : "none";
  document.getElementById("btn-studio-add").style.display = mode === "peq" ? "inline-block" : "none";
  document.getElementById("btn-studio-flat").style.display = mode === "geq" ? "inline-block" : "none";
  if (mode === "geq") {
    syncGeqFromBands();
    renderStudioGeq();
  } else {
    renderStudioBands();
  }
}

function syncGeqFromBands() {
  const arr = studioAllBands[studioActiveCh] || [];
  const gains = new Array(30).fill(0);
  arr.forEach(b => {
    if (b.enabled !== false && b.type === "Peaking") {
      let bestIdx = 0, bestDiff = 1e9;
      isoFreqs31.forEach((f, i) => {
        const d = Math.abs(Math.log2(f / b.freq));
        if (d < bestDiff) { bestDiff = d; bestIdx = i; }
      });
      if (bestDiff < 0.16) gains[bestIdx] = Math.max(-12, Math.min(12, Number(b.gain) || 0));
    }
  });
  studioGeqGains[studioActiveCh] = gains;
}

function renderStudioGeq() {
  const wrap = document.getElementById("studio-geq-sliders");
  if (!wrap) return;
  const gains = studioGeqGains[studioActiveCh] || new Array(30).fill(0);
  wrap.innerHTML = isoFreqs31.map((f, idx) => {
    const g = gains[idx] || 0;
    const lbl = f >= 1000 ? (f / 1000) + "k" : String(f);
    return `<div class="geq-col">
      <span class="geq-val" id="geq-v-${idx}">${g === 0 ? "0" : (g > 0 ? "+" + g.toFixed(1) : g.toFixed(1))}</span>
      <div class="geq-fader-wrap">
        <input type="range" class="geq-fader" min="-12" max="12" step="0.5" value="${g}" oninput="onGeqSlide(${idx}, this.value)">
      </div>
      <span class="geq-lbl">${lbl}</span>
    </div>`;
  }).join("");
}

function onGeqSlide(idx, val) {
  const g = parseFloat(val) || 0;
  studioGeqGains[studioActiveCh][idx] = g;
  const vEl = document.getElementById("geq-v-" + idx);
  if (vEl) vEl.innerText = g === 0 ? "0" : (g > 0 ? "+" + g.toFixed(1) : g.toFixed(1));
  pushGeqToBands();
}

function resetStudioGeq() {
  studioGeqGains[studioActiveCh] = new Array(30).fill(0);
  renderStudioGeq();
  pushGeqToBands();
}

function pushGeqToBands() {
  const gains = studioGeqGains[studioActiveCh];
  const bands = [];
  gains.forEach((g, idx) => {
    if (Math.abs(g) >= 0.1) {
      bands.push({type: "Peaking", freq: isoFreqs31[idx], gain: g, q: 4.32});
    }
  });
  studioAllBands[studioActiveCh] = bands;
  renderStudioBands();
  scheduleStudioAutoSave();
}

let dynActive = {sub: false, comp: false, gate: false, loud: false};
function toggleDynModule(m) {
  dynActive[m] = !dynActive[m];
  const b = document.getElementById("dyn-" + m + "-on");
  if (b) { b.classList.toggle("on", dynActive[m]); b.innerText = dynActive[m] ? "ACTIVO" : "BYPASS"; }
  saveDynamics();
}
function updDynLabels() {
  const g = id => document.getElementById(id);
  if (!g("dyn-sub-freq")) return;
  g("lbl-sub-freq").innerText = g("dyn-sub-freq").value + " Hz";
  g("lbl-comp-thr").innerText = Number(g("dyn-comp-thr").value).toFixed(1) + " dB";
  g("lbl-comp-rat").innerText = Number(g("dyn-comp-rat").value).toFixed(1) + " : 1";
  g("lbl-comp-att").innerText = g("dyn-comp-att").value + " ms";
  g("lbl-comp-rel").innerText = g("dyn-comp-rel").value + " ms";
  g("lbl-comp-mak").innerText = "+" + Number(g("dyn-comp-mak").value).toFixed(1) + " dB";
  g("lbl-gate-thr").innerText = g("dyn-gate-thr").value + " dB";
  g("lbl-gate-att").innerText = g("dyn-gate-att").value + " dB";
  g("lbl-gate-attk").innerText = g("dyn-gate-attk").value + " ms";
  g("lbl-gate-rel").innerText = g("dyn-gate-rel").value + " ms";
  g("lbl-loud-ref").innerText = g("dyn-loud-ref").value + " dB";
  g("lbl-loud-low").innerText = "+" + Number(g("dyn-loud-low").value).toFixed(1) + " dB";
  g("lbl-loud-high").innerText = "+" + Number(g("dyn-loud-high").value).toFixed(1) + " dB"; drawDynamicsCharts(); drawDynamicsCharts();
}
async function loadDynamics() {
  const r = await fetch("/api/dynamics"), d = await r.json(); if (!d.ok) return;
  const g = id => document.getElementById(id);
  dynActive = {sub: d.subsonic.on, comp: d.comp.on, gate: d.gate.on, loud: d.loudness.on};
  ["sub","comp","gate","loud"].forEach(m => { const b = g("dyn-"+m+"-on"); if (b) { b.classList.toggle("on", dynActive[m]); b.innerText = dynActive[m] ? "ACTIVO" : "BYPASS"; } });
  g("dyn-sub-freq").value = d.subsonic.freq; g("dyn-sub-order").value = d.subsonic.order;
  g("dyn-comp-thr").value = d.comp.threshold; g("dyn-comp-rat").value = d.comp.ratio; g("dyn-comp-att").value = d.comp.attack; g("dyn-comp-rel").value = d.comp.release; g("dyn-comp-mak").value = d.comp.makeup; g("dyn-comp-clip").checked = d.comp.soft_clip;
  g("dyn-gate-thr").value = d.gate.threshold; g("dyn-gate-att").value = d.gate.attenuation; g("dyn-gate-attk").value = d.gate.attack; g("dyn-gate-rel").value = d.gate.release;
  g("dyn-loud-ref").value = d.loudness.ref_level; g("dyn-loud-low").value = d.loudness.low_boost; g("dyn-loud-high").value = d.loudness.high_boost;
  updDynLabels();
}
async function saveDynamics() {
  const g = id => document.getElementById(id), msg = g("dyn-msg");
  if (msg) msg.innerText = "Aplicando...";
  const payload = {
    subsonic: {on: dynActive.sub, freq: g("dyn-sub-freq").value, order: g("dyn-sub-order").value},
    comp: {on: dynActive.comp, threshold: g("dyn-comp-thr").value, ratio: g("dyn-comp-rat").value, attack: g("dyn-comp-att").value, release: g("dyn-comp-rel").value, makeup: g("dyn-comp-mak").value, soft_clip: g("dyn-comp-clip").checked},
    gate: {on: dynActive.gate, threshold: g("dyn-gate-thr").value, attenuation: g("dyn-gate-att").value, attack: g("dyn-gate-attk").value, release: g("dyn-gate-rel").value},
    loudness: {on: dynActive.loud, ref_level: g("dyn-loud-ref").value, low_boost: g("dyn-loud-low").value, high_boost: g("dyn-loud-high").value}
  };
  const r = await fetch("/api/dynamics", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)}), d = await r.json();
  if (msg) msg.innerText = d.ok ? "✓ Aplicado en CamillaDSP" : ("Error: " + d.error);
}


function drawDynamicsCharts(liveInDb = null) {
  const g = id => document.getElementById(id);
  const cSub = g("cvDynSub");
  if (!cSub) return;
  const inLvl = liveInDb !== null ? Math.max(-90, liveInDb) : Math.max(-90, Math.max(vuInputLevels[0] || -90, vuInputLevels[1] || -90));

  const ctxS = cSub.getContext("2d"), Ws = cSub.width, Hs = cSub.height;
  ctxS.clearRect(0, 0, Ws, Hs); ctxS.font = "9px monospace"; ctxS.fillStyle = "#64748b";
  [15, 20, 30, 50, 80].forEach(f => {
    const x = 24 + Math.log10(f / 10) * (Ws - 34);
    ctxS.strokeStyle = "rgba(51,65,85,0.4)"; ctxS.beginPath(); ctxS.moveTo(x, 8); ctxS.lineTo(x, Hs - 16); ctxS.stroke();
    ctxS.fillText(f + "Hz", x - 10, Hs - 4);
  });
  const fc = Number(g("dyn-sub-freq").value) || 22, ord = Number(g("dyn-sub-order").value) || 4;
  ctxS.strokeStyle = dynActive.sub ? "#f87171" : "#94a3b8"; ctxS.lineWidth = 2.2; ctxS.beginPath();
  for (let px = 24; px <= Ws - 10; px += 2) {
    const f = 10 * Math.pow(10, (px - 24) / (Ws - 34));
    const db = Math.max(-36, 20 * Math.log10(Math.max(1e-4, 1 / Math.sqrt(1 + Math.pow(fc / f, 2 * ord)))));
    const y = 12 + (-db / 36) * (Hs - 30);
    if (px === 24) ctxS.moveTo(px, y); else ctxS.lineTo(px, y);
  }
  ctxS.stroke();

  const cComp = g("cvDynComp");
  if (cComp) {
    const ctx = cComp.getContext("2d"), W = cComp.width, H = cComp.height, pL = 26, pB = H - 16, pW = W - 36, pH = H - 26;
    ctx.clearRect(0, 0, W, H); ctx.strokeStyle = "rgba(148,163,184,0.3)"; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(pL, pB); ctx.lineTo(pL + pW, pB - pH); ctx.stroke(); ctx.setLineDash([]);
    const thr = Number(g("dyn-comp-thr").value), rat = Number(g("dyn-comp-rat").value), mak = Number(g("dyn-comp-mak").value), clip = g("dyn-comp-clip").checked;
    const compOut = x => { const y = (x <= thr ? x : thr + (x - thr) / rat) + mak; return clip ? Math.min(0, y) : Math.min(6, y); };
    ctx.strokeStyle = dynActive.comp ? "#38bdf8" : "#94a3b8"; ctx.lineWidth = 2.2; ctx.beginPath();
    for (let d = -60; d <= 0; d += 1) { const x = pL + ((d + 60) / 60) * pW, y = pB - ((Math.max(-60, compOut(d)) + 60) / 60) * pH; if (d === -60) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
    const cl = Math.max(-60, Math.min(0, inLvl));
    ctx.beginPath(); ctx.arc(pL + ((cl + 60) / 60) * pW, pB - ((Math.max(-60, compOut(cl)) + 60) / 60) * pH, 4.5, 0, Math.PI * 2); ctx.fillStyle = "#fbbf24"; ctx.fill();
    ctx.fillStyle = "#64748b"; ctx.font = "9px monospace"; ctx.fillText("IN -> OUT (dBFS)", pL + 4, 12);
  }

  const cGate = g("cvDynGate");
  if (cGate) {
    const ctx = cGate.getContext("2d"), W = cGate.width, H = cGate.height, pL = 26, pB = H - 16, pW = W - 36, pH = H - 26;
    ctx.clearRect(0, 0, W, H); ctx.strokeStyle = "rgba(148,163,184,0.3)"; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(pL, pB); ctx.lineTo(pL + pW, pB - pH); ctx.stroke(); ctx.setLineDash([]);
    const thr = Number(g("dyn-gate-thr").value), att = Number(g("dyn-gate-att").value);
    const gateOut = x => x >= thr ? x : Math.max(-90, x + att);
    ctx.strokeStyle = dynActive.gate ? "#4ade80" : "#94a3b8"; ctx.lineWidth = 2.2; ctx.beginPath();
    for (let d = -90; d <= -10; d += 1) { const x = pL + ((d + 90) / 80) * pW, y = pB - ((gateOut(d) + 90) / 80) * pH; if (d === -90) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
    const clIn = Math.max(-90, Math.min(-10, inLvl));
    ctx.beginPath(); ctx.arc(pL + ((clIn + 90) / 80) * pW, pB - ((gateOut(clIn) + 90) / 80) * pH, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = clIn >= thr ? "#4ade80" : "#f87171"; ctx.fill();
    ctx.fillStyle = "#64748b"; ctx.font = "9px monospace"; ctx.fillText("GATE (-90..-10dB)", pL + 4, 12);
  }

  const cLoud = g("cvDynLoud");
  if (cLoud) {
    const ctx = cLoud.getContext("2d"), W = cLoud.width, H = cLoud.height, zY = H * 0.68;
    ctx.clearRect(0, 0, W, H); ctx.strokeStyle = "rgba(148,163,184,0.3)";
    ctx.beginPath(); ctx.moveTo(16, zY); ctx.lineTo(W - 10, zY); ctx.stroke();
    const lowB = Number(g("dyn-loud-low").value), highB = Number(g("dyn-loud-high").value);
    ctx.strokeStyle = dynActive.loud ? "#fbbf24" : "#94a3b8"; ctx.lineWidth = 2.2; ctx.beginPath();
    for (let px = 16; px <= W - 10; px += 2) {
      const f = 20 * Math.pow(1000, (px - 16) / (W - 26));
      let boost = 0;
      if (f < 250) boost = lowB * Math.pow((Math.log10(250) - Math.log10(f)) / Math.log10(12.5), 1.4);
      else if (f > 2500) boost = highB * Math.pow((Math.log10(f) - Math.log10(2500)) / Math.log10(8), 1.3);
      const y = zY - (boost / 12) * (zY - 12);
      if (px === 16) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke(); ctx.fillStyle = "#64748b"; ctx.font = "9px monospace"; ctx.fillText("FLETCHER-MUNSON", 20, 12);
  }
}

let fxActive = {ms: false, color: false, cf: false, tilt: false};
function switchRackBank(bank) {
  document.getElementById("btn-rack-dyn").classList.toggle("on", bank === "dyn");
  document.getElementById("btn-rack-daw").classList.toggle("on", bank === "daw");
  if (document.getElementById("btn-rack-mat")) document.getElementById("btn-rack-mat").classList.toggle("on", bank === "mat");
  document.getElementById("rack-bank-dyn").style.display = bank === "dyn" ? "grid" : "none";
  document.getElementById("rack-bank-daw").style.display = bank === "daw" ? "grid" : "none";
  if (document.getElementById("rack-bank-mat")) document.getElementById("rack-bank-mat").style.display = bank === "mat" ? "block" : "none";
  if (bank === "mat") { renderRoutingMatrix(); loadRoutingMatrix(); }
  if (bank === "daw") { loadFxRack(); }
}
function toggleFxMod(m) {
  fxActive[m] = !fxActive[m];
  const b = document.getElementById("fx-" + m + "-on");
  if (b) { b.classList.toggle("on", fxActive[m]); b.innerText = fxActive[m] ? "ACTIVO" : "BYPASS"; }
  saveFxRack();
}
function updFxLabels() {
  const g = id => document.getElementById(id);
  if (!g("fx-ms-width")) return;
  g("lbl-ms-width").innerText = g("fx-ms-width").value + " %";
  g("lbl-ms-mid").innerText = (Number(g("fx-ms-mid").value) > 0 ? "+" : "") + Number(g("fx-ms-mid").value).toFixed(1) + " dB";
  g("lbl-ms-side").innerText = (Number(g("fx-ms-side").value) > 0 ? "+" : "") + Number(g("fx-ms-side").value).toFixed(1) + " dB";
  g("lbl-color-drive").innerText = g("fx-color-drive").value + " %";
  g("lbl-cf-amt").innerText = g("fx-cf-amt").value + " %";
  if (g("lbl-tilt-slope")) { const s = Number(g("fx-tilt-slope").value); g("lbl-tilt-slope").innerText = (s > 0 ? "+" : "") + s.toFixed(1) + " dB"; g("lbl-tilt-air").innerText = "+" + Number(g("fx-tilt-air").value).toFixed(1) + " dB"; }
}
async function loadFxRack() {
  const r = await fetch("/api/fx_rack/state"), d = await r.json(); if (!d.ok) return;
  fxActive = {ms: d.ms.on, color: d.color.on, cf: d.crossfeed.on, tilt: !!(d.tilt && d.tilt.on)}; if (d.tilt && document.getElementById("fx-tilt-slope")) { document.getElementById("fx-tilt-slope").value = d.tilt.slope; document.getElementById("fx-tilt-air").value = d.tilt.air; }
  ["ms","color","cf","tilt"].forEach(m => { const b = document.getElementById("fx-"+m+"-on"); if (b) { b.classList.toggle("on", fxActive[m]); b.innerText = fxActive[m] ? "ACTIVO" : "BYPASS"; } });
  updFxLabels();
}
async function saveFxRack() {
  const g = id => document.getElementById(id), msg = g("dyn-msg");
  if (msg) msg.innerText = "Aplicando Add-ins DAW...";
  const payload = {
    ms: {on: fxActive.ms, width: g("fx-ms-width").value, mid_gain: g("fx-ms-mid").value, side_gain: g("fx-ms-side").value},
    color: {on: fxActive.color, mode: g("fx-color-mode").value, drive: g("fx-color-drive").value},
    crossfeed: {on: fxActive.cf, amount: g("fx-cf-amt").value},
    tilt: {on: fxActive.tilt, slope: g("fx-tilt-slope").value, air: g("fx-tilt-air").value}
  };
  const r = await fetch("/api/fx_rack/state", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload)}), d = await r.json();
  if (msg) msg.innerText = d.ok ? "✓ Add-ins DAW aplicados en CamillaDSP" : ("Error: " + d.error);
}


const MATRIX_ROWS = [
  {id: "sub",   label: "1. Filtro Subsónico (15–45 Hz)"},
  {id: "comp",  label: "2. Compresor / Limitador Dinámico"},
  {id: "gate",  label: "3. Expansor / Puerta de Ruido"},
  {id: "loud",  label: "4. Loudness Fisiológico"},
  {id: "color", label: "5. Color Analógico (Triodo / Cinta)"},
  {id: "tilt",  label: "6. Tilt EQ & Excitador de Aire 12 kHz"}
];
let routingMatrix = {};

function renderRoutingMatrix() {
  const tb = document.getElementById("fx-matrix-tbody");
  if (!tb) return;
  tb.innerHTML = MATRIX_ROWS.map(r => {
    const row = routingMatrix[r.id] || {pre: true, w: false, m: false, t: false};
    return `<tr style="border-bottom:1px solid #1e293b;">
      <td style="text-align:left;padding:7px 8px;color:#e2e8f0;font-weight:500;">${r.label}</td>
      <td><input type="checkbox" ${row.pre ? "checked" : ""} onchange="routingMatrix['${r.id}'].pre=this.checked"></td>
      <td><input type="checkbox" ${row.w ? "checked" : ""} onchange="routingMatrix['${r.id}'].w=this.checked"></td>
      <td><input type="checkbox" ${row.m ? "checked" : ""} onchange="routingMatrix['${r.id}'].m=this.checked"></td>
      <td><input type="checkbox" ${row.t ? "checked" : ""} onchange="routingMatrix['${r.id}'].t=this.checked"></td>
    </tr>`;
  }).join("");
}

async function loadRoutingMatrix() {
  try {
    const r = await fetch("/api/fx_rack/matrix"), d = await r.json();
    if (d.ok) { routingMatrix = d.matrix; renderRoutingMatrix(); }
  } catch (e) {}
}

function presetRoutingMatrix(mode) {
  if (mode === "global") {
    MATRIX_ROWS.forEach(r => routingMatrix[r.id] = {pre: true, w: false, m: false, t: false});
  } else if (mode === "multivia") {
    routingMatrix = {
      sub:   {pre: false, w: true,  m: false, t: false},
      comp:  {pre: false, w: true,  m: false, t: true},
      gate:  {pre: true,  w: false, m: false, t: false},
      loud:  {pre: true,  w: false, m: false, t: false},
      color: {pre: false, w: true,  m: true,  t: false},
      tilt:  {pre: false, w: false, m: false, t: true}
    };
  }
  renderRoutingMatrix();
  saveRoutingMatrix();
}

async function saveRoutingMatrix() {
  const msg = document.getElementById("dyn-msg");
  if (msg) msg.innerText = "Aplicando matriz de ruteo por vía...";
  try {
    const r = await fetch("/api/fx_rack/matrix", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({matrix: routingMatrix})
    }), d = await r.json();
    if (msg) msg.innerText = d.ok ? "✓ Matriz de ruteo por vía aplicada en CamillaDSP" : ("Error: " + d.error);
  } catch (e) {
    if (msg) msg.innerText = "Error aplicando matriz";
  }
}

let firSlotsCache = [];
async function loadFirSlotsUi() {
  try {
    const r = await fetch("/api/fir/profiles_cfg"), d = await r.json();
    if (!d.ok) return;
    firSlotsCache = d.slots || [];
    const grid = document.getElementById("fir-profiles-grid");
    if (grid) {
      grid.innerHTML = firSlotsCache.map(s =>
        `<button class="focusable fir-prof-btn" id="prof-${s.id}" style="padding:7px 8px;font-size:0.78rem;" onclick="setFirProfile('${s.id}')" title="${s.filename}">${s.label}</button>`
      ).join("");
    }
    const ed = document.getElementById("fir-slots-editor");
    if (ed) {
      const wavs = d.wavs || [];
      ed.innerHTML = firSlotsCache.map((s, idx) => {
        const opts = wavs.map(w => `<option value="${w}" ${w === s.filename ? "selected" : ""}>${w}</option>`).join("");
        return `<div style="display:grid;grid-template-columns:110px 1fr;gap:6px;background:rgba(0,0,0,0.28);padding:7px;border-radius:6px;border:1px solid #1e293b;">
          <input type="text" id="fir-lbl-${idx}" value="${s.label}" placeholder="Nombre botón" style="background:#0b101b;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:4px 6px;font-size:0.76rem;">
          <select id="fir-wav-${idx}" style="background:#0b101b;color:#38bdf8;border:1px solid #334155;border-radius:4px;padding:4px 6px;font-size:0.74rem;">${opts}</select>
        </div>`;
      }).join("");
    }
    if (typeof syncFirProfileState === "function") syncFirProfileState();
  } catch (e) {}
}

async function saveFirSlotsCfg() {
  const msg = document.getElementById("fir-slots-msg");
  const updated = firSlotsCache.map((s, idx) => ({
    id: s.id,
    label: (document.getElementById("fir-lbl-" + idx)?.value || s.label).trim(),
    filename: document.getElementById("fir-wav-" + idx)?.value || s.filename
  }));
  const r = await fetch("/api/fir/profiles_cfg", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({slots: updated})
  }), d = await r.json();
  if (d.ok) {
    if (msg) msg.innerText = "✓ Perfiles FIR guardados y actualizados en Escucha";
    loadFirSlotsUi();
  }
}

document.addEventListener("DOMContentLoaded", () => { loadFirSlotsUi(); });


let lastReviewKey = "";
async function fetchAlbumReview(artist, album, title) {
  const key = (artist + "|" + album).toLowerCase().trim();
  if (!key || key === "|" || key === lastReviewKey || artist.includes("Esperando")) return;
  lastReviewKey = key;
  const txtEl = document.getElementById("album-review-text");
  const srcEl = document.getElementById("album-review-src");
  const titEl = document.getElementById("album-review-title");
  if (txtEl) txtEl.innerText = "Buscando reseña y datos editoriales del álbum...";
  try {
    const q = `artist=${encodeURIComponent(artist)}&album=${encodeURIComponent(album)}&title=${encodeURIComponent(title)}`;
    const r = await fetch("/api/media/review?" + q), d = await r.json();
    if (d.ok && txtEl) {
      if (titEl) titEl.innerText = (d.headline || album || "RESEÑA DEL ÁLBUM").toUpperCase();
      if (srcEl) srcEl.innerText = d.source || "Editorial";
      txtEl.innerText = d.review || "";
    }
  } catch (e) {}
}

const PIPE_COLORS = {
  input: "#0284c7", mixer: "#6366f1", xover: "#f59e0b", fir: "#10b981",
  filter: "#0ea5e9", addin: "#ec4899", delay: "#8b5cf6", gain: "#64748b", output: "#14b8a6"
};

function toggleYamlInspector() {
  const b = document.getElementById("camilla-yaml-box");
  if (b) b.style.display = b.style.display === "none" ? "block" : "none";
}

async function loadCamillaInspector() {
  const board = document.getElementById("camilla-pipeline-board");
  const pgrid = document.getElementById("camilla-params-grid");
  const ybox = document.getElementById("camilla-yaml-box");
  if (!board && !pgrid) return;
  try {
    const r = await fetch("/api/camilla/pipeline_inspector"), d = await r.json();
    if (!d.ok) return;
    if (board) {
      board.innerHTML = (d.channels || []).map(chObj => {
        const blocksHtml = (chObj.blocks || []).map(b => {
          const col = PIPE_COLORS[b.kind] || "#334155";
          const lns = (b.lines || []).map(x => `<div style="font-size:0.68rem;color:#cbd5e1;white-space:nowrap;">${x}</div>`).join("");
          return `<div style="min-width:105px;background:#0b1120;border:1px solid ${col};border-top:3px solid ${col};border-radius:6px;padding:6px 8px;flex-shrink:0;">
            <div style="font-size:0.72rem;font-weight:700;color:#f8fafc;margin-bottom:3px;white-space:nowrap;">${b.title}</div>${lns}</div>`;
        }).join(`<div style="color:#475569;font-weight:bold;align-self:center;">➔</div>`);
        return `<div style="display:flex;align-items:stretch;gap:6px;background:rgba(0,0,0,0.28);padding:6px;border-radius:8px;border:1px solid #1e293b;">
          <div style="writing-mode:vertical-rl;transform:rotate(180deg);background:#0f172a;color:#38bdf8;font-weight:700;font-size:0.72rem;padding:6px 4px;border-radius:5px;text-align:center;border:1px solid #1e293b;">Channel ${chObj.ch}</div>
          <div style="display:flex;align-items:center;gap:6px;overflow-x:auto;">${blocksHtml}</div></div>`;
      }).join("");
    }
    if (pgrid && d.params) {
      const p = d.params;
      const items = [
        ["Estado Motor", p.state], ["Frecuencia Maestra", `${p.samplerate} Hz`],
        ["Reloj Captura", `${p.capture_rate} Hz`], ["Chunksize / Queue", `${p.chunksize} / ${p.queuelimit}`],
        ["Captura ALSA", `${p.capture_dev} (${p.capture_fmt})`], ["Salida DAC", `${p.playback_dev} (${p.playback_fmt})`],
        ["Nivel Búfer", `${p.buffer_level}`], ["Rate Adjust", `${p.rate_adjust}`],
        ["Clipped Samples", `${p.clipped_samples}`], ["Filtros Definidos", `${p.total_filters}`]
      ];
      pgrid.innerHTML = items.map(([k, v]) =>
        `<div style="background:rgba(0,0,0,0.28);border:1px solid #1e293b;border-radius:6px;padding:7px 9px;">
          <div style="font-size:0.68rem;color:#94a3b8;text-transform:uppercase;">${k}</div>
          <div style="font-size:0.82rem;color:#38bdf8;font-weight:700;font-family:monospace;margin-top:2px;">${v}</div></div>`
      ).join("");
      if (ybox) ybox.textContent = p.yaml_text || "";
    }
  } catch (e) {}
}
document.addEventListener("DOMContentLoaded", () => { loadCamillaInspector(); });

function applySkin(skin) {
  document.body.classList.remove("retro", "skin-rack", "skin-vintage", "skin-glass", "skin-mcintosh", "skin-braun", "skin-daylight");
  if (skin === "vintage") {
    document.body.classList.add("retro", "skin-vintage");
    if (typeof startAnalogVuAnimation === "function") startAnalogVuAnimation();
  } else {
    if (typeof vuAnimationFrame !== "undefined" && vuAnimationFrame !== null) {
      cancelAnimationFrame(vuAnimationFrame);
      vuAnimationFrame = null;
    }
    if (skin && skin !== "lab") document.body.classList.add("skin-" + skin);
  }
  localStorage.setItem("dsp_skin", skin || "lab");
  const s = document.getElementById("skinSelector");
  if (s && s.value !== skin) s.value = skin;
}
document.addEventListener("DOMContentLoaded", () => { applySkin(localStorage.getItem("dsp_skin") || "lab"); });


let peqPresetsCache = [];
async function loadPeqPresetsUi() {
  const sel = document.getElementById("peqPresetSelect");
  if (!sel || peqPresetsCache.length) return;
  try {
    const r = await fetch("/api/peq/presets"), d = await r.json();
    if (d.ok && d.presets) {
      peqPresetsCache = d.presets;
      sel.innerHTML = `<option value="">-- Curvas AutoEq / Altavoces --</option>` +
        peqPresetsCache.map(p => `<option value="${p.id}">[${p.cat}] ${p.name}</option>`).join("");
    }
  } catch (e) {}
}

function applyPeqPreset() {
  const sel = document.getElementById("peqPresetSelect");
  if (!sel || !sel.value) return;
  const p = peqPresetsCache.find(x => x.id === sel.value);
  if (!p || !p.bands) return;
  peqBands = p.bands.map(b => ({
    type: b.type || "Peaking",
    freq: Number(b.freq) || 100,
    gain: Number(b.gain) || 0,
    q: Number(b.q) || 1.41,
    enabled: true
  }));
  selectedPeqIdx = 0;
  renderPeq();
}

function setPeqFlat() {
  peqBands = [{type: "Peaking", freq: 1000, gain: 0.0, q: 1.41, enabled: true}];
  selectedPeqIdx = 0;
  const sel = document.getElementById("peqPresetSelect");
  if (sel) sel.value = "";
  renderPeq();
}

let peqLibraryState = {profiles: [], custom: [], defaults: {}};

async function refreshPeqLibrary() {
  try {
    const r = await fetch("/api/peq/library"), d = await r.json();
    if (!d.ok) return;
    peqLibraryState = d;
    peqPresetsCache = d.profiles || [];
    const sel = document.getElementById("peqPresetSelect");
    if (sel) {
      sel.innerHTML = `<option value="">-- Curvas AutoEq / Mis Drivers --</option>` +
        peqPresetsCache.map(p => `<option value="${p.id}">[${p.cat}] ${p.name}</option>`).join("");
    }
    const defGrid = document.getElementById("peq-defaults-grid");
    if (defGrid) {
      const channels = studioOutputChannels();
      defGrid.innerHTML = channels.map(chIdx => {
        const curId = (d.defaults || {})[String(chIdx)] || "";
        const opts = `<option value="">-- Sin predeterminada --</option>` +
          peqPresetsCache.map(p => `<option value="${p.id}" ${p.id === curId ? "selected" : ""}>[${p.cat}] ${p.name}</option>`).join("");
        return `<div style="display:flex;flex-direction:column;gap:2px;">
          <span style="font-size:0.7rem;color:#94a3b8;">${outputNameForChannel(chIdx)}</span>
          <select onchange="saveChannelDefaultPeq(${chIdx}, this.value)" style="background:#0b101b;color:#e2e8f0;border:1px solid #334155;border-radius:4px;padding:3px 5px;font-size:0.72rem;">${opts}</select>
        </div>`;
      }).join("");
    }
    const clist = document.getElementById("peq-custom-list");
    if (clist) {
      clist.innerHTML = (d.custom || []).length
        ? d.custom.map(c => `<div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid #1e293b;">
            <span style="color:#cbd5e1;">[${c.cat}] ${c.name} (${c.bands.length} bandas)</span>
            <button onclick="deleteCustomPeq('${c.id}')" style="background:#7f1d1d;color:#fecaca;border:none;border-radius:4px;padding:2px 6px;cursor:pointer;font-size:0.68rem;">Borrar</button>
          </div>`).join("")
        : `<span style="color:#64748b;">Aún no has guardado curvas personalizadas de drivers.</span>`;
    }
  } catch (e) {}
}

async function saveCurrentPeqToLibrary() {
  if (!peqBands || !peqBands.length) return;
  const name = prompt("Nombre para guardar esta curva de driver / canal (ej. Tweeter AMT L - Ref):");
  if (!name) return;
  const r = await fetch("/api/peq/library", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({action: "save_profile", cat: "Mi Driver", name, bands: peqBands})
  }), d = await r.json();
  if (d.ok) {
    peqPresetsCache = [];
    await refreshPeqLibrary();
    alert("Curva guardada en tu biblioteca personal.");
  }
}

function readRewTxtFile(inp) {
  const f = inp.files && inp.files[0];
  if (!f) return;
  if (!document.getElementById("rew-imp-name").value) {
    document.getElementById("rew-imp-name").value = f.name.replace(/\.txt$/i, "");
  }
  const rd = new FileReader();
  rd.onload = e => { document.getElementById("rew-imp-text").value = e.target.result || ""; };
  rd.readAsText(f);
}

async function importRewCurve() {
  const name = document.getElementById("rew-imp-name")?.value || "";
  const rew_text = document.getElementById("rew-imp-text")?.value || "";
  const msg = document.getElementById("rew-imp-msg");
  const r = await fetch("/api/peq/library", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({action: "import_rew", name, rew_text})
  }), d = await r.json();
  if (msg) msg.innerText = d.ok ? `Importadas ${d.count} bandas desde REW` : (d.error || "Error");
  if (d.ok) { peqPresetsCache = []; refreshPeqLibrary(); }
}

async function deleteCustomPeq(id) {
  await fetch("/api/peq/library", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({action: "delete_profile", id})
  });
  peqPresetsCache = [];
  refreshPeqLibrary();
}

async function saveChannelDefaultPeq(chIdx, profId) {
  const defs = Object.assign({}, peqLibraryState.defaults || {});
  defs[String(chIdx)] = profId;
  peqLibraryState.defaults = defs;
  await fetch("/api/peq/library", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({action: "save_defaults", defaults: defs})
  });
}

async function applyAllDefaultPeqs() {
  const defs = peqLibraryState.defaults || {};
  const activeChannels = new Set(studioOutputChannels());
  const msg = document.getElementById("rew-imp-msg");
  if (msg) msg.innerText = "Aplicando curvas predeterminadas por canal...";
  for (const [chStr, profId] of Object.entries(defs)) {
    const channel = Number(chStr);
    if (!profId || !activeChannels.has(channel)) continue;
    const p = peqPresetsCache.find(x => x.id === profId);
    if (!p) continue;
    try {
      await saveChannelPeq(channel, p.bands);
    } catch (error) {
      if (msg) msg.innerText = `Error en ${outputNameForChannel(channel)}: ${error.message}`;
      return;
    }
  }
  if (msg) msg.innerText = "Curvas predeterminadas aplicadas en CamillaDSP y active_config.yml";
  if (typeof loadCamillaInspector === "function") loadCamillaInspector();
}

document.addEventListener("DOMContentLoaded", () => { refreshPeqLibrary(); });

// --- Calibracion Microfono UMIK-1 ---
async function loadUmikCalStatus() {
  try {
    const r = await fetch("/api/mic/calibration"), d = await r.json();
    const b = document.getElementById("umik-cal-badge");
    const rs = document.getElementById("rew-umik-status");
    const txt = (d.ok && d.loaded) ? `✓ ${d.filename} (${d.points} pts)` : "Sin fichero cargado";
    if (b) { b.innerText = txt; b.style.color = d.loaded ? "#4ade80" : "#94a3b8"; }
    if (rs) rs.innerText = (d.ok && d.loaded) ? `Mic Cal: ${d.filename}` : "Mic Cal: Sin archivo";
  } catch (e) {}
}

function uploadUmikCalFile(inp) {
  const f = inp.files && inp.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = async e => {
    const msg = document.getElementById("umik-cal-msg");
    if (msg) msg.innerText = "Subiendo calibración...";
    const r = await fetch("/api/mic/calibration", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({filename: f.name, cal_text: e.target.result || ""})
    }), d = await r.json();
    if (msg) msg.innerText = d.ok ? `✓ Calibración cargada (${d.min_hz} Hz – ${d.max_hz} Hz)` : (d.error || "Error");
    loadUmikCalStatus();
  };
  rd.readAsText(f);
}

async function clearUmikCal() {
  await fetch("/api/mic/calibration", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({clear: true})
  });
  const msg = document.getElementById("umik-cal-msg");
  if (msg) msg.innerText = "Fichero de calibración eliminado.";
  loadUmikCalStatus();
}

// --- Sincronizacion total al cambiar numero de vias (2, 3 o 4 vias) ---
let activeWaysCount = 3;
const _origApplyTopology = (typeof applyTopologyToUI === "function") ? applyTopologyToUI : null;
applyTopologyToUI = function(ways, topology = {}) {
  activeWaysCount = Number(ways) || 3;
  if (Array.isArray(topology.outputs)) stripNames = topology.outputs.slice();
  const sb = document.getElementById("strips-board");
  if (sb) sb.innerHTML = "";
  const ab = document.getElementById("align-list");
  const stTabs = document.getElementById("studio-ch-tabs"); if (stTabs) stTabs.innerHTML = "";
  if (ab) ab.innerHTML = "";
  if (_origApplyTopology) _origApplyTopology(ways, topology);
  if (typeof renderRoutingMatrix === "function") renderRoutingMatrix();
  if (typeof refreshPeqLibrary === "function") refreshPeqLibrary();
  if (typeof loadCamillaInspector === "function") loadCamillaInspector();
};

document.addEventListener("DOMContentLoaded", () => { loadUmikCalStatus(); });


function getWaysColumnsForMatrix() {
  if (activeWaysCount === 2) {
    return [
      {key: "pre", label: "Global Estéreo", sub: "Pre-Xover Ch 0-1", color: "#38bdf8"},
      {key: "w",   label: "Woofers",        sub: "Post-Xover Ch 0-1", color: "#f59e0b"},
      {key: "t",   label: "Agudos",         sub: "Post-Xover Ch 2-3", color: "#10b981"}
    ];
  }
  if (activeWaysCount === 4) {
    return [
      {key: "pre", label: "Global Estéreo", sub: "Pre-Xover Ch 0-1", color: "#38bdf8"},
      {key: "s",   label: "Subwoofers",     sub: "Post-Xover Ch 0-1", color: "#ef4444"},
      {key: "w",   label: "Woofers",        sub: "Post-Xover Ch 2-3", color: "#f59e0b"},
      {key: "m",   label: "Medios",         sub: "Post-Xover Ch 4-5", color: "#c084fc"},
      {key: "t",   label: "Tweeters",       sub: "Post-Xover Ch 6-7", color: "#10b981"}
    ];
  }
  return [
    {key: "pre", label: "Global Estéreo", sub: "Pre-Xover Ch 0-1", color: "#38bdf8"},
    {key: "w",   label: "Woofers",        sub: "Post-Xover Ch 0-1", color: "#f59e0b"},
    {key: "m",   label: "Medios",         sub: "Post-Xover Ch 2-3", color: "#c084fc"},
    {key: "t",   label: "Tweeters",       sub: "Post-Xover Ch 4-5", color: "#10b981"}
  ];
}

renderRoutingMatrix = function() {
  const tb = document.getElementById("fx-matrix-tbody");
  if (!tb) return;
  const cols = getWaysColumnsForMatrix();
  const table = tb.closest("table");
  const thead = table ? table.querySelector("thead") : null;
  if (thead) {
    thead.innerHTML = `<tr style="border-bottom:1px solid #334155;color:#94a3b8;">
      <th style="text-align:left;padding:8px;">Procesador / Módulo DSP (${activeWaysCount} Vías)</th>
      ${cols.map(c => `<th style="padding:8px;color:${c.color};">${c.label}<br><small>(${c.sub})</small></th>`).join("")}
    </tr>`;
  }
  tb.innerHTML = MATRIX_ROWS.map(r => {
    if (!routingMatrix[r.id]) routingMatrix[r.id] = {pre: true, s: false, w: false, m: false, t: false};
    const row = routingMatrix[r.id];
    return `<tr style="border-bottom:1px solid #1e293b;">
      <td style="text-align:left;padding:7px 8px;color:#e2e8f0;font-weight:500;">${r.label}</td>
      ${cols.map(c => `<td><input type="checkbox" ${row[c.key] ? "checked" : ""} onchange="routingMatrix['${r.id}']['${c.key}']=this.checked"></td>`).join("")}
    </tr>`;
  }).join("");
};


async function updateSignalPathBadge(d) {
  const badge = document.getElementById("signal-quality-badge");
  const info = document.getElementById("signal-path-info");
  if (!badge || !info || !d) return;
  const maxOut = Array.isArray(d.pb_rms) && d.pb_rms.length ? Math.max(...d.pb_rms) : -60;
  const cpu = Number(d.load) || 0;
  const ways = typeof activeWaysCount !== "undefined" ? activeWaysCount : 3;
  const khz = (Number(d.rate || 96000) / 1000).toFixed(0);

  if (maxOut > -0.3) {
    badge.innerText = "⚠ RIESGO CLIPPING (>0dB)";
    badge.style.background = "#7f1d1d"; badge.style.color = "#fecaca";
  } else if (cpu > 80) {
    badge.innerText = "⚠ CARGA CPU ALTA";
    badge.style.background = "#78350f"; badge.style.color = "#fde68a";
  } else {
    badge.innerText = "★ 64-BIT FLOAT • SIN PÉRDIDA";
    badge.style.background = "#064e3b"; badge.style.color = "#4ade80";
  }

  const firTxt = document.getElementById("fir-prof-msg")?.innerText?.replace("Activo: ", "") || "IIR";
  const firShort = firTxt.includes(".wav") ? `FIR (${firTxt.replace(".wav","")})` : "Fase IIR";
  info.innerText = `Loopback ${khz}kHz ➔ Float64 ➔ Xover ${ways}V ➔ ${firShort} ➔ Headroom ${maxOut > -55 ? maxOut.toFixed(1)+"dB" : "OK"}`;
}


async function openSignalPathModal() {
  const mod = document.getElementById("signalPathModal");
  const tree = document.getElementById("sp-vertical-tree");
  if (!mod || !tree) return;
  mod.classList.add("open");
  tree.innerHTML = `<div style="color:#94a3b8;font-size:0.82rem;">Analizando etapas activas en CamillaDSP...</div>`;
  try {
    const r = await fetch("/api/camilla/pipeline_inspector"), d = await r.json();
    const p = (d && d.params) ? d.params : {};
    const khz = ((p.samplerate || 96000) / 1000).toFixed(1);
    const ways = typeof activeWaysCount !== "undefined" ? activeWaysCount : 3;
    const firMsg = document.getElementById("fir-prof-msg")?.innerText || "";
    const hasFir = firMsg.includes(".wav");
    const firName = hasFir ? firMsg.replace("Activo: ", "") : "Bypass (Fase mínima IIR)";
    const totalFlt = p.total_filters || 0;

    const steps = [
      {star: "#c084fc", title: "Origen Digital", sub: `Roon / HQPlayer NAA ➔ ALSA Loopback (${khz} kHz · 32-bit · 2ch)`},
      {star: "#c084fc", title: "Conversión de Resolución", sub: "32-bit PCM a 64-bit Float (IEEE-754 Doble Precisión)"},
      {star: "#38bdf8", title: `Divisor Activo (${ways} Vías)`, sub: `Crossover Linkwitz-Riley · ${ways * 2} canales discretos`},
      {star: "#38bdf8", title: "Ecualización y Convolución", sub: `${totalFlt} filtros activos · FIR: ${firName}`},
      {star: "#38bdf8", title: "Control de Volumen Maestro", sub: `${currentVol.toFixed(1)} dB · Clipped samples: ${p.clipped_samples || 0}`},
      {star: "#c084fc", title: "Conversión de Resolución", sub: "64-bit Float a 32-bit PCM (S32LE)"},
      {star: "#c084fc", title: "Salida DAC Multicanal", sub: `${p.playback_dev || "HiFiBerry Studio DAC8x"} (${p.playback_fmt || "6ch / S32LE"})`}
    ];

    tree.innerHTML = `<div style="position:absolute;left:9px;top:8px;bottom:8px;width:2px;background:#334155;"></div>` +
      steps.map(s => `<div style="position:relative;">
        <span style="position:absolute;left:-21px;top:4px;width:10px;height:10px;border-radius:50%;background:${s.star};box-shadow:0 0 8px ${s.star};"></span>
        <div style="font-size:0.86rem;font-weight:700;color:#f8fafc;">${s.title} <span style="color:${s.star};">✦</span></div>
        <div style="font-size:0.78rem;color:#93c5fd;margin-top:2px;">${s.sub}</div>
      </div>`).join("");
  } catch (e) {}
}


let autoHeadroomOn = localStorage.getItem("dsp_auto_headroom") === "1";
let trackPeakMaxDb = -60.0;
let lastTrackForPeak = "";
let lastClipGuardTs = 0;

function syncAutoHeadroomBtn() {
  const b = document.getElementById("btn-auto-headroom");
  if (!b) return;
  b.innerText = autoHeadroomOn ? "Auto-Headroom: ON" : "Auto-Headroom: OFF";
  b.style.background = autoHeadroomOn ? "#064e3b" : "#0f172a";
  b.style.color = autoHeadroomOn ? "#4ade80" : "#94a3b8";
  b.style.borderColor = autoHeadroomOn ? "#10b981" : "#334155";
}

function toggleAutoHeadroom() {
  autoHeadroomOn = !autoHeadroomOn;
  localStorage.setItem("dsp_auto_headroom", autoHeadroomOn ? "1" : "0");
  syncAutoHeadroomBtn();
}

const _origUpdateSigBadge = (typeof updateSignalPathBadge === "function") ? updateSignalPathBadge : null;
updateSignalPathBadge = function(d) {
  if (_origUpdateSigBadge) _origUpdateSigBadge(d);
  if (!d) return;
  const curTrack = (d.media && d.media.title) ? (d.media.artist + "|" + d.media.title) : "";
  if (curTrack && curTrack !== lastTrackForPeak) {
    lastTrackForPeak = curTrack;
    trackPeakMaxDb = -60.0;
  }
  const maxOut = Array.isArray(d.pb_rms) && d.pb_rms.length ? Math.max(...d.pb_rms) : -60;
  if (maxOut > trackPeakMaxDb) trackPeakMaxDb = maxOut;

  const pkLine = document.getElementById("signal-peak-line");
  if (pkLine) {
    if (trackPeakMaxDb > -55) {
      const margin = Math.max(0, -trackPeakMaxDb);
      pkLine.innerText = `Pico Tema: ${trackPeakMaxDb.toFixed(1)} dBFS · Margen: ${margin.toFixed(1)} dB`;
    } else {
      pkLine.innerText = "Pico Tema: -- dBFS · Margen: OK";
    }
  }

  // Proteccion activa anti-clipping
  const now = Date.now();
  if (autoHeadroomOn && maxOut > -0.5 && (now - lastClipGuardTs) > 1200 && typeof changeVol === "function") {
    lastClipGuardTs = now;
    changeVol(-1.5);
  }
};

document.addEventListener("DOMContentLoaded", () => { syncAutoHeadroomBtn(); });

let centerViewMode = localStorage.getItem("dsp_center_view") || "gonio";
let currentCovers = {front: "", back: ""};
let lastCoverQueryKey = "";
let zoomScaled = false;

function buildSpeakerLeds() {
  ["L", "R"].forEach(side => {
    const col = document.getElementById("spk-led-" + side);
    if (!col || col.children.length) return;
    let html = "";
    for (let i = 0; i < 20; i++) {
      const c = i < 13 ? "#10b981" : (i < 17 ? "#f59e0b" : "#ef4444");
      html += `<div style="flex:1;width:100%;border-radius:1px;background:${c};opacity:0.12;transition:opacity 0.08s;"></div>`;
    }
    col.innerHTML = html;
  });
}

function updateSpeakerLeds(dbL, dbR) {
  if (centerViewMode !== "spk") return;
  buildSpeakerLeds();
  [["L", dbL], ["R", dbR]].forEach(([side, rawDb]) => {
    const col = document.getElementById("spk-led-" + side);
    if (!col) return;
    const sDb = (typeof applyVuSens === "function") ? applyVuSens(rawDb) : rawDb;
    const pct = rawDb <= -65 ? 0 : Math.max(0, Math.min(1, (sDb + 60) / 60));
    const lit = Math.round(pct * 20);
    Array.from(col.children).forEach((led, idx) => { led.style.opacity = idx < lit ? "1" : "0.12"; });
  });
}

function setCenterView(mode) {
  centerViewMode = mode;
  localStorage.setItem("dsp_center_view", mode);
  ["gonio", "spk", "cov"].forEach(m => {
    const b = document.getElementById("cview-btn-" + m);
    if (b) b.classList.toggle("on", m === mode);
  });
  const g = document.getElementById("gonio");
  const s = document.getElementById("center-view-spk");
  const c = document.getElementById("center-view-cov");
  if (g) g.style.display = mode === "gonio" ? "block" : "none";
  const rta = document.getElementById("rtaCanvas"); if (rta) rta.style.display = mode === "gonio" ? "block" : "none";
  if (s) { s.style.display = mode === "spk" ? "flex" : "none"; if (mode === "spk") { buildSpeakerLeds(); loadSpeakerImagesUi(); } }
  if (c) c.style.display = mode === "cov" ? "flex" : "none";
}

async function loadSpeakerImagesUi() {
  try {
    const r = await fetch("/api/ui/speaker_images"), d = await r.json();
    if (!d.ok) return;
    const il = document.getElementById("spk-img-L"), ir = document.getElementById("spk-img-R");
    if (il && d.left) il.src = d.left;
    if (ir) ir.src = d.right || d.left || "";
  } catch (e) {}
}

function uploadSpeakerSide(side, inp) {
  const f = inp.files && inp.files[0];
  if (!f) return;
  const rd = new FileReader();
  rd.onload = async e => {
    const msg = document.getElementById("spk-cfg-msg");
    if (msg) msg.innerText = "Subiendo...";
    const r = await fetch("/api/ui/speaker_images", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({side, data_url: e.target.result || ""})
    }), d = await r.json();
    if (msg) msg.innerText = d.ok ? "Imagen Altavoz " + side + " guardada" : "Error";
    loadSpeakerImagesUi();
  };
  rd.readAsDataURL(f);
}

async function fetchAlbumCovers(artist, album, roonImg) {
  const bf = document.getElementById("big-cover-front");
  const bb = document.getElementById("big-cover-back");
  const badge = document.getElementById("back-cover-badge");
  if (roonImg && !currentCovers.front) {
    currentCovers.front = roonImg;
    if (bf) bf.src = roonImg;
  }
  const key = (artist + "|" + album).toLowerCase().trim();
  if (!key || key === "|" || key === lastCoverQueryKey || artist.includes("Esperando")) return;
  lastCoverQueryKey = key;
  try {
    const r = await fetch("/api/media/covers?artist=" + encodeURIComponent(artist) + "&album=" + encodeURIComponent(album)), d = await r.json();
    if (d.ok) {
      currentCovers.front = d.front || roonImg || "";
      currentCovers.back = d.back || d.front || roonImg || "";
      if (bf && currentCovers.front) bf.src = currentCovers.front;
      if (bb && currentCovers.back) bb.src = currentCovers.back;
      if (badge) badge.innerText = d.back ? "TRASERA [+]" : "CARATULA [+]";
    }
  } catch (e) {}
}

function openCoverZoom(which) {
  const url = which === "back" ? (currentCovers.back || currentCovers.front) : currentCovers.front;
  if (!url) return;
  zoomScaled = false;
  const img = document.getElementById("zoom-cover-img");
  const tit = document.getElementById("zoom-cover-title");
  if (img) { img.src = url; img.style.transform = "scale(1)"; }
  if (tit) tit.innerText = which === "back" ? "CONTRAPORTADA / CREDITOS (ALTA RESOLUCION)" : "PORTADA FRONTAL (ALTA RESOLUCION)";
  document.getElementById("coverZoomModal")?.classList.add("open");
}

function toggleZoomScale() {
  zoomScaled = !zoomScaled;
  const img = document.getElementById("zoom-cover-img");
  if (img) img.style.transform = zoomScaled ? "scale(1.8)" : "scale(1)";
}

const _origDrawScope = (typeof drawScopeAndRta === "function") ? drawScopeAndRta : null;
drawScopeAndRta = function(capL, capR, pbRms) {
  if (_origDrawScope) _origDrawScope(capL, capR, pbRms);
  updateSpeakerLeds(capL, capR);
};

const _origFetchRev = (typeof fetchAlbumReview === "function") ? fetchAlbumReview : null;
fetchAlbumReview = function(artist, album, title) {
  if (_origFetchRev) _origFetchRev(artist, album, title);
  const roonImg = document.getElementById("album-img")?.src || "";
  fetchAlbumCovers(artist, album, roonImg);
};

document.addEventListener("DOMContentLoaded", () => {
  setCenterView(centerViewMode);
  loadSpeakerImagesUi();
});

function updateMediaExternalLinks(artist, album) {
  const a = (artist || "").trim(), al = (album || "").trim();
  if (!a || a.includes("Esperando")) return;
  const qBoth = encodeURIComponent((a + " " + al).trim());
  const w = document.getElementById("lnk-wiki");
  const d = document.getElementById("lnk-discogs");
  const am = document.getElementById("lnk-allmusic");
  const mb = document.getElementById("lnk-mb");
  if (w) w.href = ["https://es.","wikipedia.org","/w/index.php?search=",qBoth].join("");
  if (d) d.href = ["https://www.","discogs.com","/search/?q=",qBoth,"&type=release"].join("");
  if (am) am.href = ["https://www.","allmusic.com","/search/all/",qBoth].join("");
  if (mb) mb.href = ["https://","musicbrainz.org","/search?query=",qBoth,"&type=release_group"].join("");
}

const _origFetchAlbumCovers = (typeof fetchAlbumCovers === "function") ? fetchAlbumCovers : null;
fetchAlbumCovers = function(artist, album, roonImg) {
  if (_origFetchAlbumCovers) _origFetchAlbumCovers(artist, album, roonImg);
  updateMediaExternalLinks(artist, album);
};

let sp3dMode = "off";

function lblSp(id, val) {
  const el = document.getElementById(id);
  if (el) el.innerText = val;
}

function showSp3dPanes(mode) {
  sp3dMode = mode || "off";
  ["off", "race", "ms", "conv2x2"].forEach(m => {
    const b = document.getElementById("sp3d-btn-" + m);
    if (b) b.classList.toggle("on", m === sp3dMode);
    const p = document.getElementById("sp3d-pane-" + m);
    if (p) p.style.display = m === sp3dMode ? "grid" : "none";
  });
}

function setSp3dMode(mode) {
  showSp3dPanes(mode);
  saveSp3d();
}

function fillSpWavSelects(wavs, st) {
  const opts = '<option value="">-- Sin archivo --</option>' +
    (wavs || []).map(w => '<option value="' + w + '">' + w + '</option>').join("");
  [["sp-wav-ll", "wav_ll"], ["sp-wav-rr", "wav_rr"], ["sp-wav-lr", "wav_lr"], ["sp-wav-rl", "wav_rl"]].forEach(pair => {
    const sel = document.getElementById(pair.slice().shift());
    const key = pair.slice().pop();
    if (sel) {
      sel.innerHTML = opts;
      sel.value = (st && st[key]) || "";
    }
  });
}

async function loadSp3d() {
  if (!document.getElementById("sp3d-btn-off")) return;
  try {
    const r = await fetch("/api/spatial3d"), d = await r.json();
    if (!d.ok || !d.state) return;
    const s = d.state;
    showSp3dPanes(s.mode || "off");
    const map = [
      ["sp-delay", "lbl-sp-delay", s.delay_ms],
      ["sp-cancel", "lbl-sp-cancel", s.cancel_db],
      ["sp-direct", "lbl-sp-direct", s.direct_db],
      ["sp-lp", "lbl-sp-lp", s.lp_hz],
      ["sp-hp", "lbl-sp-hp", s.hp_hz],
      ["sp-mid", "lbl-sp-mid", s.mid_db],
      ["sp-side", "lbl-sp-side", s.side_db],
      ["sp-shp", "lbl-sp-shp", s.side_hp_hz],
      ["sp-cg", "lbl-sp-cg", s.conv_gain_db],
      ["sp-wet", "lbl-sp-wet", s.wet_pct ?? 100],
      ["sp-bdb", "lbl-sp-bdb", s.bal_db ?? 0],
      ["sp-bms", "lbl-sp-bms", s.bal_ms ?? 0]
    ];
    map.forEach(item => {
      const inp = document.getElementById(item.slice(0, 1).pop());
      if (inp && item.slice(2, 3).pop() !== undefined) {
        const val = item.slice(2, 3).pop();
        inp.value = val;
        lblSp(item.slice(1, 2).pop(), val);
      }
    });
    const inv = document.getElementById("sp-invert");
    if (inv) inv.checked = Boolean(s.invert);
    const sub = document.getElementById("sp-subsample");
    if (sub) sub.checked = Boolean(s.subsample);
    const ss = document.getElementById("sp-solo-side"); if (ss) ss.checked = Boolean(s.solo_side);
    const ag = document.getElementById("sp-auto-gain"); if (ag) ag.checked = s.auto_gain !== false;
    fillSpWavSelects(d.wavs || [], s);
  } catch (e) {}
}

async function saveSp3d() {
  const payload = {
    mode: sp3dMode,
    delay_ms: parseFloat(document.getElementById("sp-delay")?.value || 0.22),
    cancel_db: parseFloat(document.getElementById("sp-cancel")?.value || -4.5),
    direct_db: parseFloat(document.getElementById("sp-direct")?.value || -1.5),
    lp_hz: parseFloat(document.getElementById("sp-lp")?.value || 5000),
    hp_hz: parseFloat(document.getElementById("sp-hp")?.value || 120),
    invert: Boolean(document.getElementById("sp-invert")?.checked),
    subsample: Boolean(document.getElementById("sp-subsample")?.checked),
    mid_db: parseFloat(document.getElementById("sp-mid")?.value || 0),
    side_db: parseFloat(document.getElementById("sp-side")?.value || 2.5),
    side_hp_hz: parseFloat(document.getElementById("sp-shp")?.value || 130),
    wav_ll: document.getElementById("sp-wav-ll")?.value || "",
    wav_rr: document.getElementById("sp-wav-rr")?.value || "",
    wav_lr: document.getElementById("sp-wav-lr")?.value || "",
    wav_rl: document.getElementById("sp-wav-rl")?.value || "",
    conv_gain_db: parseFloat(document.getElementById("sp-cg")?.value || -2.0),
    wet_pct: parseFloat(document.getElementById("sp-wet")?.value ?? 100),
    bal_db: parseFloat(document.getElementById("sp-bdb")?.value || 0),
    bal_ms: parseFloat(document.getElementById("sp-bms")?.value || 0),
    solo_side: Boolean(document.getElementById("sp-solo-side")?.checked),
    auto_gain: Boolean(document.getElementById("sp-auto-gain")?.checked)
  };
  const msg = document.getElementById("sp3d-msg");
  try {
    const r = await fetch("/api/spatial3d", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload)
    }), d = await r.json();
    if (msg) msg.innerText = d.ok ? ("Modo espacial activo: " + sp3dMode.toUpperCase()) : ("Error: " + (d.error || "DSP"));
  } catch (e) {}
}

function uploadSpWav(slot, inp) {
  const f = inp.files && inp.files.item(0);
  if (!f) return;
  const rd = new FileReader();
  rd.onload = async e => {
    const r = await fetch("/api/spatial3d", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({upload_wav: true, slot: slot, filename: f.name, data_url: e.target.result || ""})
    }), d = await r.json();
    if (d.ok) fillSpWavSelects(d.wavs || [], d.state || {});
  };
  rd.readAsDataURL(f);
}

document.addEventListener("DOMContentLoaded", () => { loadSp3d(); });

const _origSwitchRackBank = switchRackBank;
switchRackBank = function(bank) {
  _origSwitchRackBank(bank);
  const p = document.getElementById("rack-bank-escena");
  const b = document.getElementById("btn-rack-escena");
  if (p) p.style.display = bank === "escena" ? "block" : "none";
  if (b) b.classList.toggle("on", bank === "escena");
  if (bank === "escena") {
    ["dyn", "daw", "mat"].forEach(k => {
      const ob = document.getElementById("btn-rack-" + k);
      if (ob) ob.classList.remove("on");
      const op = document.getElementById("rack-bank-" + k);
      if (op) op.style.display = "none";
    });
    if (typeof loadSp3d === "function") loadSp3d();
  }
};

function setSpSlider(inpId, lblId, val) {
  const inp = document.getElementById(inpId);
  if (inp) inp.value = val;
  lblSp(lblId, val);
}

function applySpPreset(name) {
  if (name === "vocal") {
    showSp3dPanes("race");
    setSpSlider("sp-delay", "lbl-sp-delay", 0.16);
    setSpSlider("sp-cancel", "lbl-sp-cancel", -6.0);
    setSpSlider("sp-direct", "lbl-sp-direct", -1.0);
    setSpSlider("sp-lp", "lbl-sp-lp", 4500);
    setSpSlider("sp-hp", "lbl-sp-hp", 160);
  } else if (name === "jazz") {
    showSp3dPanes("race");
    setSpSlider("sp-delay", "lbl-sp-delay", 0.22);
    setSpSlider("sp-cancel", "lbl-sp-cancel", -4.5);
    setSpSlider("sp-direct", "lbl-sp-direct", -1.5);
    setSpSlider("sp-lp", "lbl-sp-lp", 5500);
    setSpSlider("sp-hp", "lbl-sp-hp", 120);
  } else if (name === "orquesta") {
    showSp3dPanes("race");
    setSpSlider("sp-delay", "lbl-sp-delay", 0.26);
    setSpSlider("sp-cancel", "lbl-sp-cancel", -3.5);
    setSpSlider("sp-direct", "lbl-sp-direct", -2.0);
    setSpSlider("sp-lp", "lbl-sp-lp", 6500);
    setSpSlider("sp-hp", "lbl-sp-hp", 100);
  } else if (name === "vintage") {
    showSp3dPanes("ms");
    setSpSlider("sp-mid", "lbl-sp-mid", 1.0);
    setSpSlider("sp-side", "lbl-sp-side", -2.5);
    setSpSlider("sp-shp", "lbl-sp-shp", 150);
  }
  saveSp3d();
}

function calcSpGeom() {
  const s = (parseFloat(document.getElementById("sp-geom-s")?.value) || 220) / 100.0;
  const d = (parseFloat(document.getElementById("sp-geom-d")?.value) || 260) / 100.0;
  const ear = 0.0875;
  const nearD = Math.hypot(d, Math.max(0.05, s / 2.0 - ear));
  const farD = Math.hypot(d, s / 2.0 + ear);
  const ms = Math.max(0.04, Math.min(0.60, ((farD - nearD) / 343.0) * 1000.0));
  const rounded = ms.toFixed(2);
  showSp3dPanes("race");
  setSpSlider("sp-delay", "lbl-sp-delay", rounded);
  saveSp3d();
  const msg = document.getElementById("sp3d-msg");
  if (msg) msg.innerText = "Retardo geometrico calculado: " + rounded + " ms";
}
