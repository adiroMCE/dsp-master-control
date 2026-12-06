from pathlib import Path
import re
from flask import Blueprint, jsonify, request, send_file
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

@dsp_bp.route("/api/download_manual")
def download_manual():
    return send_file("/home/diro/camilladsp/webapp/MANUAL_TECNICO_ACUSTICO.md", as_attachment=True)


@dsp_bp.route("/api/fx_rack/lv2_list", methods=["GET"])
def api_fx_lv2_list():
    import os, glob, subprocess
    plugins = []
    seen = set()
    # 1. Intentar lv2ls si esta instalado
    try:
        out = subprocess.check_output(["lv2ls"], text=True, stderr=subprocess.DEVNULL, timeout=3)
        for line in out.splitlines():
            uri = line.strip()
            if uri and uri not in seen:
                seen.add(uri)
                plugins.append({"uri": uri, "name": uri.rstrip("/").split("/")[-1]})
    except Exception:
        pass
    if plugins:
        return jsonify({"ok": True, "count": len(plugins), "plugins": plugins})
    # 2. Fallback si lv2ls no devolvio nada
    for base in ["/usr/lib/lv2", "/usr/local/lib/lv2", os.path.expanduser("~/.lv2")]:
        for bundle in sorted(glob.glob(os.path.join(base, "*.lv2"))):
            bname = os.path.basename(bundle).replace(".lv2", "")
            uri = f"file://{bundle}"
            if bname not in seen:
                seen.add(bname)
                plugins.append({"uri": uri, "name": f"{bname} ({base.split('/')[-2]})"})
    return jsonify({"ok": True, "count": len(plugins), "plugins": plugins})


@dsp_bp.route("/api/fx_rack/lv2_controls", methods=["GET", "POST"])
def api_fx_lv2_controls():
    import subprocess, re, os
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        sym = (data.get("symbol") or "").strip()
        val = data.get("value")
        fifo = "/tmp/lv2_jalv.fifo"
        if sym and val is not None and os.path.exists(fifo):
            try:
                fd = os.open(fifo, os.O_WRONLY | os.O_NONBLOCK)
                os.write(fd, f"{sym} = {val}\n".encode("utf-8"))
                os.close(fd)
                return jsonify({"ok": True})
            except Exception as e:
                return jsonify({"ok": False, "error": str(e)})
        return jsonify({"ok": False, "error": "Host jalv CLI no activo"})

    uri = (request.args.get("uri") or "").strip()
    if not uri:
        return jsonify({"ok": False, "controls": []})
    try:
        out = subprocess.check_output(["lv2info", uri], text=True, stderr=subprocess.DEVNULL, timeout=5)
        controls = []
        for b in out.split("Port ")[1:]:
            if "Input Port" not in b or "Control Port" not in b:
                continue
            sym_m = re.search(r'Symbol:\s*(\S+)', b)
            name_m = re.search(r'Name:\s*(.+)', b)
            min_m = re.search(r'Minimum:\s*([-\d.eE+]+)', b)
            max_m = re.search(r'Maximum:\s*([-\d.eE+]+)', b)
            def_m = re.search(r'Default:\s*([-\d.eE+]+)', b)
            if sym_m and min_m and max_m:
                mn, mx = float(min_m.group(1)), float(max_m.group(1))
                df = float(def_m.group(1)) if def_m else (mn + mx) / 2.0
                if mn < mx:
                    controls.append({
                        "symbol": sym_m.group(1).strip(),
                        "name": (name_m.group(1).strip() if name_m else sym_m.group(1).strip()),
                        "min": mn,
                        "max": mx,
                        "default": df,
                        "is_int": ("Integer" in b or "Toggled" in b)
                    })
        return jsonify({"ok": True, "controls": controls[:18]})
    except Exception as e:
        return jsonify({"ok": False, "controls": [], "error": str(e)})

