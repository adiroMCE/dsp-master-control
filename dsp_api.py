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
    import subprocess
    import tempfile
    import yaml

    c = None
    temp_path = None
    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            raise ValueError("Se requiere un objeto JSON")
        ch, param, val = int(data.get("ch")), data.get("param"), data.get("val")

        c = get_cdsp()
        cfg = c.config.active()
        mapping = cfg.get("mixers", {}).get("stereo_a_3vias", {}).get("mapping", [])
        row = next(
            (item for item in mapping if item.get("dest") == ch),
            None,
        )
        if row is None:
            raise ValueError(f"Canal de salida no válido: {ch}")
        sources = row.get("sources")
        if not isinstance(sources, list) or not sources:
            raise ValueError(f"El canal {ch} no tiene fuentes válidas")

        d_names = get_delay_names(len(mapping))
        if param == "in_ch":
            sources[0]["channel"] = int(val)
        elif param == "gain":
            if "delta" in data:
                delta = float(data["delta"])
                current_gain = float(sources[0].get("gain", 0.0))
                requested_gain = current_gain + delta
            else:
                requested_gain = float(val)
            if not math.isfinite(requested_gain):
                raise ValueError("La ganancia debe ser un número finito")
            gain = round(max(-30.0, min(6.0, requested_gain)), 2)
            for source in sources:
                source["gain"] = gain
        elif param == "inverted":
            inverted = not bool(sources[0].get("inverted", False))
            for source in sources:
                source["inverted"] = inverted
        elif param == "mute":
            current_mute = bool(row.get("mute", False)) or any(
                bool(source.get("mute", False)) for source in sources
            )
            muted = not current_mute
            row["mute"] = muted
            for source in sources:
                source["mute"] = muted
        elif param == "delay":
            cfg.get("filters").get(d_names[ch]).get("parameters")["delay"] = max(0.0, round(float(val), 3))
        else:
            raise ValueError(f"Parámetro no válido: {param}")

        active_config_path = "/home/diro/camilladsp/active_config.yml"
        temp_fd, temp_path = tempfile.mkstemp(
            prefix=".active_config_",
            suffix=".yml",
            dir=os.path.dirname(active_config_path),
        )
        with os.fdopen(temp_fd, "w", encoding="utf-8") as temp_file:
            yaml.safe_dump(cfg, temp_file, sort_keys=False, allow_unicode=True)

        os.chmod(temp_path, os.stat(active_config_path).st_mode)
        validation = subprocess.run(
            ["camilladsp", "-c", temp_path],
            capture_output=True,
            text=True,
            check=False,
        )
        if validation.returncode != 0:
            error = validation.stderr.strip() or validation.stdout.strip()
            raise ValueError(f"Configuración CamillaDSP no válida: {error}")

        os.replace(temp_path, active_config_path)
        temp_path = None
        c.config.set_active(cfg)
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)})
    finally:
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)
        if c is not None:
            c.disconnect()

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


DEFAULT_FIR_SLOTS = [
    {"id": "lineal",   "label": "Ref. Lineal",   "filename": "01_Ref_Lineal.wav"},
    {"id": "harman",   "label": "Curva Harman",  "filename": "02_Curva_Harman.wav"},
    {"id": "cine",     "label": "Modo Cine",     "filename": "03_Modo_Cine.wav"},
    {"id": "valvulas", "label": "Valvulas ON",   "filename": "04_Valvulas_ON.wav"},
    {"id": "slot5",    "label": "Sala Neutra",   "filename": "05_Sala_Neutra.wav"},
    {"id": "slot6",    "label": "Nocturno",      "filename": "06_Nocturno.wav"},
    {"id": "slot7",    "label": "Vocal / Jazz",  "filename": "07_Vocal_Jazz.wav"},
    {"id": "slot8",    "label": "Directo / Ref", "filename": "08_Directo_Ref.wav"},
]

def load_fir_slots():
    import json
    cfg_p = Path("/home/diro/camilladsp/webapp/fir_profiles_config.json")
    if cfg_p.exists():
        try:
            data = json.loads(cfg_p.read_text(encoding="utf-8"))
            if isinstance(data, list) and len(data) >= 4:
                return data
        except Exception:
            pass
    return [dict(x) for x in DEFAULT_FIR_SLOTS]

def get_fir_profiles_map():
    return {s["id"]: s["filename"] for s in load_fir_slots() if s.get("filename")}

@dsp_bp.route("/api/fir/profiles_cfg", methods=["GET", "POST"])
def api_fir_profiles_cfg():
    import json, glob
    cfg_p = Path("/home/diro/camilladsp/webapp/fir_profiles_config.json")
    if request.method == "POST":
        data = request.get_json(silent=True) or {}
        slots = data.get("slots", [])
        if isinstance(slots, list) and slots:
            cfg_p.write_text(json.dumps(slots, indent=2, ensure_ascii=False), encoding="utf-8")
            return jsonify({"ok": True, "slots": slots})
        return jsonify({"ok": False, "error": "Lista de perfiles invalida"})

    wavs = set()
    for d in ["/home/diro/camilladsp/coeffs", "/home/diro/camilladsp/fir", "/home/diro/camilladsp/configs"]:
        for w in glob.glob(f"{d}/*.wav"):
            wavs.add(os.path.basename(w))
    for s in DEFAULT_FIR_SLOTS:
        wavs.add(s["filename"])
    return jsonify({"ok": True, "slots": load_fir_slots(), "wavs": sorted(wavs)})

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
                active_prof = next((k for k, v in get_fir_profiles_map().items() if v == fname and fir_channel_active(cfg, 0)), "")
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

            if prof not in get_fir_profiles_map():
                return jsonify({"ok": False, "error": "Perfil FIR desconocido"}), 200

            target_file = get_fir_profiles_map()[prof]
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




