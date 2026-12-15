from pathlib import Path
import json

STATE_FILE = Path("/home/diro/camilladsp/webapp/spatial3d_state.json")
SP_DIR = Path("/home/diro/camilladsp/fir/spatial")
SP_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_SP = {
    "mode": "off", "direct_db": -1.5, "cancel_db": -4.5,
    "delay_ms": 0.22, "lp_hz": 5000.0, "hp_hz": 120.0,
    "invert": True, "subsample": True, "mid_db": 0.0,
    "side_db": 2.5, "side_hp_hz": 130.0,
    "wav_ll": "", "wav_lr": "", "wav_rl": "", "wav_rr": "",
    "conv_gain_db": -2.0
}

def load_sp_state():
    if STATE_FILE.exists():
        try:
            out = dict(DEFAULT_SP)
            out.update(json.loads(STATE_FILE.read_text(encoding="utf-8")))
            return out
        except Exception:
            pass
    return dict(DEFAULT_SP)

def save_sp_state(st):
    STATE_FILE.write_text(json.dumps(st, indent=2), encoding="utf-8")

def apply_sp_to_cfg(cfg, st):
    flts = cfg.setdefault("filters", {})
    mixs = cfg.setdefault("mixers", {})
    pipe = cfg.setdefault("pipeline", [])
    for k in [x for x in flts if x.startswith("sp3d_")]:
        del flts[k]
    for k in [x for x in mixs if x.startswith("sp3d_")]:
        del mixs[k]
    pipe[:] = [s for s in pipe if not str(s.get("name", "")).startswith("sp3d_") and not any(str(n).startswith("sp3d_") for n in (s.get("names") or ()))]
    mode = st.get("mode", "off")
    if mode == "off":
        return
    steps = []
    if mode == "race":
        mixs["sp3d_split"] = {
            "channels": {"in": 2, "out": 4},
            "mapping": [{"dest": d, "sources": [{"channel": s, "gain": 0.0, "inverted": False}]} for d, s in ((0, 0), (1, 1), (2, 1), (3, 0))]
        }
        flts["sp3d_delay"] = {"type": "Delay", "parameters": {"delay": float(st["delay_ms"]), "unit": "ms", "subsample": bool(st["subsample"])}}
        flts["sp3d_hp"] = {"type": "Biquad", "parameters": {"type": "Highpass", "freq": float(st["hp_hz"]), "q": 0.707}}
        flts["sp3d_lp"] = {"type": "Biquad", "parameters": {"type": "Lowpass", "freq": float(st["lp_hz"]), "q": 0.707}}
        inv, dg, cg = bool(st["invert"]), float(st["direct_db"]), float(st["cancel_db"])
        mixs["sp3d_sum"] = {
            "channels": {"in": 4, "out": 2},
            "mapping": [
                {"dest": 0, "sources": [{"channel": 0, "gain": dg, "inverted": False}, {"channel": 2, "gain": cg, "inverted": inv}]},
                {"dest": 1, "sources": [{"channel": 1, "gain": dg, "inverted": False}, {"channel": 3, "gain": cg, "inverted": inv}]}
            ]
        }
        steps = [
            {"type": "Mixer", "name": "sp3d_split"},
            {"type": "Filter", "channels": list((2, 3)), "names": ["sp3d_delay", "sp3d_hp", "sp3d_lp"]},
            {"type": "Mixer", "name": "sp3d_sum"}
        ]
    elif mode == "ms":
        mixs["sp3d_ms_enc"] = {
            "channels": {"in": 2, "out": 2},
            "mapping": [
                {"dest": 0, "sources": [{"channel": 0, "gain": -6.02, "inverted": False}, {"channel": 1, "gain": -6.02, "inverted": False}]},
                {"dest": 1, "sources": [{"channel": 0, "gain": -6.02, "inverted": False}, {"channel": 1, "gain": -6.02, "inverted": True}]}
            ]
        }
        flts["sp3d_side_hp"] = {"type": "Biquad", "parameters": {"type": "Highpass", "freq": float(st["side_hp_hz"]), "q": 0.707}}
        mg, sg = float(st["mid_db"]), float(st["side_db"])
        mixs["sp3d_ms_dec"] = {
            "channels": {"in": 2, "out": 2},
            "mapping": [
                {"dest": 0, "sources": [{"channel": 0, "gain": mg, "inverted": False}, {"channel": 1, "gain": sg, "inverted": False}]},
                {"dest": 1, "sources": [{"channel": 0, "gain": mg, "inverted": False}, {"channel": 1, "gain": sg, "inverted": True}]}
            ]
        }
        steps = [
            {"type": "Mixer", "name": "sp3d_ms_enc"},
            {"type": "Filter", "channels": list((1,)), "names": ["sp3d_side_hp"]},
            {"type": "Mixer", "name": "sp3d_ms_dec"}
        ]
    elif mode == "conv2x2":
        w_ll = (st.get("wav_ll") or "").strip()
        w_rr = (st.get("wav_rr") or w_ll).strip()
        w_lr = (st.get("wav_lr") or "").strip()
        w_rl = (st.get("wav_rl") or w_lr).strip()
        if w_ll and (SP_DIR / w_ll).exists():
            mixs["sp3d_c_split"] = {
                "channels": {"in": 2, "out": 4},
                "mapping": [{"dest": d, "sources": [{"channel": s, "gain": 0.0, "inverted": False}]} for d, s in ((0, 0), (1, 1), (2, 1), (3, 0))]
            }
            for tag, fn in (("ll", w_ll), ("rr", w_rr), ("lr", w_lr), ("rl", w_rl)):
                if fn and (SP_DIR / fn).exists():
                    flts["sp3d_conv_" + tag] = {"type": "Conv", "parameters": {"type": "Wav", "filename": str(SP_DIR / fn), "channel": 0}}
            cg = float(st["conv_gain_db"])
            s0 = [{"channel": 0, "gain": cg, "inverted": False}]
            s1 = [{"channel": 1, "gain": cg, "inverted": False}]
            if "sp3d_conv_lr" in flts:
                s0.append({"channel": 2, "gain": cg, "inverted": False})
            if "sp3d_conv_rl" in flts:
                s1.append({"channel": 3, "gain": cg, "inverted": False})
            mixs["sp3d_c_sum"] = {"channels": {"in": 4, "out": 2}, "mapping": [{"dest": 0, "sources": s0}, {"dest": 1, "sources": s1}]}
            steps = [{"type": "Mixer", "name": "sp3d_c_split"}, {"type": "Filter", "channels": list((0,)), "names": ["sp3d_conv_ll"]}]
            for ch, tag in ((1, "rr"), (2, "lr"), (3, "rl")):
                if "sp3d_conv_" + tag in flts:
                    steps.append({"type": "Filter", "channels": [ch], "names": ["sp3d_conv_" + tag]})
            steps.append({"type": "Mixer", "name": "sp3d_c_sum"})
    for i, s in enumerate(steps):
        pipe.insert(i, s)
