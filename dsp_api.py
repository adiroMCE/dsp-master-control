from flask import Blueprint, jsonify, request
from camilladsp import CamillaClient
from werkzeug.utils import secure_filename
import math
import os

dsp_bp = Blueprint("dsp_bp", __name__)
COEFFS_DIR = "/home/diro/camilladsp/coeffs"
os.makedirs(COEFFS_DIR, exist_ok=True)

def get_xover_map(n_ch):
    if n_ch == 4:
        return {
            0: {"highpass": "corte_graves_hp", "lowpass": "corte_graves_lp"},
            1: {"highpass": "corte_graves_hp", "lowpass": "corte_graves_lp"},
            2: {"highpass": "corte_agudos_hp", "lowpass": "corte_agudos_lp"},
            3: {"highpass": "corte_agudos_hp", "lowpass": "corte_agudos_lp"},
        }
    if n_ch == 8:
        return {
            0: {"highpass": "corte_sub_hp", "lowpass": "corte_sub_lp"},
            1: {"highpass": "corte_sub_hp", "lowpass": "corte_sub_lp"},
            2: {"highpass": "corte_graves_hp", "lowpass": "corte_graves_lp"},
            3: {"highpass": "corte_graves_hp", "lowpass": "corte_graves_lp"},
            4: {"highpass": "corte_medios_hp", "lowpass": "corte_medios_lp"},
            5: {"highpass": "corte_medios_hp", "lowpass": "corte_medios_lp"},
            6: {"highpass": "corte_agudos_hp", "lowpass": "corte_agudos_lp"},
            7: {"highpass": "corte_agudos_hp", "lowpass": "corte_agudos_lp"},
        }
    return {
        0: {"highpass": "corte_graves_hp", "lowpass": "corte_graves_lp"},
        1: {"highpass": "corte_graves_hp", "lowpass": "corte_graves_lp"},
        2: {"highpass": "corte_medios_hp", "lowpass": "corte_medios_lp"},
        3: {"highpass": "corte_medios_hp", "lowpass": "corte_medios_lp"},
        4: {"highpass": "corte_agudos_hp", "lowpass": "corte_agudos_lp"},
        5: {"highpass": "corte_agudos_hp", "lowpass": "corte_agudos_lp"},
    }

def get_delay_names(n_ch):
    if n_ch == 4:
        return ("ajuste_grave_L", "ajuste_grave_R", "ajuste_agudo_L", "ajuste_agudo_R")
    if n_ch == 8:
        return ("ajuste_sub_L", "ajuste_sub_R", "ajuste_grave_L", "ajuste_grave_R", "ajuste_medio_L", "ajuste_medio_R", "ajuste_agudo_L", "ajuste_agudo_R")
    return ("ajuste_grave_L", "ajuste_grave_R", "ajuste_medio_L", "ajuste_medio_R", "ajuste_agudo_L", "ajuste_agudo_R")

XOVER_FILTERS = get_xover_map(6)
XOVER_TYPES = ("LinkwitzRiley", "Butterworth")
XOVER_ORDERS = (2, 4, 6, 8)
XOVER_DEFAULTS = {
    ch: {
        "highpass": {"type": "LinkwitzRileyHighpass", "freq": 20, "order": 4},
        "lowpass": {"type": "LinkwitzRileyLowpass", "freq": 20000, "order": 4},
    }
    for ch in range(8)
}

def get_cdsp():
    c = CamillaClient("127.0.0.1", 1234)
    c.connect()
    return c

def fir_channel_active(cfg, ch):
    pipeline = cfg.get("pipeline", [])
    if not isinstance(pipeline, list):
        return False
    filter_name = f"fir_ch{ch}"
    return any(
        isinstance(step, dict)
        and step.get("type") == "Filter"
        and isinstance(step.get("channels"), (list, tuple))
        and ch in step["channels"]
        and isinstance(step.get("names"), (list, tuple))
        and filter_name in step["names"]
        for step in pipeline
    )