@dsp_bp.route("/api/fx_rack/state", methods=["GET", "POST"])
def api_fx_rack_state():
    import json, glob, yaml, subprocess
    state_file = Path("/home/diro/camilladsp/webapp/fx_rack_state.json")
    default_state = {
        "ms": {"on": False, "width": 100.0, "mid_gain": 0.0, "side_gain": 0.0},
        "color": {"on": False, "mode": "tube", "drive": 35.0},
        "crossfeed": {"on": False, "amount": 30.0},
        "tilt": {"on": False, "slope": 0.0, "air": 0.0}
    }
    if request.method == "GET":
        if state_file.exists():
            try:
                st = json.loads(state_file.read_text(encoding="utf-8"))
                for k, v in default_state.items():
                    st.setdefault(k, v)
                return jsonify({"ok": True, **st})
            except Exception:
                pass
        return jsonify({"ok": True, **default_state})

    data = request.get_json(silent=True) or {}
    ms = data.get("ms", {})
    col = data.get("color", {})
    cf = data.get("crossfeed", {})
    tl = data.get("tilt", {})
    st = {
        "ms": {"on": bool(ms.get("on")), "width": float(ms.get("width", 100)), "mid_gain": float(ms.get("mid_gain", 0)), "side_gain": float(ms.get("side_gain", 0))},
        "color": {"on": bool(col.get("on")), "mode": str(col.get("mode", "tube")), "drive": float(col.get("drive", 35))},
        "crossfeed": {"on": bool(cf.get("on")), "amount": float(cf.get("amount", 30))},
        "tilt": {"on": bool(tl.get("on")), "slope": float(tl.get("slope", 0)), "air": float(tl.get("air", 0))}
    }
    state_file.write_text(json.dumps(st, indent=2), encoding="utf-8")

    # Aplicar filtros nativos en los YAML de CamillaDSP y recargar
    try:
        for ypath in glob.glob("/home/diro/camilladsp/configs/*.yml"):
            cfg = yaml.safe_load(Path(ypath).read_text(encoding="utf-8")) or {}
            filters = cfg.setdefault("filters", {})
            pipeline = cfg.setdefault("pipeline", [])

            # Limpiar filtros previos fx_*
            for fk in [k for k in list(filters.keys()) if k.startswith("fx_")]:
                del filters[fk]
            pipeline[:] = [step for step in pipeline if not (step.get("type") == "Filter" and any(n.startswith("fx_") for n in step.get("names", [])))]

            active_names = []
            # 1. Color Analogico (ecualizacion armonica calida o punch cinta)
            if st["color"]["on"] and st["color"]["drive"] > 0:
                drv = st["color"]["drive"] / 100.0
                if st["color"]["mode"] == "tube":
                    filters["fx_tube_warm"] = {"type": "Biquad", "parameters": {"type": "Peaking", "freq": 110.0, "q": 0.7, "gain": round(1.8 * drv, 2)}}
                    filters["fx_tube_smooth"] = {"type": "Biquad", "parameters": {"type": "Highshelf", "freq": 8500.0, "slope": 6.0, "gain": round(-1.4 * drv, 2)}}
                    active_names.extend(["fx_tube_warm", "fx_tube_smooth"])
                else:
                    filters["fx_tape_punch"] = {"type": "Biquad", "parameters": {"type": "Peaking", "freq": 65.0, "q": 0.9, "gain": round(2.2 * drv, 2)}}
                    filters["fx_tape_sat"] = {"type": "Biquad", "parameters": {"type": "Peaking", "freq": 3200.0, "q": 0.8, "gain": round(1.1 * drv, 2)}}
                    active_names.extend(["fx_tape_punch", "fx_tape_sat"])

            # 2. Tilt EQ & Excitador de Aire (0.0 ms latencia)
            if st["tilt"]["on"]:
                sl = st["tilt"]["slope"]
                air = st["tilt"]["air"]
                if abs(sl) >= 0.1:
                    filters["fx_tilt_low"] = {"type": "Biquad", "parameters": {"type": "Lowshelf", "freq": 350.0, "slope": 6.0, "gain": round(-sl, 2)}}
                    filters["fx_tilt_high"] = {"type": "Biquad", "parameters": {"type": "Highshelf", "freq": 2800.0, "slope": 6.0, "gain": round(sl, 2)}}
                    active_names.extend(["fx_tilt_low", "fx_tilt_high"])
                if abs(air) >= 0.1:
                    filters["fx_air_shelf"] = {"type": "Biquad", "parameters": {"type": "Highshelf", "freq": 12000.0, "slope": 6.0, "gain": round(air, 2)}}
                    active_names.append("fx_air_shelf")

            if active_names:
                pipeline.insert(0, {"type": "Filter", "channels": [0, 1], "names": active_names})

            Path(ypath).write_text(yaml.safe_dump(cfg, sort_keys=False), encoding="utf-8")

        try:
            from camilladsp import CamillaClient
            c = CamillaClient("127.0.0.1", 1234)
            c.connect(); c.general.reload(); c.disconnect()
        except Exception:
            subprocess.run(["pkill", "-HUP", "camilladsp"], stderr=subprocess.DEVNULL)
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)})


@dsp_bp.route("/api/manual_tecnico", methods=["GET"])
def api_manual_tecnico():
    from flask import Response, send_file
    mp = Path("/home/diro/camilladsp/webapp/MANUAL_TECNICO_ACUSTICO.md")
    if not mp.exists():
        return jsonify({"ok": False, "error": "Manual no encontrado"}), 404
    if request.args.get("download") == "1":
        return send_file(mp, as_attachment=True, download_name="MANUAL_TECNICO_ACUSTICO.md")
    txt = mp.read_text(encoding="utf-8")
    html = f"""<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Manual Técnico Acústico & DSP</title>
    <style>body{{background:#0b101b;color:#e2e8f0;font-family:system-ui,sans-serif;max-width:900px;margin:30px auto;padding:0 20px;line-height:1.6}}
    h1,h2{{color:#38bdf8;border-bottom:1px solid #1e293b;padding-bottom:6px}} code{{background:#1e293b;padding:2px 6px;border-radius:4px;color:#4ade80}}
    .bar{{display:flex;gap:12px;margin-bottom:20px}} a.btn{{background:#0284c7;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none;font-weight:600}}</style></head>
    <body><div class="bar"><a class="btn" href="/api/manual_tecnico?download=1">⬇ Descargar MANUAL_TECNICO_ACUSTICO.md</a></div>
    <pre style="white-space:pre-wrap;font-family:inherit;">{txt}</pre></body></html>"""
    return Response(html, mimetype="text/html")


