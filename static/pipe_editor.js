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
  openPipeNodeEditor(raw, card.getBoundingClientRect());
});
