let currentVol=-30.0, phaseAngle=0, stripCache={}, activePeqCh=0, peqBands=[], activeXoverCh=0, xoverFilters={}, activeFirCh=0, firEnabled=false, firRequestId=0, vuAnimationFrame=null, vuInputLevels=[-60,-60];
const stripNames = ["OUT 1 (GR L)", "OUT 2 (GR R)", "OUT 3 (MD L)", "OUT 4 (MD R)", "OUT 5 (AG L)", "OUT 6 (AG R)"];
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
  if (!b || b.innerHTML !== "") return;
  let h = "";
  for (let i = 0; i < 2; i++) {
    h += `<div class="strip"><div class="strip-hdr">Input ${i+1}</div><div style="font-size:0.72rem;color:var(--muted)">RMS (dBFS)<br><strong id="in-rms-${i}" style="color:var(--text);font-size:0.9rem">-60.0</strong></div><div class="s-meter"><div class="s-fill" id="in-bar-${i}"></div></div><div style="color:var(--muted);font-size:0.75rem">Gain: 0.0 dB</div><button class="s-btn" onclick="openPeq(0)">PEQ IN</button></div>`;
  }
  h += `<div></div>`;
  for (let c = 0; c < 6; c++) {
    h += `<div class="strip">
      <div class="strip-hdr">${stripNames[c]}</div>
      <button class="s-btn" id="st-in0-${c}" onclick="setStrip(${c},'in_ch',0)">INPUT 1</button>
      <button class="s-btn" id="st-in1-${c}" onclick="setStrip(${c},'in_ch',1)">INPUT 2</button>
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
}

async function openPeq(ch) {
  activePeqCh = ch;
  document.getElementById("peqTitle").innerText = "Parametric EQ — " + stripNames[ch];
  document.getElementById("peqModal").classList.add("open");
  const r = await fetch("/api/peq/" + ch);
  const d = await r.json();
  peqBands = (d.ok && d.bands.length) ? d.bands : [{type:"Peaking", freq:100, gain:0, q:1.41}];
  renderPeq();
}
function closePeq() { document.getElementById("peqModal").classList.remove("open"); }
function addPeqBand() { peqBands.push({type:"Peaking", freq:1000, gain:0.0, q:1.41}); renderPeq(); }
function delPeqBand(idx) { peqBands.splice(idx, 1); renderPeq(); }
function updPeq(idx, field, val) {
  peqBands[idx][field] = (field === "type") ? val : parseFloat(val) || 0;
  drawPeqCurve();
}
function renderPeq() {
  const list = document.getElementById("peqList");
  list.innerHTML = peqBands.map((b, i) => `
    <div class="peq-row">
      <div style="width:16px;height:26px;border-radius:4px;background:${bandColors[i % bandColors.length]}"></div>
      <select onchange="updPeq(${i},'type',this.value)">
        <option value="Peaking" ${b.type==='Peaking'?'selected':''}>PK (Peaking)</option>
        <option value="Lowshelf" ${b.type==='Lowshelf'?'selected':''}>LS (Low Shelf)</option>
        <option value="Highshelf" ${b.type==='Highshelf'?'selected':''}>HS (High Shelf)</option>
        <option value="Lowpass" ${b.type==='Lowpass'?'selected':''}>LP (Low Pass)</option>
        <option value="Highpass" ${b.type==='Highpass'?'selected':''}>HP (High Pass)</option>
      </select>
      <div><small style="color:var(--muted)">Freq (Hz)</small><input type="number" value="${b.freq}" step="10" oninput="updPeq(${i},'freq',this.value)"></div>
      <div><small style="color:var(--muted)">Gain (dB)</small><input type="number" value="${b.gain}" step="0.5" oninput="updPeq(${i},'gain',this.value)"></div>
      <div><small style="color:var(--muted)">Q</small><input type="number" value="${b.q}" step="0.1" oninput="updPeq(${i},'q',this.value)"></div>
      <button class="s-btn mut" onclick="delPeqBand(${i})">X</button>
    </div>
  `).join("");
  drawPeqCurve();
}
async function savePeq() {
  await fetch("/api/peq/" + activePeqCh, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({bands:peqBands})});
  closePeq();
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
function renderXover() {
  const labels = {highpass:"Paso Alto", lowpass:"Paso Bajo"};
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
        <input type="number" min="20" max="20000" step="1" value="${filter.freq}" onchange="updXover('${kind}','freq',this.value)">
      </label>
    </div>
  `).join("");
  drawXoverCurve();
}
function updXover(kind, field, value) {
  if (field === "type") xoverFilters[kind][field] = value;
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
  const cv = document.getElementById("peqCanvas"), ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1; ctx.fillStyle = "#64748b"; ctx.font = "11px monospace";
  [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 16000].forEach(f => {
    const x = (Math.log10(f / 20) / 3) * W;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    ctx.fillText(f >= 1000 ? (f/1000)+"k" : f, x + 3, H - 6);
  });
  [-12, -6, 0, 6, 12].forEach(db => {
    const y = H/2 - (db / 15) * (H/2);
    ctx.strokeStyle = db === 0 ? "#475569" : "#1e293b";
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    ctx.fillText(db + "dB", 6, y - 3);
  });
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2.5; ctx.beginPath();
  for (let px = 0; px <= W; px += 2) {
    const f = 20 * Math.pow(10, (px / W) * 3);
    let totalDb = 0;
    peqBands.forEach(b => {
      if (!b.freq) return;
      const ratio = f / b.freq;
      if (b.type === "Peaking") { const bw = Math.log2(ratio) * b.q; totalDb += b.gain / (1 + bw * bw * 4); }
      else if (b.type === "Lowshelf") { totalDb += b.gain / (1 + Math.pow(ratio, 2 * b.q)); }
      else if (b.type === "Highshelf") { totalDb += b.gain / (1 + Math.pow(1 / ratio, 2 * b.q)); }
      else if (b.type === "Lowpass" && ratio > 1) { totalDb -= 12 * Math.log2(ratio); }
      else if (b.type === "Highpass" && ratio < 1) { totalDb -= 12 * Math.log2(1 / ratio); }
    });
    const y = Math.max(4, Math.min(H - 4, H/2 - (totalDb / 15) * (H/2)));
    if (px === 0) ctx.moveTo(px, y); else ctx.lineTo(px, y);
  }
  ctx.stroke();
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
    const lowE = Array.isArray(pbRms) && pbRms.length >= 2 ? Math.max(0, (Math.max(pbRms[0], pbRms[1]) + 60) / 60) : avgAmp;
    const midE = Array.isArray(pbRms) && pbRms.length >= 4 ? Math.max(0, (Math.max(pbRms[2], pbRms[3]) + 60) / 60) : avgAmp * 0.85;
    const highE = Array.isArray(pbRms) && pbRms.length >= 6 ? Math.max(0, (Math.max(pbRms[4], pbRms[5]) + 60) / 60) : avgAmp * 0.7;

    const barW = (W - 16) / 24;
    for (let i = 0; i < 24; i++) {
      const bandBase = i < 8 ? lowE : (i < 16 ? midE : highE);
      const shape = 0.65 + 0.35 * Math.sin(phaseAngle * (0.4 + i * 0.13) + i);
      const targetH = Math.max(4, Math.min(H - 12, bandBase * shape * (H - 10)));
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

function updateAnalogVULevels(left, right) {
  vuInputLevels = [left, right];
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

async function updateAll() {
  buildStrips();buildAlignBoard();
  try {
    const r = await fetch("/api/status"), d = await r.json();
    if (d.ok) {
      document.getElementById("telemetry").innerText = `DSP: ${d.state} | ${d.rate/1000}kHz | CPU: ${d.load}% | ${d.temp}C`;
      currentVol = d.volume; document.getElementById("vol-val").innerText = d.volume.toFixed(1) + " dB";
      const mBtn = document.getElementById("main-mute"); mBtn.classList.toggle("muted", d.mute); mBtn.innerText = d.mute ? "MUTE ON" : "SONIDO";
      d.pb_rms.forEach((db, i) => { const b = document.getElementById("m" + i); if (b) b.style.height = Math.max(4, Math.min(100, ((db + 60) / 60) * 100)) + "%"; });
      drawScopeAndRta(d.cap_rms[0], d.cap_rms[1], d.pb_rms);
      updateAnalogVULevels(d.cap_rms[0], d.cap_rms[1]);
      if (d.media) {
        document.getElementById("track-title").innerText = d.media.title;
        document.getElementById("track-artist").innerText = d.media.artist;
        document.getElementById("track-album").innerText = d.media.album;
        document.getElementById("track-credits").innerText = d.media.credits;
        const img = document.getElementById("album-img");
        if (d.media.image_url) { img.src = d.media.image_url; img.style.display = "block"; }
      }
    }
    const rs = await fetch("/api/strips"), ds = await rs.json();
    if (ds.ok) {
      ds.inputs.forEach((v, i) => {
        const db = Math.max(-60, v);
        document.getElementById("in-rms-"+i).innerText = db.toFixed(1);
        document.getElementById("in-bar-"+i).style.height = Math.max(4, ((db+60)/60)*100) + "%";
      });
      ds.outputs.forEach(o => {
        stripCache[o.ch] = o;
        document.getElementById("st-in0-"+o.ch).classList.toggle("on", o.in_ch === 0);
        document.getElementById("st-in1-"+o.ch).classList.toggle("on", o.in_ch === 1);
        document.getElementById("st-del-"+o.ch).innerText = o.delay.toFixed(2);
        document.getElementById("st-gain-"+o.ch).innerText = o.gain.toFixed(1);
        document.getElementById("st-inv-"+o.ch).classList.toggle("inv", o.inverted);const r=document.getElementById("al-rng-"+o.ch);if(r&&document.activeElement!==r)r.value=o.delay;previewAlign(o.ch,o.delay);const b=document.getElementById("al-inv-"+o.ch);if(b){b.classList.toggle("inv",o.inverted);b.innerText=o.inverted?"180° INV":"0° NORM";}
        document.getElementById("st-mut-"+o.ch).classList.toggle("mut", Boolean(o.mute));
        document.getElementById("st-fir-"+o.ch).classList.toggle("on", o.fir_active);
        const db = Math.max(-60, o.rms);
        document.getElementById("st-rms-"+o.ch).innerText = db.toFixed(1);

        document.getElementById("st-bar-"+o.ch).style.height = Math.max(4, ((db+60)/60)*100) + "%";
      });
    }
  } catch (e) {}
}

async function changeVol(d) { await fetch("/api/volume", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({volume: currentVol + d})}); updateAll(); }
async function toggleMute() { await fetch("/api/mute", {method:"POST"}); updateAll(); }
async function setStrip(ch, param, val) { await fetch("/api/strip_set", {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ch, param, val})}); updateAll(); }
function stepStrip(ch, param, delta) { setStrip(ch, param, (stripCache[ch] ? stripCache[ch][param] : 0) + delta); }

setInterval(updateAll, 200);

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
  for(let c=0;c<6;c++)h+=`<div class="align-row"><strong style="font-size:0.82rem;">${stripNames[c]}</strong><input type="range" id="al-rng-${c}" min="0" max="15" step="0.05" value="0" oninput="previewAlign(${c},this.value)" onchange="setStrip(${c},'delay',parseFloat(this.value))"><div class="s-val"><button onclick="stepStrip(${c},'delay',-0.05)">-</button><span id="al-val-${c}">0.00 ms (0.0 cm)</span><button onclick="stepStrip(${c},'delay',0.05)">+</button></div><button class="s-btn" id="al-inv-${c}" onclick="setStrip(${c},'inverted',0)">0° NORM</button></div>`;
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
  m.innerText=d.ok?"Guardado permanente en crossover_3vias.yml (.bak creado).":`Error: ${d.error}`;
}

window.onload = () => { updateAll(); loadFirProfile(); loadPresets(); };



async function resetAllDelays() {
  for (let c = 0; c < 6; c++) {
    await fetch("/api/strip_set", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({ch: c, param: "delay", val: 0.0})
    });
  }
  updateAll();
}