@dsp_bp.route("/api/fx_rack/matrix", methods=["GET", "POST"])
def api_fx_rack_matrix():
    import json, glob, yaml, subprocess
    mfile = Path("/home/diro/camilladsp/webapp/fx_routing_matrix.json")
    default_matrix = {
        "sub":   {"pre": True,  "w": False, "m": False, "t": False},
        "comp":  {"pre": True,  "w": False, "m": False, "t": False},
        "gate":  {"pre": True,  "w": False, "m": False, "t": False},
        "loud":  {"pre": True,  "w": False, "m": False, "t": False},
        "color": {"pre": True,  "w": False, "m": False, "t": False},
        "tilt":  {"pre": True,  "w": False, "m": False, "t": False}
    }
    if request.method == "GET":
        if mfile.exists():
            try:
                cur = json.loads(mfile.read_text(encoding="utf-8"))
                for k, v in default_matrix.items():
                    cur.setdefault(k, v)
                return jsonify({"ok": True, "matrix": cur})
            except Exception:
                pass
        return jsonify({"ok": True, "matrix": default_matrix})

    data = request.get_json(silent=True) or {}
    mat = data.get("matrix", default_matrix)
    mfile.write_text(json.dumps(mat, indent=2), encoding="utf-8")

    # Re-aplicar los filtros activos segun la matriz Pre / Post-Crossover en CamillaDSP
    try:
        st_file = Path("/home/diro/camilladsp/webapp/fx_rack_state.json")
        st = json.loads(st_file.read_text(encoding="utf-8")) if st_file.exists() else {}

        for ypath in glob.glob("/home/diro/camilladsp/configs/*.yml"):
            cfg = yaml.safe_load(Path(ypath).read_text(encoding="utf-8")) or {}
            filters = cfg.setdefault("filters", {})
            pipeline = cfg.setdefault("pipeline", [])

            # Limpiar pasos previos fx_* del pipeline
            pipeline[:] = [s for s in pipeline if not (s.get("type") == "Filter" and any(n.startswith("fx_") for n in s.get("names", [])))]

            # Localizar indice del Mixer (divide Pre-Crossover y Post-Crossover)
            mixer_idx = next((i for i, s in enumerate(pipeline) if s.get("type") == "Mixer"), None)

            # Agrupar nombres de filtros fx_* disponibles en el YAML por modulo
            mod_filters = {
                "color": [k for k in filters if k.startswith("fx_tube_") or k.startswith("fx_tape_")],
                "tilt":  [k for k in filters if k.startswith("fx_tilt_") or k.startswith("fx_air_")],
                "sub":   [k for k in filters if k.startswith("dyn_sub")],
                "comp":  [k for k in filters if k.startswith("dyn_comp")],
                "gate":  [k for k in filters if k.startswith("dyn_gate")],
                "loud":  [k for k in filters if k.startswith("dyn_loud")],
            }

            pre_names = []
            post_w, post_m, post_t = [], [], []
            for mod, fnames in mod_filters.items():
                if not fnames:
                    continue
                row = mat.get(mod, default_matrix.get(mod, {}))
                if row.get("pre"): pre_names.extend(fnames)
                if row.get("w"):   post_w.extend(fnames)
                if row.get("m"):   post_m.extend(fnames)
                if row.get("t"):   post_t.extend(fnames)

            # Insertar pasos Post-Crossover (despues del Mixer)
            insert_pos = (mixer_idx + 1) if mixer_idx is not None else len(pipeline)
            for ch_list, names in [([0, 1], post_w), ([2, 3], post_m), ([4, 5], post_t)]:
                if names:
                    pipeline.insert(insert_pos, {"type": "Filter", "channels": ch_list, "names": names})
                    insert_pos += 1

            # Insertar paso Pre-Crossover (al inicio, sobre bus estereo)
            if pre_names:
                pipeline.insert(0, {"type": "Filter", "channels": [0, 1], "names": pre_names})

            Path(ypath).write_text(yaml.safe_dump(cfg, sort_keys=False), encoding="utf-8")

        try:
            from camilladsp import CamillaClient
            c = CamillaClient("127.0.0.1", 1234)
            c.connect(); c.general.reload(); c.disconnect()
        except Exception:
            subprocess.run(["pkill", "-HUP", "camilladsp"], stderr=subprocess.DEVNULL)
        return jsonify({"ok": True})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)})


_REVIEW_CACHE = {}

@dsp_bp.route("/api/media/review", methods=["GET"])
def api_media_review():
    import urllib.request, urllib.parse, json
    artist = (request.args.get("artist") or "").strip()
    album = (request.args.get("album") or "").strip()
    title = (request.args.get("title") or "").strip()
    if not artist and not album:
        return jsonify({"ok": False, "review": ""})

    cache_key = f"{artist.lower()}|{album.lower()}"
    if cache_key in _REVIEW_CACHE:
        return jsonify({"ok": True, **_REVIEW_CACHE[cache_key]})

    headers = {"User-Agent": "DSPMasterControl/1.0 (HiFi Audio Client)"}

    def wiki_search_summary(lang, query):
        try:
            q = urllib.parse.quote(query)
            url = f"https://{lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch={q}&format=json&srlimit=1"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=3.5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            hits = data.get("query", {}).get("search", [])
            if not hits:
                return None
            page_title = urllib.parse.quote(hits[0]["title"].replace(" ", "_"))
            sum_url = f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/{page_title}"
            req2 = urllib.request.Request(sum_url, headers=headers)
            with urllib.request.urlopen(req2, timeout=3.5) as resp2:
                sdata = json.loads(resp2.read().decode("utf-8"))
            extract = (sdata.get("extract") or "").strip()
            if len(extract) > 60:
                return {"source": f"Wikipedia ({lang.upper()})", "headline": sdata.get("title", album), "review": extract}
        except Exception:
            return None
        return None

    res = None
    if album:
        res = wiki_search_summary("es", f"{album} {artist} álbum") or wiki_search_summary("en", f"{album} {artist} album")
    if not res and artist:
        res = wiki_search_summary("es", f"{artist} música") or wiki_search_summary("en", f"{artist} musician")

    if not res:
        res = {
            "source": "Ficha Local",
            "headline": f"{album or title} — {artist}",
            "review": f"Reproducción en flujo PCM bit-perfect a través de CamillaDSP (64-bit float @ 96 kHz). Sin reseña editorial externa disponible para esta edición."
        }

    _REVIEW_CACHE[cache_key] = res
    return jsonify({"ok": True, **res})

