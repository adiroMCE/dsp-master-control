from flask import Blueprint, jsonify, request
from camilladsp import CamillaClient
import math

dsp_bp = Blueprint("dsp_bp", __name__)

def get_cdsp():
    c = CamillaClient("127.0.0.1", 1234)
    c.connect()
    return c

@dsp_bp.route("/api/strips")
def get_strips():
    try:
        c = get_cdsp()
        cfg = c.config.active()
        cap, pb = c.levels.capture_rms(), c.levels.playback_rms()
        c.disconnect()
        m = cfg.get("mixers").get("stereo_a_3vias").get("mapping")
        flt = cfg.get("filters")
        d_names = ("ajuste_grave_L", "ajuste_grave_R", "ajuste_medio_L", "ajuste_medio_R", "ajuste_agudo_L", "ajuste_agudo_R")
        outs = list()
        for i in range(6):
            s = m[i].get("sources")[0]
            outs.append({
                "ch": i,
                "in_ch": s.get("channel", 0),
                "gain": s.get("gain", 0.0),
                "inverted": s.get("inverted", False),
                "mute": s.get("mute", False),
                "delay": flt.get(d_names[i]).get("parameters").get("delay", 0.0),
                "rms": round(pb[i], 1) if len(pb) > i else -60.0
            })
        return jsonify({"ok": True, "inputs": (round(cap[0], 1), round(cap[1], 1)), "outputs": outs})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)})

@dsp_bp.route("/api/strip_set", methods=("POST",))
def strip_set():
    d = request.json
    ch, param, val = int(d.get("ch")), d.get("param"), d.get("val")
    c = get_cdsp()
    cfg = c.config.active()
    m = cfg.get("mixers").get("stereo_a_3vias").get("mapping")
    s = m[ch].get("sources")[0]
    d_names = ("ajuste_grave_L", "ajuste_grave_R", "ajuste_medio_L", "ajuste_medio_R", "ajuste_agudo_L", "ajuste_agudo_R")
    if param == "in_ch":
        s["channel"] = int(val)
    elif param == "gain":
        s["gain"] = max(-30.0, min(6.0, float(val)))
    elif param == "inverted":
        s["inverted"] = not s.get("inverted", False)
    elif param == "mute":
        s["mute"] = not s.get("mute", False)
    elif param == "delay":
        cfg.get("filters").get(d_names[ch]).get("parameters")["delay"] = max(0.0, round(float(val), 3))
    c.config.set_active(cfg)
    c.disconnect()
    return jsonify({"ok": True})

@dsp_bp.route("/api/peq/<int:ch>", methods=("GET", "POST"))
def channel_peq(ch):
    c = get_cdsp()
    cfg = c.config.active()
    flt = cfg.setdefault("filters", {})
    pipe = cfg.setdefault("pipeline", list())
    prefix = f"peq_ch{ch}_"

    if request.method == "GET":
        bands = list()
        for k, v in sorted(flt.items()):
            if k.startswith(prefix):
                p = v.get("parameters", {})
                bands.append({
                    "id": k,
                    "type": p.get("type", "Peaking"),
                    "freq": p.get("freq", 1000),
                    "gain": p.get("gain", 0.0),
                    "q": p.get("q", 1.41)
                })
        c.disconnect()
        return jsonify({"ok": True, "ch": ch, "bands": bands})

    # Guardar bandas nuevas para ese canal
    new_bands = request.json.get("bands", list())
    # Eliminar filtros PEQ previos de ese canal
    old_keys = tuple(k for k in flt.keys() if k.startswith(prefix))
    for k in old_keys:
        del flt[k]

    new_names = list()
    for idx, b in enumerate(new_bands):
        fname = f"{prefix}{idx}"
        ftype = b.get("type", "Peaking")
        params = {"type": ftype, "freq": float(b.get("freq", 1000)), "q": float(b.get("q", 1.41))}
        if ftype in ("Peaking", "Highshelf", "Lowshelf"):
            params["gain"] = float(b.get("gain", 0.0))
        flt[fname] = {"type": "Biquad", "parameters": params}
        new_names.append(fname)

    # Actualizar pipeline del canal correspondiente
    for step in pipe:
        if step.get("type") == "Filter" and ch in step.get("channels", list()):
            kept = list(n for n in step.get("names", list()) if not n.startswith(prefix))
            step["names"] = kept + new_names

    c.config.set_active(cfg)
    c.disconnect()
    return jsonify({"ok": True})