@dsp_bp.route("/api/strips")
def get_strips():
    try:
        c = get_cdsp()
        cfg = c.config.active()
        cap, pb = c.levels.capture_rms(), c.levels.playback_rms()
        c.disconnect()
        m = cfg.get("mixers").get("stereo_a_3vias").get("mapping")
        flt = cfg.get("filters")
        n_ch = len(m)
        d_names = get_delay_names(n_ch)
        outs = list()
        for i in range(n_ch):
            s = m[i].get("sources")[0]
            outs.append({
                "ch": i,
                "in_ch": s.get("channel", 0),
                "gain": s.get("gain", 0.0),
                "inverted": s.get("inverted", False),
                "mute": s.get("mute", False),
                "delay": flt.get(d_names[i]).get("parameters").get("delay", 0.0),
                "rms": round(pb[i], 1) if len(pb) > i else -60.0,
                "fir_active": fir_channel_active(cfg, i),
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
    d_names = get_delay_names(len(m))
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

@dsp_bp.route("/api/fir/files", methods=("GET", "POST"))
def fir_files():
    try:
        if request.method == "GET":
            with os.scandir(COEFFS_DIR) as entries:
                files = sorted(
                    [
                        entry.name
                        for entry in entries
                        if entry.is_file() and entry.name.lower().endswith(".wav")
                    ],
                    key=lambda filename: (filename.casefold(), filename),
                )
            return jsonify({"ok": True, "files": files})

        uploaded = request.files.get("file")
        if uploaded is None or not uploaded.filename:
            return jsonify({"ok": False, "error": "Selecciona un archivo WAV"}), 400
        if os.path.splitext(uploaded.filename)[1].lower() != ".wav":
            return jsonify({"ok": False, "error": "Solo se permiten archivos .wav"}), 400
        filename = secure_filename(uploaded.filename)
        if not filename or not filename.lower().endswith(".wav"):
            return jsonify({"ok": False, "error": "El nombre del archivo no es válido"}), 400

        uploaded.save(os.path.join(COEFFS_DIR, filename))
        return jsonify({"ok": True, "filename": filename})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 500

@dsp_bp.route("/api/fir/<int:ch>", methods=("GET", "POST"))
def channel_fir(ch):
    c = None
    try:
        if ch not in range(8):
            return jsonify({"ok": False, "error": "Canal de salida no válido"}), 200

        updates = None
        if request.method == "POST":
            data = request.get_json(silent=True)
            if not isinstance(data, dict) or not isinstance(data.get("enabled"), bool):
                return jsonify({"ok": False, "error": "El estado enabled debe ser booleano"}), 200
            enabled = data["enabled"]
            filename = data.get("filename", "")
            if enabled:
                if not isinstance(filename, str) or not filename:
                    return jsonify({"ok": False, "error": "Selecciona un archivo WAV"}), 200
                safe_filename = secure_filename(filename)
                if (
                    safe_filename != filename
                    or not filename.lower().endswith(".wav")
                    or not os.path.isfile(os.path.join(COEFFS_DIR, filename))
                ):
                    return jsonify({"ok": False, "error": "El archivo WAV seleccionado no existe"}), 200
                updates = {"enabled": True, "filename": filename}
            else:
                updates = {"enabled": False, "filename": ""}

        c = get_cdsp()
        try:
            cfg = c.config.active()
            if updates is None:
                filters = cfg.get("filters", {})
                pipeline = cfg.get("pipeline", [])
            else:
                filters = cfg.setdefault("filters", {})
                pipeline = cfg.setdefault("pipeline", [])
            if not isinstance(filters, dict) or not isinstance(pipeline, list):
                raise ValueError("La configuración de filtros o pipeline no es válida")

            filter_name = f"fir_ch{ch}"
            if updates is None:
                filter_config = filters.get(filter_name, {})
                parameters = (
                    filter_config.get("parameters", {})
                    if isinstance(filter_config, dict)
                    else {}
                )
                filepath = parameters.get("filename", "") if isinstance(parameters, dict) else ""
                filename = os.path.basename(str(filepath).replace("\\", "/")) if filepath else ""
                return jsonify({
                    "ok": True,
                    "enabled": fir_channel_active(cfg, ch),
                    "filename": filename,
                }), 200

            if updates["enabled"]:
                filters[filter_name] = {
                    "type": "Conv",
                    "parameters": {
                        "type": "Wav",
                        "filename": os.path.join(COEFFS_DIR, updates["filename"]),
                    },
                }
                filter_step = next(
                    (
                        step for step in pipeline
                        if isinstance(step, dict)
                        and step.get("type") == "Filter"
                        and isinstance(step.get("channels"), (list, tuple))
                        and ch in step["channels"]
                    ),
                    None,
                )
                if filter_step is None:
                    pipeline.append({"type": "Filter", "channels": [ch], "names": [filter_name]})
                else:
                    names = filter_step.setdefault("names", [])
                    if not isinstance(names, list):
                        raise ValueError("La lista names del pipeline no es válida")
                    if filter_name not in names:
                        names.append(filter_name)
            else:
                for step in pipeline:
                    if (
                        isinstance(step, dict)
                        and step.get("type") == "Filter"
                        and isinstance(step.get("channels"), (list, tuple))
                        and ch in step["channels"]
                        and isinstance(step.get("names"), list)
                    ):
                        step["names"] = [name for name in step["names"] if name != filter_name]

            c.config.set_active(cfg)
            return jsonify({
                "ok": True,
                "enabled": updates["enabled"],
                "filename": updates["filename"],
            }), 200
        finally:
            c.disconnect()
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 200

@dsp_bp.route("/api/xover/<int:ch>", methods=("GET", "POST"))
def channel_xover(ch):
    c = None
    try:
        if ch not in range(8):
            return jsonify({"ok": False, "error": "Canal de salida no válido"}), 404

        updates = None
        if request.method == "POST":
            data = request.get_json(silent=True)
            if not isinstance(data, dict) or not isinstance(data.get("filters"), dict):
                return jsonify({"ok": False, "error": "Se requiere un objeto 'filters'"}), 400
            updates = {}
            for kind, filter_name in get_xover_map(8)[ch].items():
                values = data["filters"].get(kind)
                if not isinstance(values, dict):
                    return jsonify({"ok": False, "error": f"Falta la configuración de {kind}"}), 400
                filter_type = values.get("type")
                suffix = "Lowpass" if kind == "lowpass" else "Highpass"
                if filter_type in (f"LinkwitzRiley{suffix}", f"Butterworth{suffix}"):
                    filter_type = filter_type[:-len(suffix)]
                if filter_type not in XOVER_TYPES:
                    return jsonify({"ok": False, "error": f"Tipo de filtro no válido para {kind}"}), 400
                try:
                    freq = float(values.get("freq"))
                    order = int(values.get("order"))
                except (TypeError, ValueError):
                    return jsonify({"ok": False, "error": f"Frecuencia u orden no válidos para {kind}"}), 400
                if not math.isfinite(freq) or not 20 <= freq <= 20000:
                    return jsonify({"ok": False, "error": "La frecuencia debe estar entre 20 y 20000 Hz"}), 400
                if order not in XOVER_ORDERS or str(values.get("order")) not in ("2", "4", "6", "8"):
                    return jsonify({"ok": False, "error": "El orden debe ser 2, 4, 6 u 8"}), 400
                updates[filter_name] = {
                    "type": filter_type + suffix,
                    "freq": freq,
                    "order": order,
                }

        c = get_cdsp()
        try:
            cfg = c.config.active()
            n_ch_x = len(cfg.get('mixers', {}).get('stereo_a_3vias', {}).get('mapping', [])) or 6
            xmap = get_xover_map(n_ch_x)
            if ch not in xmap:
                return jsonify({'ok': False, 'error': 'Canal de salida no válido'}), 404
            n_ch_x = len(cfg.get('mixers', {}).get('stereo_a_3vias', {}).get('mapping', [])) or 6
            xmap = get_xover_map(n_ch_x)
            if ch not in xmap:
                return jsonify({'ok': False, 'error': 'Canal de salida no válido'}), 200
            filters = cfg.get("filters", {})
            if not isinstance(filters, dict):
                if updates is not None:
                    return jsonify({"ok": False, "error": "La configuración de filtros no es válida"}), 404
                filters = {}

            result = {}
            for kind, filter_name in xmap[ch].items():
                filter_config = filters.get(filter_name)
                parameters = (
                    filter_config.get("parameters")
                    if isinstance(filter_config, dict)
                    else None
                )
                if updates is None:
                    suffix = "Lowpass" if kind == "lowpass" else "Highpass"
                    default = XOVER_DEFAULTS[ch][kind]
                    if isinstance(parameters, dict):
                        filter_type = parameters.get("type")
                        try:
                            freq = float(parameters.get("freq"))
                            order = int(parameters.get("order"))
                        except (TypeError, ValueError):
                            parameters = None
                        else:
                            if (
                                filter_type not in (f"LinkwitzRiley{suffix}", f"Butterworth{suffix}")
                                or not math.isfinite(freq)
                                or not 20 <= freq <= 20000
                                or order not in XOVER_ORDERS
                                or str(parameters.get("order")) not in ("2", "4", "6", "8")
                            ):
                                parameters = None
                    if parameters is None:
                        result[kind] = default.copy()
                    else:
                        result[kind] = {
                            "type": filter_type,
                            "freq": freq,
                            "order": order,
                        }
                    continue

                if not isinstance(filter_config, dict) or not isinstance(parameters, dict):
                    return jsonify({"ok": False, "error": f"No existe una configuración válida para '{filter_name}'"}), 404
                parameters.update(updates[filter_name])
                filter_config["parameters"] = parameters
                result[kind] = {
                    "type": parameters.get("type"),
                    "freq": parameters.get("freq"),
                    "order": parameters.get("order"),
                }

            if updates is not None:
                c.config.set_active(cfg)
            return jsonify({"ok": True, "ch": ch, "filters": result})
        finally:
            c.disconnect()
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 200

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


FIR_PROFILES = {
    "lineal": "01_Ref_Lineal.wav",
    "harman": "02_Curva_Harman.wav",
    "cine": "03_Modo_Cine.wav",
    "valvulas": "04_Valvulas_ON.wav",
}

@dsp_bp.route("/api/fir/profile", methods=("GET", "POST"))
def fir_profile():
    c = None
    try:
        c = get_cdsp()
        try:
            cfg = c.config.active()
            filters = cfg.setdefault("filters", {})
            pipeline = cfg.setdefault("pipeline", [])

            if request.method == "GET":
                f0 = filters.get("fir_ch0", {}).get("parameters", {}).get("filename", "")
                fname = os.path.basename(str(f0).replace("\\", "/")) if f0 else ""
                active_prof = next((k for k, v in FIR_PROFILES.items() if v == fname and fir_channel_active(cfg, 0)), "")
                return jsonify({"ok": True, "profile": active_prof, "filename": fname}), 200

            data = request.get_json(silent=True) or {}
            prof = str(data.get("profile", "")).strip().lower()
            if prof in ("", "off", "none", "bypass"):
                for ch in range(len(cfg.get('mixers', {}).get('stereo_a_3vias', {}).get('mapping', [])) or 6):
                    filter_name = f"fir_ch{ch}"
                    for step in pipeline:
                        if (
                            isinstance(step, dict)
                            and step.get("type") == "Filter"
                            and isinstance(step.get("channels"), (list, tuple))
                            and ch in step["channels"]
                            and isinstance(step.get("names"), list)
                        ):
                            step["names"] = [n for n in step["names"] if n != filter_name]
                c.config.set_active(cfg)
                return jsonify({"ok": True, "profile": "", "filename": ""}), 200

            if prof not in FIR_PROFILES:
                return jsonify({"ok": False, "error": "Perfil FIR desconocido"}), 200

            target_file = FIR_PROFILES[prof]
            full_path = os.path.join(COEFFS_DIR, target_file)
            if not os.path.isfile(full_path):
                return jsonify({"ok": False, "error": f"Falta archivo {target_file}"}), 200

            for ch in range(len(cfg.get('mixers', {}).get('stereo_a_3vias', {}).get('mapping', [])) or 6):
                filter_name = f"fir_ch{ch}"
                filters[filter_name] = {
                    "type": "Conv",
                    "parameters": {"type": "Wav", "filename": full_path},
                }
                filter_step = next(
                    (
                        step for step in pipeline
                        if isinstance(step, dict)
                        and step.get("type") == "Filter"
                        and isinstance(step.get("channels"), (list, tuple))
                        and ch in step["channels"]
                    ),
                    None,
                )
                if filter_step is None:
                    pipeline.append({"type": "Filter", "channels": [ch], "names": [filter_name]})
                else:
                    names = filter_step.setdefault("names", [])
                    if filter_name not in names:
                        names.append(filter_name)

            c.config.set_active(cfg)
            return jsonify({"ok": True, "profile": prof, "filename": target_file}), 200
        finally:
            c.disconnect()
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200


import json, shutil, yaml

ACTIVE_YAML_PATH = "/home/diro/camilladsp/configs/crossover_3vias.yml"
PRESETS_JSON_PATH = "/home/diro/camilladsp/configs/presets.json"

@dsp_bp.route("/api/save_yaml", methods=("POST",))
def save_yaml():
    c = None
    try:
        c = get_cdsp()
        try:
            cfg = c.config.active()
            if os.path.isfile(ACTIVE_YAML_PATH):
                shutil.copy2(ACTIVE_YAML_PATH, ACTIVE_YAML_PATH + ".bak")
            with open(ACTIVE_YAML_PATH, "w", encoding="utf-8") as f:
                yaml.safe_dump(cfg, f, sort_keys=False, allow_unicode=True)
            return jsonify({"ok": True, "path": ACTIVE_YAML_PATH}), 200
        finally:
            c.disconnect()
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200

@dsp_bp.route("/api/presets", methods=("GET", "POST"))
def system_presets():
    try:
        presets = {}
        if os.path.isfile(PRESETS_JSON_PATH):
            with open(PRESETS_JSON_PATH, "r", encoding="utf-8") as f:
                presets = json.load(f)
        if request.method == "GET":
            meta = {k: {"name": v.get("name", f"Memoria {k}"), "saved_at": v.get("saved_at", "")} for k, v in presets.items()}
            return jsonify({"ok": True, "presets": meta}), 200
        data = request.get_json(silent=True) or {}
        action = str(data.get("action", "")).strip()
        slot = str(data.get("slot", "")).strip().upper()
        if slot not in ("A", "B", "C", "D"):
            return jsonify({"ok": False, "error": "Slot no valido"}), 200
        c = get_cdsp()
        try:
            if action == "save":
                from datetime import datetime
                name = str(data.get("name") or f"Memoria {slot}").strip()[:28]
                presets[slot] = {"name": name, "saved_at": datetime.now().strftime("%d/%m %H:%M"), "config": c.config.active()}
                with open(PRESETS_JSON_PATH, "w", encoding="utf-8") as f:
                    json.dump(presets, f, indent=2)
                return jsonify({"ok": True, "slot": slot, "name": name}), 200
            if action == "load":
                if slot not in presets or "config" not in presets[slot]:
                    return jsonify({"ok": False, "error": f"Memoria {slot} vacia"}), 200
                c.config.set_active(presets[slot]["config"])
                return jsonify({"ok": True, "slot": slot, "name": presets[slot].get("name", f"Memoria {slot}")}), 200
            return jsonify({"ok": False, "error": "Accion no valida"}), 200
        finally:
            c.disconnect()
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200


@dsp_bp.route("/api/topology", methods=("GET", "POST"))
def system_topology():
    c = None
    try:
        c = get_cdsp()
        try:
            cfg = c.config.active()
            mixer = cfg.setdefault("mixers", {}).setdefault("stereo_a_3vias", {})
            mapping = mixer.get("mapping", [])
            cur_ways = max(2, min(4, len(mapping) // 2)) if mapping else 3

            if request.method == "GET":
                return jsonify({"ok": True, "ways": cur_ways, "channels": cur_ways * 2}), 200

            data = request.get_json(silent=True) or {}
            ways = int(data.get("ways", 3))
            if ways not in (2, 3, 4):
                return jsonify({"ok": False, "error": "Topologia debe ser 2, 3 o 4 vias"}), 200

            n_ch = ways * 2
            cfg["devices"]["playback"]["channels"] = n_ch
            mixer["channels"] = {"in": 2, "out": n_ch}
            mixer["mapping"] = [
                {"dest": i, "sources": [{"channel": i % 2, "gain": 0.0, "inverted": False, "mute": False, "scale": None}], "mute": None}
                for i in range(n_ch)
            ]

            flt = cfg.setdefault("filters", {})
            for dn in get_delay_names(n_ch):
                flt.setdefault(dn, {"type": "Delay", "description": None, "parameters": {"delay": 0.0, "unit": "ms", "subsample": True}})

            presets_xover = {
                2: [("corte_graves_hp", "LinkwitzRileyHighpass", 20.0, 4), ("corte_graves_lp", "LinkwitzRileyLowpass", 2000.0, 4),
                    ("corte_agudos_hp", "LinkwitzRileyHighpass", 2000.0, 4), ("corte_agudos_lp", "LinkwitzRileyLowpass", 20000.0, 4)],
                3: [("corte_graves_hp", "LinkwitzRileyHighpass", 20.0, 4), ("corte_graves_lp", "LinkwitzRileyLowpass", 300.0, 4),
                    ("corte_medios_hp", "LinkwitzRileyHighpass", 300.0, 4), ("corte_medios_lp", "LinkwitzRileyLowpass", 3000.0, 4),
                    ("corte_agudos_hp", "LinkwitzRileyHighpass", 3000.0, 4), ("corte_agudos_lp", "LinkwitzRileyLowpass", 20000.0, 4)],
                4: [("corte_sub_hp", "LinkwitzRileyHighpass", 20.0, 4), ("corte_sub_lp", "LinkwitzRileyLowpass", 80.0, 4),
                    ("corte_graves_hp", "LinkwitzRileyHighpass", 80.0, 4), ("corte_graves_lp", "LinkwitzRileyLowpass", 350.0, 4),
                    ("corte_medios_hp", "LinkwitzRileyHighpass", 350.0, 4), ("corte_medios_lp", "LinkwitzRileyLowpass", 3200.0, 4),
                    ("corte_agudos_hp", "LinkwitzRileyHighpass", 3200.0, 4), ("corte_agudos_lp", "LinkwitzRileyLowpass", 20000.0, 4)],
            }
            for fname, ftype, ffreq, ford in presets_xover[ways]:
                flt[fname] = {"type": "BiquadCombo", "description": None, "parameters": {"type": ftype, "freq": ffreq, "order": ford}}

            xmap = get_xover_map(n_ch)
            dnames = get_delay_names(n_ch)
            new_pipe = [{"type": "Mixer", "name": "stereo_a_3vias", "description": None, "bypassed": None}]
            for ch in range(n_ch):
                names = [xmap[ch]["highpass"], xmap[ch]["lowpass"], dnames[ch]]
                if ch >= n_ch - 2 and "ganancia_seguridad_agudos" in flt:
                    names.append("ganancia_seguridad_agudos")
                new_pipe.append({"type": "Filter", "channels": [ch], "names": names, "description": None, "bypassed": None})
            cfg["pipeline"] = new_pipe

            c.config.set_active(cfg)
            return jsonify({"ok": True, "ways": ways, "channels": n_ch}), 200
        finally:
            c.disconnect()
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200

@dsp_bp.route("/api/dynamics", methods=("GET", "POST"))
def system_dynamics():
    c = None
    try:
        c = get_cdsp()
        try:
            cfg = c.config.active()
            filters = cfg.setdefault("filters", {})
            procs = cfg.get("processors")
            if not isinstance(procs, dict):
                procs = {}
                cfg["processors"] = procs
            pipeline = cfg.setdefault("pipeline", [])

            if request.method == "GET":
                sub_f = filters.get("subsonic_hpf", {}).get("parameters", {})
                comp_p = procs.get("master_comp", {}).get("parameters", {})
                gate_p = procs.get("master_gate", {}).get("parameters", {})
                loud_p = procs.get("master_loudness", {}).get("parameters", {})

                sub_on = any(isinstance(s, dict) and s.get("type") == "Filter" and "subsonic_hpf" in s.get("names", []) for s in pipeline)
                comp_on = any(isinstance(s, dict) and s.get("type") == "Processor" and s.get("name") == "master_comp" for s in pipeline)
                gate_on = any(isinstance(s, dict) and s.get("type") == "Processor" and s.get("name") == "master_gate" for s in pipeline)
                loud_on = any(isinstance(s, dict) and s.get("type") == "Processor" and s.get("name") == "master_loudness" for s in pipeline)

                return jsonify({
                    "ok": True,
                    "subsonic": {"on": sub_on, "freq": sub_f.get("freq", 22.0), "order": sub_f.get("order", 4)},
                    "comp": {
                        "on": comp_on,
                        "threshold": comp_p.get("threshold", -18.0),
                        "ratio": comp_p.get("factor", 2.5),
                        "attack": comp_p.get("attack", 15.0),
                        "release": comp_p.get("release", 120.0),
                        "makeup": comp_p.get("makeup_gain", 2.0),
                        "soft_clip": comp_p.get("soft_clip", True),
                    },
                    "gate": {
                        "on": gate_on,
                        "threshold": gate_p.get("threshold", -62.0),
                        "attenuation": gate_p.get("attenuation", -24.0),
                        "attack": gate_p.get("attack", 10.0),
                        "release": gate_p.get("release", 180.0),
                    },
                    "loudness": {
                        "on": loud_on,
                        "ref_level": loud_p.get("reference_level", -25.0),
                        "low_boost": loud_p.get("low_boost", 5.0),
                        "high_boost": loud_p.get("high_boost", 3.5),
                    }
                }), 200

            data = request.get_json(silent=True) or {}
            sub = data.get("subsonic", {})
            comp = data.get("comp", {})
            gate = data.get("gate", {})
            loud = data.get("loudness", {})

            # 1. Filtro Subsonico
            filters["subsonic_hpf"] = {
                "type": "BiquadCombo",
                "parameters": {
                    "type": "ButterworthHighpass",
                    "freq": max(12.0, min(60.0, float(sub.get("freq", 22.0)))),
                    "order": int(sub.get("order", 4)) if int(sub.get("order", 4)) in (2, 4, 6, 8) else 4,
                }
            }

            # 2. Compresor Maestro
            procs["master_comp"] = {
                "type": "Compressor",
                "parameters": {
                    "channels": 2,
                    "monitor_channels": [0, 1],
                    "process_channels": [0, 1],
                    "attack": max(0.5, min(200.0, float(comp.get("attack", 15.0)))),
                    "release": max(10.0, min(1000.0, float(comp.get("release", 120.0)))),
                    "threshold": max(-50.0, min(0.0, float(comp.get("threshold", -18.0)))),
                    "factor": max(1.0, min(20.0, float(comp.get("ratio", 2.5)))),
                    "makeup_gain": max(-6.0, min(18.0, float(comp.get("makeup", 2.0)))),
                    "soft_clip": bool(comp.get("soft_clip", True)),
                }
            }

            # 3. Expansor / NoiseGate
            procs["master_gate"] = {
                "type": "NoiseGate",
                "parameters": {
                    "channels": 2,
                    "monitor_channels": [0, 1],
                    "process_channels": [0, 1],
                    "attack": max(0.5, min(200.0, float(gate.get("attack", 10.0)))),
                    "release": max(10.0, min(1000.0, float(gate.get("release", 180.0)))),
                    "threshold": max(-90.0, min(-20.0, float(gate.get("threshold", -62.0)))),
                    "attenuation": max(-80.0, min(0.0, float(gate.get("attenuation", -24.0)))),
                }
            }

            # 4. Loudness Fisiologico
            procs["master_loudness"] = {
                "type": "Loudness",
                "parameters": {
                    "reference_level": max(-50.0, min(-5.0, float(loud.get("ref_level", -25.0)))),
                    "low_boost": max(0.0, min(12.0, float(loud.get("low_boost", 5.0)))),
                    "high_boost": max(0.0, min(12.0, float(loud.get("high_boost", 3.5)))),
                }
            }

            # Reconstruir pasos previos al Mixer en el pipeline
            clean_pipe = [
                s for s in pipeline
                if not (isinstance(s, dict) and (
                    (s.get("type") == "Filter" and s.get("names") == ["subsonic_hpf"]) or
                    (s.get("type") == "Processor" and s.get("name") in ("master_comp", "master_gate", "master_loudness"))
                ))
            ]
            pre_steps = []
            if sub.get("on"):
                pre_steps.append({"type": "Filter", "channels":, "names": ["subsonic_hpf"]})
            if gate.get("on"):
                pre_steps.append({"type": "Processor", "name": "master_gate"})
            if comp.get("on"):
                pre_steps.append({"type": "Processor", "name": "master_comp"})
            if loud.get("on"):
                pre_steps.append({"type": "Processor", "name": "master_loudness"})

            cfg["pipeline"] = pre_steps + clean_pipe
            c.config.set_active(cfg)
            return jsonify({"ok": True}), 200
        finally:
            c.disconnect()
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200