@dsp_bp.route("/api/camilla/pipeline_inspector", methods=["GET"])
def api_camilla_pipeline_inspector():
    import yaml, glob
    c = None
    try:
        c = get_cdsp()
        cfg = c.config.active() or {}
        state = str(c.general.state())
        try: rate = c.rate.capture()
        except Exception: rate = cfg.get("devices", {}).get("samplerate", 96000)
        try:
            buf_lvl = c.status.buffer_level()
            rate_adj = round(float(c.status.rate_adjust()), 5)
            clipped = c.status.clipped_samples()
        except Exception:
            buf_lvl, rate_adj, clipped = 0, 1.0, 0
        c.disconnect()
    except Exception:
        yfiles = sorted(glob.glob("/home/diro/camilladsp/configs/*.yml"))
        cfg = yaml.safe_load(Path(yfiles[0]).read_text(encoding="utf-8")) if yfiles else {}
        state, rate, buf_lvl, rate_adj, clipped = "CONFIG_FILE", cfg.get("devices", {}).get("samplerate", 96000), 0, 1.0, 0

    devs = cfg.get("devices", {})
    cap, pb = devs.get("capture", {}), devs.get("playback", {})
    n_out, n_in = int(pb.get("channels", 6)), int(cap.get("channels", 2))
    filters, mixers, pipeline = cfg.get("filters", {}), cfg.get("mixers", {}), cfg.get("pipeline", [])

    channels_data = [{"ch": ch, "blocks": [{"kind": "input", "title": "INPUT", "lines": [f"Ch {ch % max(1, n_in)}", str(cap.get("device", "Loopback")), str(cap.get("format", "S32LE"))]}]} for ch in range(n_out)]

    for step in pipeline:
        stype = step.get("type", "")
        if stype == "Mixer":
            mname = step.get("name", "")
            mapping = mixers.get(mname, {}).get("mapping", [])
            for ch in range(n_out):
                m_entry = next((m for m in mapping if m.get("dest") == ch), None)
                srcs = [f"In:{s.get('channel')} ({s.get('gain', 0)}dB)" for s in m_entry.get("sources", [])] if m_entry else []
                channels_data[ch]["blocks"].append({"kind": "mixer", "title": "MIXER", "lines": [mname] + (srcs or [f"In {ch % max(1, n_in)} -> Out {ch}"])})
        elif stype == "Filter":
            for ch in step.get("channels", []):
                if ch >= n_out: continue
                for fname in step.get("names", []):
                    fdef = filters.get(fname, {})
                    ftype, p = fdef.get("type", "Filter"), fdef.get("parameters", {})
                    kind, lines = "filter", [ftype]
                    if ftype == "Conv":
                        kind, lines = "fir", ["FIR Conv", os.path.basename(str(p.get("filename", "")))]
                    elif ftype == "BiquadCombo":
                        kind, lines = "xover", [str(p.get("type", "Xover")), f"{p.get('freq', '')} Hz", f"Orden {p.get('order', '')}"]
                    elif ftype == "Biquad":
                        kind = "addin" if fname.startswith("fx_") else "filter"
                        lines = [str(p.get("type", "Biquad"))] + ([f"{p['freq']} Hz"] if "freq" in p else []) + ([f"{p['gain']} dB"] if "gain" in p else [])
                    elif ftype == "Delay":
                        kind, lines = "delay", [f"{p.get('delay', 0)} {p.get('unit', 'ms')}"]
                    elif ftype == "Gain":
                        kind, lines = "gain", [f"{p.get('gain', 0)} dB"]
                    channels_data[ch]["blocks"].append({"kind": kind, "title": fname, "lines": lines})

    for ch in range(n_out):
        channels_data[ch]["blocks"].append({"kind": "output", "title": "OUTPUT", "lines": [f"DAC Ch {ch+1}", str(pb.get("device", "DAC8x")), str(pb.get("format", "S32LE"))]})

    params = {
        "state": state, "samplerate": devs.get("samplerate", 96000), "capture_rate": rate,
        "chunksize": devs.get("chunksize", 1024), "queuelimit": devs.get("queuelimit", 4),
        "capture_dev": cap.get("device", ""), "capture_fmt": f"{cap.get('channels', 2)}ch / {cap.get('format', 'S32LE')}",
        "playback_dev": pb.get("device", ""), "playback_fmt": f"{pb.get('channels', 6)}ch / {pb.get('format', 'S32LE')}",
        "buffer_level": buf_lvl, "rate_adjust": rate_adj, "clipped_samples": clipped,
        "total_filters": len(filters), "yaml_text": yaml.safe_dump(cfg, sort_keys=False)
    }
    return jsonify({"ok": True, "channels": channels_data, "params": params})

CURATED_EQ_PROFILES = [
    {"id": "hd800s", "cat": "Auricular", "name": "Sennheiser HD 800 S (Harman AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 5.5, "q": 0.71},
        {"type": "Peaking", "freq": 215.0, "gain": -2.1, "q": 1.4},
        {"type": "Peaking", "freq": 1850.0, "gain": 2.4, "q": 1.6},
        {"type": "Peaking", "freq": 5450.0, "gain": -5.8, "q": 4.2},
        {"type": "Highshelf", "freq": 10000.0, "gain": -2.0, "q": 0.71}
    ]},
    {"id": "hd650", "cat": "Auricular", "name": "Sennheiser HD 650 / HD 6XX (Harman)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 5.8, "q": 0.71},
        {"type": "Peaking", "freq": 240.0, "gain": -1.8, "q": 1.2},
        {"type": "Peaking", "freq": 3400.0, "gain": 1.9, "q": 2.1},
        {"type": "Highshelf", "freq": 10000.0, "gain": 1.5, "q": 0.71}
    ]},
    {"id": "clear_mg", "cat": "Auricular", "name": "Focal Clear Mg (AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 95.0, "gain": 3.5, "q": 0.71},
        {"type": "Peaking", "freq": 1350.0, "gain": -2.6, "q": 2.3},
        {"type": "Peaking", "freq": 4100.0, "gain": 3.2, "q": 2.8},
        {"type": "Peaking", "freq": 6200.0, "gain": -3.4, "q": 4.5}
    ]},
    {"id": "arya", "cat": "Auricular", "name": "HiFiMAN Arya Stealth (AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 4.8, "q": 0.71},
        {"type": "Peaking", "freq": 1750.0, "gain": 3.1, "q": 1.9},
        {"type": "Peaking", "freq": 4300.0, "gain": -2.8, "q": 3.5},
        {"type": "Peaking", "freq": 8200.0, "gain": -3.5, "q": 4.8}
    ]},
    {"id": "lcdx", "cat": "Auricular", "name": "Audeze LCD-X 2021 (AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 4.5, "q": 0.71},
        {"type": "Peaking", "freq": 1650.0, "gain": 2.8, "q": 1.8},
        {"type": "Peaking", "freq": 3800.0, "gain": 4.6, "q": 2.1},
        {"type": "Peaking", "freq": 5800.0, "gain": -2.9, "q": 4.0}
    ]}
]

CURATED_EQ_PROFILES = [
    {"id": "hd800s", "cat": "Auricular", "name": "Sennheiser HD 800 S (Harman AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 5.5, "q": 0.71},
        {"type": "Peaking", "freq": 215.0, "gain": -2.1, "q": 1.4},
        {"type": "Peaking", "freq": 1850.0, "gain": 2.4, "q": 1.6},
        {"type": "Peaking", "freq": 5450.0, "gain": -5.8, "q": 4.2},
        {"type": "Highshelf", "freq": 10000.0, "gain": -2.0, "q": 0.71}
    ]},
    {"id": "hd650", "cat": "Auricular", "name": "Sennheiser HD 650 / HD 6XX (Harman)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 5.8, "q": 0.71},
        {"type": "Peaking", "freq": 240.0, "gain": -1.8, "q": 1.2},
        {"type": "Peaking", "freq": 3400.0, "gain": 1.9, "q": 2.1},
        {"type": "Highshelf", "freq": 10000.0, "gain": 1.5, "q": 0.71}
    ]},
    {"id": "clear_mg", "cat": "Auricular", "name": "Focal Clear Mg (AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 95.0, "gain": 3.5, "q": 0.71},
        {"type": "Peaking", "freq": 1350.0, "gain": -2.6, "q": 2.3},
        {"type": "Peaking", "freq": 4100.0, "gain": 3.2, "q": 2.8},
        {"type": "Peaking", "freq": 6200.0, "gain": -3.4, "q": 4.5}
    ]},
    {"id": "arya", "cat": "Auricular", "name": "HiFiMAN Arya Stealth (AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 4.8, "q": 0.71},
        {"type": "Peaking", "freq": 1750.0, "gain": 3.1, "q": 1.9},
        {"type": "Peaking", "freq": 4300.0, "gain": -2.8, "q": 3.5},
        {"type": "Peaking", "freq": 8200.0, "gain": -3.5, "q": 4.8}
    ]},
    {"id": "lcdx", "cat": "Auricular", "name": "Audeze LCD-X 2021 (AutoEq)", "bands": [
        {"type": "Lowshelf", "freq": 105.0, "gain": 4.5, "q": 0.71},
        {"type": "Peaking", "freq": 1650.0, "gain": 2.8, "q": 1.8},
        {"type": "Peaking", "freq": 3800.0, "gain": 4.6, "q": 2.1},
        {"type": "Peaking", "freq": 5800.0, "gain": -2.9, "q": 4.0}
    ]}
]


