function closePipeEditor() {
  const box = document.getElementById("pipe-node-editor");
  if (box) box.remove();
}

async function openPipeNodeEditor(name) {
  const board = document.getElementById("camilla-pipeline-board");
  if (!board || !name) return;
  let box = document.getElementById("pipe-node-editor");
  if (!box) {
    box = document.createElement("div");
    box.id = "pipe-node-editor";
    box.style.cssText = "margin-top:10px;padding:10px 12px;background:#0b1120;border:1px solid #38bdf8;border-radius:8px;font-size:0.76rem;";
    board.parentNode.appendChild(box);
  }
  box.textContent = "Cargando " + name + "...";
  const r = await fetch("/api/pipeline/node?name=" + encodeURIComponent(name));
  const d = await r.json();
  box.textContent = "";
  if (!d.ok) {
    box.textContent = "Bloque informativo: " + name;
    return;
  }
  const hdr = document.createElement("div");
  hdr.style.cssText = "display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;";
  const title = document.createElement("strong");
  title.style.color = "#38bdf8";
  title.textContent = (d.kind === "mixer" ? "Mezclador: " : "Filtro: ") + name;
  const closeBtn = document.createElement("button");
  closeBtn.className = "s-btn";
  closeBtn.style.cssText = "width:auto;padding:2px 8px;";
  closeBtn.textContent = "Cerrar";
  closeBtn.onclick = closePipeEditor;
  hdr.appendChild(title);
  hdr.appendChild(closeBtn);
  box.appendChild(hdr);

  const body = document.createElement("div");
  body.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;";
  const msg = document.createElement("div");
  msg.style.cssText = "margin-top:6px;color:#4ade80;";

  if (d.kind === "filter") {
    const params = (d.data && d.data.parameters) || {};
    Object.keys(params).forEach(k => {
      const v = params.hasOwnProperty(k) ? Reflect.get(params, k) : undefined;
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
        inp.style.cssText = "width:92px;background:#030712;color:#f8fafc;border:1px solid #334155;border-radius:4px;padding:3px 5px;";
      }
      lbl.appendChild(inp);
      body.appendChild(lbl);
    });
  } else if (d.kind === "mixer") {
    body.style.flexDirection = "column";
    body.style.alignItems = "stretch";
    ((d.data && d.data.mapping) || []).forEach(mp => {
      ((mp && mp.sources) || []).forEach((s, sIdx) => {
        const row = document.createElement("div");
        row.setAttribute("data-dest", String(mp.dest));
        row.setAttribute("data-src", String(sIdx));
        row.style.cssText = "display:flex;gap:8px;align-items:center;flex-wrap:wrap;";
        const tag = document.createElement("span");
        tag.style.cssText = "color:#94a3b8;min-width:95px;";
        tag.textContent = "Out " + mp.dest + " <- In " + s.channel;
        const gInp = document.createElement("input");
        gInp.type = "number";
        gInp.step = "0.1";
        gInp.className = "pm-g";
        gInp.value = String(s.gain ?? 0);
        gInp.style.cssText = "width:68px;background:#030712;color:#f8fafc;border:1px solid #334155;border-radius:4px;padding:2px 4px;";
        const mLbl = document.createElement("label");
        const mInp = document.createElement("input");
        mInp.type = "checkbox";
        mInp.className = "pm-m";
        mInp.checked = Boolean(s.mute);
        mLbl.appendChild(mInp);
        mLbl.appendChild(document.createTextNode(" Mute"));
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
  saveBtn.style.cssText = "width:auto;padding:5px 12px;";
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
    msg.textContent = sd.ok ? "Aplicado y validado en CamillaDSP" : ("Error: " + (sd.error || ""));
    if (sd.ok && typeof loadCamillaInspector === "function") loadCamillaInspector();
  };

  box.appendChild(body);
  const foot = document.createElement("div");
  foot.style.marginTop = "8px";
  foot.appendChild(saveBtn);
  box.appendChild(foot);
  box.appendChild(msg);
}

document.addEventListener("click", ev => {
  const board = document.getElementById("camilla-pipeline-board");
  if (!board || !board.contains(ev.target)) return;
  const card = ev.target.closest("div");
  if (!card || card === board) return;
  const firstDiv = card.querySelector("div");
  const raw = ((firstDiv && firstDiv.textContent) || card.textContent || "").trim();
  if (!raw || raw.startsWith("Channel ")) return;
  openPipeNodeEditor(raw);
});