@dsp_bp.route("/api/fx_rack/lv2_host", methods=["GET", "POST"])
def api_fx_lv2_host():
  try:
    import subprocess, shutil, time, glob, os, re
    action = "status"
    uri = ""
    ui_mode = "web"
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        action = data.get("action", "status")
        uri = (data.get("uri") or "").strip()
        ui_mode = data.get("ui_mode", "web")

    def switch_camilla_capture(dev_name):
        for ypath in glob.glob("/home/diro/camilladsp/configs/*.yml"):
            txt = Path(ypath).read_text(encoding="utf-8")
            if "hw:Loopback,1,0" in txt or "hw:Loopback,1,2" in txt:
                new_txt = re.sub(r'(capture:.*?device:\s*)hw:Loopback,1,[02]', r'\g<1>' + dev_name, txt, count=1, flags=re.DOTALL)
                if new_txt != txt:
                    Path(ypath).write_text(new_txt, encoding="utf-8")
        try:
            from camilladsp import CamillaClient
            c = CamillaClient("127.0.0.1", 1234)
            c.connect(); c.general.reload(); c.disconnect()
        except Exception:
            subprocess.run(["pkill", "-HUP", "camilladsp"], stderr=subprocess.DEVNULL)

    def get_state():
        jalv_proc = ""
        try:
            out = subprocess.check_output(["pgrep", "-af", "jalv"], text=True).strip()
            lines = [l for l in out.splitlines() if "pgrep" not in l]
            jalv_proc = lines[0] if lines else ""
        except Exception:
            pass
        series_active = any("hw:Loopback,1,2" in Path(p).read_text(encoding="utf-8") for p in glob.glob("/home/diro/camilladsp/configs/*.yml"))
        return jalv_proc, series_active

    if action == "bypass_on":
        switch_camilla_capture("hw:Loopback,1,0")
        jproc, _ = get_state()
        return jsonify({"ok": True, "running": bool(jproc), "series": False, "info": "BYPASS LV2: Roon -> CamillaDSP directo"})

    if action == "bypass_off":
        jproc, _ = get_state()
        if not jproc:
            return jsonify({"ok": False, "error": "Carga primero un plugin LV2 antes de activar la serie"})
        switch_camilla_capture("hw:Loopback,1,2")
        return jsonify({"ok": True, "running": True, "series": True, "info": "EN SERIE: Roon -> LV2 -> CamillaDSP"})

    if action == "stop":
        switch_camilla_capture("hw:Loopback,1,0")
        for proc_name in ["jalv", "zita-a2j", "zita-j2a", "jackd"]:
            subprocess.run(["pkill", "-f", proc_name], stderr=subprocess.DEVNULL)
        return jsonify({"ok": True, "running": False, "series": False, "info": "Host LV2 detenido (Audio directo)"})

    if action == "start":
        if not uri:
            return jsonify({"ok": False, "error": "Selecciona primero un plugin LV2"})
        switch_camilla_capture("hw:Loopback,1,2")
        time.sleep(0.2)
        for proc_name in ["jalv", "zita-a2j", "zita-j2a"]:
            subprocess.run(["pkill", "-f", proc_name], stderr=subprocess.DEVNULL)
        time.sleep(0.15)

        env = dict(os.environ)
        env["DISPLAY"] = ":99"
        env["JACK_NO_AUDIO_RESERVATION"] = "1"

        if subprocess.run(["pgrep", "-x", "jackd"], stdout=subprocess.DEVNULL).returncode != 0:
            subprocess.Popen(["jackd", "-R", "-d", "dummy", "-r", "96000", "-p", "512"],
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env, start_new_session=True)
            time.sleep(0.4)

        subprocess.Popen(["zita-a2j", "-j", "Roon_In", "-d", "hw:Loopback,1,0", "-r", "96000", "-p", "512", "-c", "2"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env, start_new_session=True)
        subprocess.Popen(["zita-j2a", "-j", "Camilla_Out", "-d", "hw:Loopback,0,2", "-r", "96000", "-p", "512", "-c", "2"],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env, start_new_session=True)

        if ui_mode == "web":
            fifo = "/tmp/lv2_jalv.fifo"
            if os.path.exists(fifo):
                os.unlink(fifo)
            os.mkfifo(fifo)
            jalv_bin = "jalv"
            cmd = f"tail -f {fifo} | jalv -n LV2_Insert {uri}"
            proc = subprocess.Popen(["/bin/bash", "-c", cmd], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=env, start_new_session=True)
            time.sleep(0.45)
        else:
            jalv_bin = next((b for b in ["jalv.gtk3", "jalv.qt5", "jalv"] if shutil.which(b)), "jalv")
            proc = subprocess.Popen([jalv_bin, "-n", "LV2_Insert", uri], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=env, start_new_session=True)
            time.sleep(0.9)

        if proc.poll() is not None:
            switch_camilla_capture("hw:Loopback,1,0")
            err = (proc.stderr.read() or b"").decode("utf-8", errors="ignore").strip().splitlines()
            return jsonify({"ok": False, "running": False, "series": False, "error": err[-1] if err else "Error al cargar plugin LV2"})

        try:
            ports = subprocess.check_output(["jack_lsp"], text=True, env=env).splitlines()
            lv2_ins = [p for p in ports if p.startswith("LV2_Insert:") and ("in" in p.lower() or "input" in p.lower())]
            lv2_outs = [p for p in ports if p.startswith("LV2_Insert:") and ("out" in p.lower() or "output" in p.lower())]
            if len(lv2_ins) >= 2 and len(lv2_outs) >= 2:
                subprocess.run(["jack_connect", "Roon_In:capture_1", lv2_ins[0]], env=env, stderr=subprocess.DEVNULL)
                subprocess.run(["jack_connect", "Roon_In:capture_2", lv2_ins[1]], env=env, stderr=subprocess.DEVNULL)
                subprocess.run(["jack_connect", lv2_outs[0], "Camilla_Out:playback_1"], env=env, stderr=subprocess.DEVNULL)
                subprocess.run(["jack_connect", lv2_outs[1], "Camilla_Out:playback_2"], env=env, stderr=subprocess.DEVNULL)
            elif len(lv2_ins) == 1 and len(lv2_outs) >= 1:
                subprocess.run(["jack_connect", "Roon_In:capture_1", lv2_ins[0]], env=env, stderr=subprocess.DEVNULL)
                subprocess.run(["jack_connect", lv2_outs[0], "Camilla_Out:playback_1"], env=env, stderr=subprocess.DEVNULL)
                subprocess.run(["jack_connect", lv2_outs[-1], "Camilla_Out:playback_2"], env=env, stderr=subprocess.DEVNULL)
        except Exception:
            pass

        short_name = uri.rstrip("/").split("/")[-1]
        return jsonify({"ok": True, "running": True, "series": True, "info": f"EN SERIE ({jalv_bin}): {short_name}"})

    jproc, series_active = get_state()
    return jsonify({
        "ok": True,
        "running": bool(jproc),
        "series": series_active,
        "info": ("EN SERIE: Roon -> LV2 -> CamillaDSP" if (jproc and series_active) else ("BYPASS LV2 (Plugin cargado en pausa)" if jproc else "Host LV2 en espera"))
    })
  except Exception as _e:
    return jsonify({"ok": False, "error": str(_e)})