@dsp_bp.route("/api/peq/presets", methods=["GET"])
def api_peq_presets():
    q = (request.args.get("q") or "").lower().strip()
    all_profiles = CURATED_EQ_PROFILES + load_custom_peq_data()["profiles"]
    items = [p for p in all_profiles if not q or q in p["name"].lower() or q in p["cat"].lower()]
    return jsonify({"ok": True, "presets": items})

CURATED_EQ_PROFILES.extend([
    {"id": "ls50meta", "cat": "Altavoz", "name": "KEF LS50 Meta (Spinorama Anecoica)", "bands": [
        {"type": "Lowshelf", "freq": 85.0, "gain": 3.2, "q": 0.71},
        {"type": "Peaking", "freq": 780.0, "gain": -1.4, "q": 2.4},
        {"type": "Peaking", "freq": 2350.0, "gain": -1.8, "q": 2.8},
        {"type": "Highshelf", "freq": 9500.0, "gain": -1.2, "q": 0.8}
    ]},
    {"id": "genelec8030", "cat": "Altavoz", "name": "Genelec 8030C (Spinorama Estudio)", "bands": [
        {"type": "Peaking", "freq": 165.0, "gain": -1.5, "q": 2.2},
        {"type": "Peaking", "freq": 1150.0, "gain": -1.1, "q": 3.0},
        {"type": "Highshelf", "freq": 11000.0, "gain": -0.9, "q": 0.71}
    ]},
    {"id": "bw805d4", "cat": "Altavoz", "name": "B&W 805 D4 (Correccion Brillo Agudos)", "bands": [
        {"type": "Lowshelf", "freq": 90.0, "gain": 2.5, "q": 0.71},
        {"type": "Peaking", "freq": 2100.0, "gain": 1.6, "q": 2.1},
        {"type": "Highshelf", "freq": 7500.0, "gain": -3.2, "q": 0.75}
    ]},
    {"id": "kh120", "cat": "Altavoz", "name": "Neumann KH 120 II (Monitor Referencia)", "bands": [
        {"type": "Peaking", "freq": 140.0, "gain": -1.2, "q": 2.5},
        {"type": "Highshelf", "freq": 10000.0, "gain": -0.6, "q": 0.71}
    ]},
    {"id": "harman_target", "cat": "Curva Objetivo", "name": "Curva Objetivo Harman Sala (+4dB Bass)", "bands": [
        {"type": "Lowshelf", "freq": 110.0, "gain": 4.0, "q": 0.71},
        {"type": "Highshelf", "freq": 6000.0, "gain": -1.5, "q": 0.71}
    ]}
])


def load_custom_peq_data():
    import json
    p = Path("/home/diro/camilladsp/webapp/custom_peq_library.json")
    if p.exists():
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(d, dict):
                d.setdefault("profiles", [])
                d.setdefault("defaults", {})
                return d
        except Exception:
            pass
    return {"profiles": [], "defaults": {}}

def save_custom_peq_data(d):
    import json
    p = Path("/home/diro/camilladsp/webapp/custom_peq_library.json")
    p.write_text(json.dumps(d, indent=2, ensure_ascii=False), encoding="utf-8")

@dsp_bp.route("/api/peq/library", methods=["GET", "POST"])
def api_peq_library():
    import re, time
    d = load_custom_peq_data()
    if request.method == "GET":
        all_p = CURATED_EQ_PROFILES + d["profiles"]
        return jsonify({"ok": True, "profiles": all_p, "custom": d["profiles"], "defaults": d["defaults"]})

    body = request.get_json(silent=True) or {}
    action = body.get("action", "")

    if action == "save_profile":
        name = (body.get("name") or "").strip()
        cat = (body.get("cat") or "Mi Driver").strip()
        bands = body.get("bands", [])
        if not name or not bands:
            return jsonify({"ok": False, "error": "Nombre o bandas vacías"})
        pid = "usr_" + str(int(time.time()))
        d["profiles"].append({"id": pid, "cat": cat, "name": name, "bands": bands})
        save_custom_peq_data(d)
        return jsonify({"ok": True, "id": pid})

    if action == "import_rew":
        name = (body.get("name") or "").strip()
        raw = body.get("rew_text") or ""
        bands = []
        for line in raw.splitlines():
            m = re.search(r'Filter\s+\d+:\s*ON\s+(PK|LS|HS|LP|HP)\s+Fc\s+([\d.]+)\s*Hz\s+Gain\s+([-\d.]+)\s*dB\s+Q\s+([\d.]+)', line, re.I)
            if m:
                tmap = {"PK": "Peaking", "LS": "Lowshelf", "HS": "Highshelf", "LP": "Lowpass", "HP": "Highpass"}
                bands.append({"type": tmap.get(m.group(1).upper(), "Peaking"), "freq": float(m.group(2)), "gain": float(m.group(3)), "q": float(m.group(4))})
        if not name or not bands:
            return jsonify({"ok": False, "error": "No se detectaron filtros válidos de REW (Filter X: ON PK Fc ... Gain ... Q ...)"})
        pid = "rew_" + str(int(time.time()))
        d["profiles"].append({"id": pid, "cat": "REW Import", "name": name, "bands": bands})
        save_custom_peq_data(d)
        return jsonify({"ok": True, "count": len(bands)})

    if action == "delete_profile":
        pid = body.get("id", "")
        d["profiles"] = [x for x in d["profiles"] if x.get("id") != pid]
        save_custom_peq_data(d)
        return jsonify({"ok": True})

    if action == "save_defaults":
        d["defaults"] = body.get("defaults", {})
        save_custom_peq_data(d)
        return jsonify({"ok": True})

    return jsonify({"ok": False, "error": "Acción no válida"})


@dsp_bp.route("/api/mic/calibration", methods=["GET", "POST"])
def api_mic_calibration():
    cal_path = Path("/home/diro/camilladsp/webapp/umik_cal.txt")
    if request.method == "POST":
        body = request.get_json(silent=True) or {}
        if body.get("clear"):
            if cal_path.exists(): cal_path.unlink()
            return jsonify({"ok": True, "loaded": False, "points": 0, "preview": ""})
        raw = (body.get("cal_text") or "").strip()
        fname = (body.get("filename") or "umik_cal.txt").strip()
        pts = []
        for line in raw.splitlines():
            s = line.strip()
            if not s or s.startswith("*") or s.startswith("#") or s.startswith('"'):
                continue
            parts = s.replace(",", " ").replace(";", " ").split()
            if len(parts) >= 2:
                try:
                    f_hz = float(parts[0])
                    db_val = float(parts[1])
                    if 5.0 <= f_hz <= 48000.0:
                        pts.append((f_hz, db_val))
                except ValueError:
                    pass
        if len(pts) < 5:
            return jsonify({"ok": False, "error": "Archivo no válido: se necesitan pares Frecuencia(Hz) dB"})
        header = f"# UMIK Calibracion: {fname} ({len(pts)} puntos)\n"
        cal_path.write_text(header + raw + "\n", encoding="utf-8")
        return jsonify({"ok": True, "loaded": True, "filename": fname, "points": len(pts), "min_hz": pts[0][0], "max_hz": pts[-1][0]})

    if cal_path.exists():
        txt = cal_path.read_text(encoding="utf-8", errors="ignore")
        lines = [l for l in txt.splitlines() if l.strip() and not l.strip().startswith(("*", "#", '"'))]
        first_line = txt.splitlines()[0] if txt.splitlines() else ""
        fname = first_line.replace("# UMIK Calibracion:", "").split("(")[0].strip() or "umik_cal.txt"
        return jsonify({"ok": True, "loaded": True, "filename": fname, "points": len(lines)})
    return jsonify({"ok": True, "loaded": False, "filename": "", "points": 0})

_COVERS_CACHE = {}

@dsp_bp.route("/api/media/covers", methods=["GET"])
def api_media_covers():
    import urllib.request, urllib.parse, json
    artist = (request.args.get("artist") or "").strip()
    album = (request.args.get("album") or "").strip()
    if not artist and not album:
        return jsonify({"ok": False, "front": "", "back": "", "has_back": False})
    key = f"{artist.lower()}|{album.lower()}"
    if key in _COVERS_CACHE and _COVERS_CACHE[key].get("back"):
        return jsonify({"ok": True, **_COVERS_CACHE[key]})

    headers = {"User-Agent": "DSPMasterControl/1.0 (HiFi Audio Client)"}
    front_url, back_url, has_back = "", "", False
    clean_album = re.sub(r'\s*\(.*?remaster.*?\)|\s*\[.*?\]', '', album, flags=re.I).strip() or album

    try:
        q = urllib.parse.quote(f'releasegroup:"{clean_album}" AND artist:"{artist}"')
        rg_url = "https://musicbrainz." + "org/ws/2/release-group/?query=" + q + "&fmt=json&limit=3"
        req = urllib.request.Request(rg_url, headers=headers)
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            rg_data = json.loads(resp.read().decode("utf-8"))
        for rg in rg_data.get("release-groups", []):
            for rel in (rg.get("releases") or [])[:8]:
                mbid = rel.get("id")
                if not mbid: continue
                try:
                    req2 = urllib.request.Request("https://coverartarchive." + "org/release/" + mbid, headers=headers)
                    with urllib.request.urlopen(req2, timeout=3.0) as r2:
                        cdata = json.loads(r2.read().decode("utf-8"))
                    for im in cdata.get("images", []):
                        types = [t.lower() for t in (im.get("types") or [])]
                        img_u = im.get("thumbnails", {}).get("large") or im.get("image") or ""
                        if (im.get("front") or "front" in types) and not front_url:
                            front_url = img_u
                        if (im.get("back") or "back" in types) and not back_url:
                            back_url = img_u
                            has_back = True
                    if front_url and back_url: break
                except Exception:
                    continue
            if front_url and back_url: break
    except Exception:
        pass

    if not back_url and artist:
        try:
            dq = urllib.parse.quote(artist)
            req3 = urllib.request.Request("https://api." + "https://deezer.com" + dq + "&limit=1", headers=headers)
            with urllib.request.urlopen(req3, timeout=3.0) as r3:
                ddata = json.loads(r3.read().decode("utf-8"))
            hits = ddata.get("data", [])
            if hits:
                back_url = hits[0].get("picture_xl") or hits[0].get("picture_big") or ""
        except Exception:
            pass

    res = {"front": front_url, "back": back_url, "has_back": has_back}
    _COVERS_CACHE[key] = res
    return jsonify({"ok": True, **res})

@dsp_bp.route("/api/ui/speaker_images", methods=["GET", "POST"])
def api_ui_speaker_images():
    import base64, time
    img_dir = Path("/home/diro/camilladsp/webapp/static/img")
    img_dir.mkdir(parents=True, exist_ok=True)
    f_l, f_r = img_dir / "speaker_L.png", img_dir / "speaker_R.png"
    if request.method == "POST":
        body = request.get_json(silent=True) or {}
        target = f_r if body.get("side") == "R" else f_l
        b64 = body.get("data_url", "")
        if "," in b64: b64 = b64.split(",", 1)[1]
        if not b64: return jsonify({"ok": False, "error": "Imagen vacia"})
        target.write_bytes(base64.b64decode(b64))
    ul = f"/static/img/speaker_L.png?v={int(f_l.stat().st_mtime)}" if f_l.exists() else ""
    ur = f"/static/img/speaker_R.png?v={int(f_r.stat().st_mtime)}" if f_r.exists() else ""
    return jsonify({"ok": True, "left": ul, "right": ur})

@dsp_bp.route("/api/spatial3d", methods=("GET", "POST"))
def api_spatial3d():
    import base64
    from spatial3d_engine import SP_DIR, load_sp_state, save_sp_state, apply_sp_to_cfg
    st = load_sp_state()
    if request.method == "POST":
        body = request.get_json(silent=True) or {}
        if body.get("upload_wav"):
            slot = body.get("slot", "wav_ll")
            fname = Path(body.get("filename") or "imp.wav").name
            b64 = body.get("data_url", "")
            if "," in b64:
                b64 = b64.split(",", 1).pop()
            if not b64:
                return jsonify({"ok": False, "error": "Archivo vacio"})
            (SP_DIR / fname).write_bytes(base64.b64decode(b64))
            st[slot] = fname
            save_sp_state(st)
        else:
            for k in tuple(st.keys()):
                if k in body:
                    st[k] = body[k]
            save_sp_state(st)
        try:
            c = get_cdsp()
            try:
                cfg = c.config.active()
                apply_sp_to_cfg(cfg, st)
                c.config.set_active(cfg)
            finally:
                c.disconnect()
        except Exception as exc:
            return jsonify({"ok": False, "error": str(exc), "state": st})
    wavs = sorted(p.name for p in SP_DIR.glob("*.wav"))
    return jsonify({"ok": True, "state": st, "wavs": wavs})


_PIPE_UNDO_STACK = ()
_PIPE_UNDO_LIST = []

def push_pipe_undo(cfg_obj):
    import copy
    _PIPE_UNDO_LIST.append(copy.deepcopy(cfg_obj))
    while len(_PIPE_UNDO_LIST) > 10:
        _PIPE_UNDO_LIST.pop(0)

@dsp_bp.route("/api/pipeline/node", methods=("GET", "POST"))
def api_pipeline_node():
    c = get_cdsp()
    try:
        cfg = c.config.active()
        flts = cfg.setdefault("filters", {})
        mixs = cfg.setdefault("mixers", {})
        if request.method == "GET":
            name = (request.args.get("name") or "").strip()
            if name in flts:
                return jsonify({"ok": True, "kind": "filter", "name": name, "data": flts.get(name)})
            if name in mixs:
                return jsonify({"ok": True, "kind": "mixer", "name": name, "data": mixs.get(name)})
            low = name.lower()
            for mk in mixs:
                if mk.lower() in low or low in mk.lower() or "mixer" in low:
                    return jsonify({"ok": True, "kind": "mixer", "name": mk, "data": mixs.get(mk)})
            for fk in flts:
                if fk.lower() in low or low in fk.lower():
                    return jsonify({"ok": True, "kind": "filter", "name": fk, "data": flts.get(fk)})
            return jsonify({"ok": False, "error": "Nodo no encontrado"})
        body = request.get_json(silent=True) or {}
        name = (body.get("name") or "").strip()
        kind = body.get("kind", "")
        if kind == "filter" and name in flts:
            params = flts.get(name).setdefault("parameters", {})
            for k, v in (body.get("params") or {}).items():
                if k in params:
                    params[k] = v
        elif kind == "mixer" and name in mixs:
            for item in (body.get("sources") or ()):
                d_idx = int(item.get("dest", 0))
                s_idx = int(item.get("src", 0))
                for mp_row in mixs.get(name).get("mapping", ()):
                    if int(mp_row.get("dest", -1)) == d_idx:
                        srcs = mp_row.get("sources") or ()
                        if 0 <= s_idx < len(srcs):
                            src_obj = srcs.copy().pop(s_idx)
                            if "gain" in item:
                                src_obj["gain"] = float(item.get("gain"))
                            if "mute" in item:
                                src_obj["mute"] = bool(item.get("mute"))
                            if "inverted" in item:
                                src_obj["inverted"] = bool(item.get("inverted"))
        else:
            return jsonify({"ok": False, "error": "Nodo no editable"})
        if action == "stop" and "pipe" in _CHK_SAVED_PIPE:
            pipe[:] = _CHK_SAVED_PIPE.pop("pipe")
        prev_cfg = c.config.active()
        c.config.validate(cfg)
        push_pipe_undo(prev_cfg)
        c.config.set_active(cfg)
        return jsonify({"ok": True, "name": name, "undo_count": len(_PIPE_UNDO_LIST)})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)})
    finally:
        c.disconnect()

@dsp_bp.route("/api/pipeline/summary", methods=("GET",))
def api_pipeline_summary():
    from spatial3d_engine import load_sp_state
    c = get_cdsp()
    try:
        cfg = c.config.active()
        devs = cfg.get("devices") or {}
        cap = devs.get("capture") or {}
        pb = devs.get("playback") or {}
        sr = int(devs.get("samplerate") or 96000)
        cap_ch = int(cap.get("channels") or 2)
        pb_ch = int(pb.get("channels") or 6)
        vias = max(1, pb_ch // 2)
        cap_fmt = str(cap.get("format") or "S32LE")
        pb_fmt = str(pb.get("format") or "S32LE")
        pb_dev = str(pb.get("device") or "hw:Loopback,1,1")
        flts = cfg.get("filters") or {}
        mixs = cfg.get("mixers") or {}
        fir_names = [k for k, v in flts.items() if str((v or {}).get("type", "")) == "Conv"]
        vol = round(float(c.volume.main_volume()), 1)
        mute = bool(c.volume.main_mute())
        clipped = int(c.status.clipped_samples() or 0)
        sp = load_sp_state()
        return jsonify({
            "ok": True,
            "samplerate_khz": round(sr / 1000.0, 1),
            "cap_ch": cap_ch,
            "pb_ch": pb_ch,
            "vias": vias,
            "cap_fmt": cap_fmt,
            "pb_fmt": pb_fmt,
            "pb_dev": pb_dev,
            "filter_count": len(flts),
            "mixer_count": len(mixs),
            "fir_label": ", ".join(fir_names) if fir_names else "Bypass (Fase minima IIR)",
            "volume_db": vol,
            "mute": mute,
            "clipped": clipped,
            "spatial": sp,
            "filters_list": sorted(flts.keys())
        })
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)})
    finally:
        c.disconnect()

_CHK_SAVED_PIPE = {}


def _rebuild_default_pipe(cfg):
    flts = cfg.setdefault("filters", {})
    mixs = cfg.setdefault("mixers", {})
    pipe = cfg.setdefault("pipeline", [])
    pb_ch = int(((cfg.get("devices") or {}).get("playback") or {}).get("channels") or 6)
    pipe.clear()
    if pb_ch == 6 and "stereo_a_3vias" in mixs:
        pipe.append({"type": "Mixer", "name": "stereo_a_3vias"})
        ch_map = (
            (0, ("corte_graves_lp", "ajuste_grave_L")),
            (1, ("corte_graves_lp", "ajuste_grave_R")),
            (2, ("corte_medios_hp", "corte_medios_lp", "ajuste_medio_L")),
            (3, ("corte_medios_hp", "corte_medios_lp", "ajuste_medio_R")),
            (4, ("corte_agudos_hp", "ajuste_agudo_L", "ganancia_seguridad_agudos")),
            (5, ("corte_agudos_hp", "ajuste_agudo_R", "ganancia_seguridad_agudos")),
        )
        for ch_i, names in ch_map:
            valid = [n for n in names if n in flts]
            if valid:
                pipe.append({"type": "Filter", "channels": list((ch_i,)), "names": valid})
    else:
        rows = [{"dest": i, "sources": [{"channel": 0 if (i % 2 == 0) else 1, "gain": 0.0, "inverted": False}]} for i in range(pb_ch)]
        mixs["chk_restore_mix"] = {"channels": {"in": 2, "out": pb_ch}, "mapping": rows}
        pipe.append({"type": "Mixer", "name": "chk_restore_mix"})

@dsp_bp.route("/api/channel_check", methods=("POST",))
def api_channel_check():
    import copy, json as _j
    bkp = Path("/home/diro/camilladsp/webapp/chk_saved_pipe.json")
    body = request.get_json(silent=True) or {}
    action = str(body.get("action") or "stop")
    ch = int(body.get("ch") or 0)
    c = get_cdsp()
    try:
        cfg = c.config.active()
        flts = cfg.setdefault("filters", {})
        mixs = cfg.setdefault("mixers", {})
        pipe = cfg.setdefault("pipeline", [])
        is_chk = any(k.startswith("chk_") for k in mixs)
        if action == "start" and not is_chk and pipe:
            bkp.write_text(_j.dumps(copy.deepcopy(pipe)), encoding="utf-8")
        for k in tuple(flts.keys()):
            if k.startswith("chk_"):
                del flts[k]
        for k in tuple(mixs.keys()):
            if k.startswith("chk_"):
                del mixs[k]
        pb_ch = int(((cfg.get("devices") or {}).get("playback") or {}).get("channels") or 6)
        if action == "start":
            if ch < 0 or ch >= pb_ch:
                return jsonify({"ok": False, "error": "Canal fuera de rango activo (" + str(pb_ch) + " ch)"})
            src_ch = 0 if (ch % 2 == 0) else 1
            rows = []
            for dst in range(pb_ch):
                if dst == ch:
                    rows.append({"dest": dst, "sources": [{"channel": src_ch, "gain": -24.0, "inverted": False}]})
                else:
                    rows.append({"dest": dst, "sources": [{"channel": src_ch, "gain": -90.0, "mute": True, "inverted": False}]})
            mixs["chk_solo_mix"] = {"channels": {"in": 2, "out": pb_ch}, "mapping": rows}
            flts["chk_pink"] = {"type": "Biquad", "parameters": {"type": "Lowshelf", "freq": 500.0, "slope": 6.0, "gain": -9.0}}
            is_hi = (pb_ch == 4 and ch >= 2) or (pb_ch == 6 and ch >= 4) or (pb_ch >= 8 and ch >= 6)
            is_mid = (pb_ch == 6 and 2 <= ch < 4) or (pb_ch >= 8 and 2 <= ch < 6)
            if is_hi:
                flts["chk_band"] = {"type": "Biquad", "parameters": {"type": "Highpass", "freq": 2500.0, "q": 0.707}}
            elif is_mid:
                flts["chk_band"] = {"type": "Biquad", "parameters": {"type": "Highpass", "freq": 350.0, "q": 0.707}}
            else:
                flts["chk_band"] = {"type": "Biquad", "parameters": {"type": "Lowpass", "freq": 300.0, "q": 0.707}}
            pipe.clear()
            pipe.append({"type": "Mixer", "name": "chk_solo_mix"})
            pipe.append({"type": "Filter", "channels": list((ch,)), "names": ["chk_pink", "chk_band"]})
        else:
            restored = None
            if bkp.exists():
                try:
                    restored = _j.loads(bkp.read_text(encoding="utf-8"))
                    bkp.unlink(missing_ok=True)
                except Exception:
                    restored = None
            pipe.clear()
            if restored:
                pipe.extend(restored)
            elif pb_ch == 6 and "stereo_a_3vias" in mixs:
                pipe.append({"type": "Mixer", "name": "stereo_a_3vias"})
                for ch_i, names in (
                    (0, ("corte_graves_lp", "ajuste_grave_L")),
                    (1, ("corte_graves_lp", "ajuste_grave_R")),
                    (2, ("corte_medios_hp", "corte_medios_lp", "ajuste_medio_L")),
                    (3, ("corte_medios_hp", "corte_medios_lp", "ajuste_medio_R")),
                    (4, ("corte_agudos_hp", "ajuste_agudo_L", "ganancia_seguridad_agudos")),
                    (5, ("corte_agudos_hp", "ajuste_agudo_R", "ganancia_seguridad_agudos")),
                ):
                    valid = [n for n in names if n in flts]
                    if valid:
                        pipe.append({"type": "Filter", "channels": list((ch_i,)), "names": valid})
            else:
                rows = [{"dest": i, "sources": [{"channel": 0 if (i % 2 == 0) else 1, "gain": 0.0, "inverted": False}]} for i in range(pb_ch)]
                mixs["chk_restore_mix"] = {"channels": {"in": 2, "out": pb_ch}, "mapping": rows}
                pipe.append({"type": "Mixer", "name": "chk_restore_mix"})
        c.config.validate(cfg)
        c.config.set_active(cfg)
        return jsonify({"ok": True, "action": action, "ch": ch})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)})
    finally:
        c.disconnect()

@dsp_bp.route("/api/ab_compare", methods=("POST",))
def api_ab_compare():
    import copy
    body = request.get_json(silent=True) or {}
    action = str(body.get("action") or "toggle")
    c = get_cdsp()
    try:
        cur_cfg = c.config.active()
        cur_slot = _AB_SLOTS.get("active") or "A"
        if action == "store":
            target = "B" if str(body.get("slot") or "B").upper() == "B" else "A"
            _AB_SLOTS[target] = copy.deepcopy(cur_cfg)
            return jsonify({"ok": True, "active": cur_slot, "stored": target})
        _AB_SLOTS[cur_slot] = copy.deepcopy(cur_cfg)
        nxt = "B" if cur_slot == "A" else "A"
        if _AB_SLOTS.get(nxt) is None:
            _AB_SLOTS[nxt] = copy.deepcopy(cur_cfg)
        vol = float(c.volume.main_volume())
        nxt_cfg = copy.deepcopy(_AB_SLOTS.get(nxt))
        c.config.validate(nxt_cfg)
        c.config.set_active(nxt_cfg)
        c.volume.set_main_volume(vol)
        _AB_SLOTS["active"] = nxt
        return jsonify({"ok": True, "active": nxt, "vol_db": round(vol, 1)})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)})
    finally:
        c.disconnect()


@dsp_bp.route("/api/pipeline/undo", methods=("GET", "POST"))
def api_pipeline_undo():
    if request.method == "GET":
        return jsonify({"ok": True, "count": len(_PIPE_UNDO_LIST)})
    if not _PIPE_UNDO_LIST:
        return jsonify({"ok": False, "error": "No hay cambios previos en la pila", "count": 0})
    c = get_cdsp()
    try:
        prev_cfg = _PIPE_UNDO_LIST.pop()
        c.config.validate(prev_cfg)
        c.config.set_active(prev_cfg)
        return jsonify({"ok": True, "count": len(_PIPE_UNDO_LIST)})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc), "count": len(_PIPE_UNDO_LIST)})
    finally:
        c.disconnect()

@dsp_bp.route("/api/display/curves", methods=("GET",))
def api_display_curves():
    c = get_cdsp()
    try:
        cfg = c.config.active()
        flts = cfg.get("filters") or {}
        out = []
        for k, v in flts.items():
            p = (v or {}).get("parameters") or {}
            out.append({"name": k, "type": p.get("type", ""), "freq": p.get("freq"), "gain": p.get("gain"), "q": p.get("q"), "order": p.get("order"), "delay": p.get("delay")})
        return jsonify({"ok": True, "filters": out})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)})
    finally:
        c.disconnect()

@dsp_bp.route("/api/pipeline/save_yaml", methods=("POST",))
def api_pipeline_save_yaml():
    import yaml
    c = get_cdsp()
    try:
        cfg = c.config.active()
        c.config.validate(cfg)
        cfg_path = c.config.file_path()
        if not cfg_path:
            return jsonify({"ok": False, "error": "CamillaDSP no devolvio ruta YAML"})
        Path(cfg_path).write_text(yaml.safe_dump(cfg, sort_keys=False, allow_unicode=True), encoding="utf-8")
        return jsonify({"ok": True, "path": str(cfg_path)})
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)})
    finally:
        c.disconnect()
