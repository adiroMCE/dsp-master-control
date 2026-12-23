from pathlib import Path
import re
import threading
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

DRIVER_ROLE_TOKENS = {
    "sub": ("(sub)", "subgrave"),
    "low": ("(low)", "graves"),
    "mid": ("(mid)", "medios"),
    "high": ("(high)", "agudos"),
    "sup": ("(sup)", "super"),
}

def driver_limit_role(limit):
    if not isinstance(limit, dict):
        return None
    role = limit.get("role")
    if role in DRIVER_ROLE_TOKENS:
        return role
    name = str(limit.get("name", "")).casefold()
    return next(
        (
            role for role, tokens in DRIVER_ROLE_TOKENS.items()
            if any(token in name for token in tokens)
        ),
        None,
    )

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

def get_topology_layout(profile, sub_mode=None):
    layouts = {
        "2v": [
            {"role": "low", "channels": [0, 1]},
            {"role": "high", "channels": [2, 3]},
        ],
        "3v": [
            {"role": "low", "channels": [0, 1]},
            {"role": "mid", "channels": [2, 3]},
            {"role": "high", "channels": [4, 5]},
        ],
        "4v": [
            {"role": "low", "channels": [0, 1]},
            {"role": "mid", "channels": [2, 3]},
            {"role": "high", "channels": [4, 5]},
            {"role": "sup", "channels": [6, 7]},
        ],
    }
    if profile in layouts:
        return [dict(band, channels=band["channels"][:]) for band in layouts[profile]]
    if profile == "2v+sub":
        bands = [
            {"role": "low", "channels": [0, 1]},
            {"role": "high", "channels": [2, 3]},
        ]
        sub_channels = [4] if sub_mode == "mono" else [4, 5]
    elif profile == "3v+sub":
        bands = [
            {"role": "low", "channels": [0, 1]},
            {"role": "mid", "channels": [2, 3]},
            {"role": "high", "channels": [4, 5]},
        ]
        sub_channels = [6] if sub_mode == "mono" else [6, 7]
    else:
        raise ValueError(f"Topología no válida: {profile}")
    bands.append({"role": "sub", "channels": sub_channels})
    return bands

def topology_xover_names(role):
    prefix = {
        "low": "corte_graves",
        "mid": "corte_medios",
        "high": "corte_agudos",
        "sub": "corte_sub",
        "sup": "corte_sup",
    }[role]
    return {"highpass": prefix + "_hp", "lowpass": prefix + "_lp"}

def default_topology_xover(profile, role, kind):
    freq = {
        ("2v", "low", "lowpass"): 2000,
        ("2v", "high", "highpass"): 2000,
        ("2v+sub", "low", "lowpass"): 2000,
        ("2v+sub", "high", "highpass"): 2000,
        ("3v", "low", "lowpass"): 300,
        ("3v", "mid", "highpass"): 300,
        ("3v", "mid", "lowpass"): 3000,
        ("3v", "high", "highpass"): 3000,
        ("3v+sub", "low", "lowpass"): 300,
        ("3v+sub", "mid", "highpass"): 300,
        ("3v+sub", "mid", "lowpass"): 3000,
        ("3v+sub", "high", "highpass"): 3000,
        ("4v", "low", "lowpass"): 350,
        ("4v", "mid", "highpass"): 350,
        ("4v", "mid", "lowpass"): 3200,
        ("4v", "high", "highpass"): 3200,
        ("4v", "sup", "highpass"): 12000,
        ("2v+sub", "sub", "lowpass"): 100,
        ("3v+sub", "sub", "lowpass"): 100,
    }.get((profile, role, kind), 20 if kind == "highpass" else 20000)
    suffix = "Highpass" if kind == "highpass" else "Lowpass"
    return {"type": "LinkwitzRiley" + suffix, "freq": freq, "order": 4}

def topology_xover_value(cfg, profile, role, kind):
    filter_name = topology_xover_names(role)[kind]
    filter_cfg = (cfg.get("filters") or {}).get(filter_name) or {}
    parameters = filter_cfg.get("parameters") or {}
    suffix = "Highpass" if kind == "highpass" else "Lowpass"
    filter_type = parameters.get("type")
    freq = parameters.get("freq")
    order = parameters.get("order")
    if (
        filter_cfg.get("type") != "BiquadCombo"
        or filter_type not in (f"LinkwitzRiley{suffix}", f"Butterworth{suffix}")
        or not isinstance(freq, (int, float))
        or not math.isfinite(freq)
        or not 20 <= freq <= 20000
        or order not in XOVER_ORDERS
    ):
        parameters = default_topology_xover(profile, role, kind)
        filter_type = parameters["type"]
        freq = parameters["freq"]
        order = parameters["order"]
    return {
        "type": filter_type[:-len(suffix)],
        "freq": float(freq),
        "order": int(order),
        "on": float(freq) > 20 if kind == "highpass" else float(freq) < 20000,
    }

def get_cdsp():
    c = CamillaClient("127.0.0.1", 1234)
    c.connect()
    return c

def get_signal_rms(c):
    levels = c.levels
    get_levels = getattr(levels, "levels", None)
    if callable(get_levels):
        signal_levels = get_levels()
        if isinstance(signal_levels, dict):
            capture = signal_levels.get("capture_rms")
            playback = signal_levels.get("playback_rms")
            if isinstance(capture, (list, tuple)) and isinstance(playback, (list, tuple)):
                return capture, playback
    return levels.capture_rms(), levels.playback_rms()

def get_strip_delay_name(cfg, ch):
    filters = cfg.get("filters") or {}
    for step in cfg.get("pipeline") or []:
        channels = step.get("channels") if isinstance(step, dict) else None
        if (
            not isinstance(step, dict)
            or step.get("type") != "Filter"
            or not isinstance(channels, (list, tuple))
            or ch not in channels
        ):
            continue
        names = step.get("names")
        if not isinstance(names, (list, tuple)):
            continue
        for name in names:
            filter_cfg = filters.get(name) or {}
            if filter_cfg.get("type") == "Delay":
                return name
    return None

UI_STATE_PATH = Path("/home/diro/camilladsp/ui_state.json")
ACTIVE_CONFIG_PATH = Path("/home/diro/camilladsp/active_config.yml")
PEQ_BACKUP_PATH = Path("/home/diro/camilladsp/peq_backup.json")
_THROTTLED_CACHE = {"checked_at": 0.0, "active": None, "value": None, "error": None}
_THROTTLED_CACHE_LOCK = threading.Lock()

def write_validated_config_temp(cfg):
    import subprocess
    import tempfile
    import yaml

    temp_fd, temp_path = tempfile.mkstemp(
        prefix=".active_config_",
        suffix=".yml",
        dir=ACTIVE_CONFIG_PATH.parent,
    )
    try:
        with os.fdopen(temp_fd, "w", encoding="utf-8") as temp_file:
            yaml.safe_dump(cfg, temp_file, sort_keys=False, allow_unicode=True)
        if ACTIVE_CONFIG_PATH.exists():
            os.chmod(temp_path, ACTIVE_CONFIG_PATH.stat().st_mode & 0o777)
        validation = subprocess.run(
            ["camilladsp", "-c", temp_path],
            cwd=ACTIVE_CONFIG_PATH.parent,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if validation.returncode != 0:
            error = validation.stderr.strip() or validation.stdout.strip()
            raise ValueError(error or "CamillaDSP rechazó la configuración activa")
        return Path(temp_path)
    except Exception:
        if os.path.exists(temp_path):
            os.unlink(temp_path)
        raise

def activate_and_persist_config(c, cfg):
    temp_path = write_validated_config_temp(cfg)
    try:
        c.config.set_active(cfg)
        os.replace(temp_path, ACTIVE_CONFIG_PATH)
        temp_path = None
    finally:
        if temp_path is not None and temp_path.exists():
            temp_path.unlink()

def peq_filter_names(cfg, ch):
    prefix = f"peq_ch{ch}_"
    return {
        name
        for step in cfg.get("pipeline", [])
        if isinstance(step, dict)
        and step.get("type") == "Filter"
        and ch in (step.get("channels") or [])
        for name in (step.get("names") or [])
        if isinstance(name, str) and name.startswith(prefix)
    }

def set_peq_pipeline_names(cfg, ch, active_names):
    new_pipeline = []
    insert_at = 0
    for step in cfg.setdefault("pipeline", []):
        if not isinstance(step, dict) or step.get("type") != "Filter":
            if isinstance(step, dict) and step.get("type") == "Mixer":
                insert_at = len(new_pipeline) + 1
            new_pipeline.append(step)
            continue

        channels = step.get("channels") or []
        names = step.get("names") or []
        if ch not in channels or not isinstance(names, (list, tuple)):
            new_pipeline.append(step)
            continue

        shared_names = [
            name for name in names
            if not isinstance(name, str) or not re.match(r"^peq_ch\d+_", name)
        ]
        for channel in channels:
            channel_names = list(shared_names)
            if channel != ch:
                channel_names.extend(
                    name for name in names
                    if isinstance(name, str) and name.startswith(f"peq_ch{channel}_")
                )
            if channel_names:
                channel_step = dict(step)
                channel_step["channels"] = [channel]
                channel_step["names"] = channel_names
                new_pipeline.append(channel_step)
            if channel == ch:
                insert_at = len(new_pipeline)

    if active_names:
        new_pipeline.insert(
            min(insert_at, len(new_pipeline)),
            {"type": "Filter", "channels": [ch], "names": list(active_names)},
        )
    cfg["pipeline"] = new_pipeline

def channel_peq_bands(cfg, ch):
    prefix = f"peq_ch{ch}_"
    active_names = peq_filter_names(cfg, ch)
    bands = []
    for name, filter_config in sorted((cfg.get("filters") or {}).items()):
        if not name.startswith(prefix) or not isinstance(filter_config, dict):
            continue
        parameters = filter_config.get("parameters") or {}
        bands.append({
            "id": name,
            "type": parameters.get("type", "Peaking"),
            "freq": parameters.get("freq", 1000),
            "gain": parameters.get("gain", 0.0),
            "q": parameters.get("q", 1.41),
            "enabled": name in active_names,
        })
    return bands

def get_topology_info(cfg):
    mixers = cfg.get("mixers") or {}
    mixer = mixers.get("stereo_a_3vias") or {}
    mapping = mixer.get("mapping") or []
    rows_by_dest = {
        row.get("dest"): row
        for row in mapping
        if isinstance(row, dict) and isinstance(row.get("dest"), int)
    }
    pipeline = cfg.get("pipeline") or []
    mixer_index = next(
        (
            index for index, step in enumerate(pipeline)
            if isinstance(step, dict)
            and step.get("type") == "Mixer"
            and step.get("name") == "stereo_a_3vias"
        ),
        -1,
    )
    channel_filter_names = {}
    for index, step in enumerate(pipeline):
        if (
            index <= mixer_index
            or not isinstance(step, dict)
            or step.get("type") != "Filter"
            or step.get("bypassed") is True
        ):
            continue
        channels = step.get("channels")
        names = step.get("names")
        if not isinstance(channels, (list, tuple)) or not isinstance(names, (list, tuple)):
            continue
        for ch in channels:
            if ch in rows_by_dest:
                channel_filter_names.setdefault(ch, []).extend(
                    name for name in names if isinstance(name, str)
                )

    active_channels = sorted(channel_filter_names)
    if not active_channels:
        playback = (cfg.get("devices") or {}).get("playback") or {}
        channel_count = playback.get("channels")
        if not isinstance(channel_count, int) or channel_count <= 0:
            channel_count = len(rows_by_dest)
        active_channels = [
            ch for ch in sorted(rows_by_dest)
            if 0 <= ch < channel_count
        ]

    roles = {}
    for ch in active_channels:
        filter_names = channel_filter_names.get(ch, [])
        crossover_names = [name for name in filter_names if name.casefold().startswith("corte_")]
        names = " ".join(crossover_names or filter_names).casefold()
        if "subgrave" in names or "subwoofer" in names or re.search(r"(?:^|[_\W])sub(?:$|[_\W])", names):
            roles[ch] = "sub"
        elif any(token in names for token in ("super", "sup_")):
            roles[ch] = "sup"
        elif any(token in names for token in ("medio", "mid")):
            roles[ch] = "mid"
        elif any(token in names for token in ("agudo", "tweeter", "high")):
            roles[ch] = "high"
        elif any(token in names for token in ("grave", "woofer", "bass", "low")):
            roles[ch] = "low"

    sub_channels = [ch for ch in active_channels if roles.get(ch) == "sub"]
    main_roles = {roles[ch] for ch in active_channels if ch in roles and roles[ch] != "sub"}
    channel_2_3_are_agudos = all(
        any(
            name.casefold().startswith("corte_agudos_")
            for name in channel_filter_names.get(ch, [])
        )
        for ch in (2, 3)
    )
    active_medios_crossover = any(
        name.casefold().startswith("corte_medios_")
        for names in channel_filter_names.values()
        for name in names
    )
    two_way_plus_sub = (
        len(active_channels) in (5, 6)
        and channel_2_3_are_agudos
        and not active_medios_crossover
    )
    if two_way_plus_sub:
        profile, ways = "2v+sub", 2
    elif sub_channels and {"low", "mid", "high"}.issubset(main_roles):
        profile, ways = "3v+sub", 3
    elif sub_channels and {"low", "high"}.issubset(main_roles):
        profile, ways = "2v+sub", 2
    elif {"low", "mid", "high", "sup"}.issubset(main_roles):
        profile, ways = "4v", 4
    elif {"low", "mid", "high"}.issubset(main_roles):
        profile, ways = "3v", 3
    elif {"low", "high"}.issubset(main_roles):
        profile, ways = "2v", 2
    elif sub_channels and len(active_channels) <= 6:
        profile, ways = "2v+sub", 2
    elif sub_channels:
        profile, ways = "3v+sub", 3
    else:
        ways = max(2, min(4, (len(active_channels) + 1) // 2))
        profile = f"{ways}v"

    sub_mode = None
    if profile.endswith("+sub"):
        if profile == "2v+sub" and len(active_channels) in (5, 6):
            sub_mode = "mono" if len(active_channels) == 5 else "stereo"
        elif profile == "3v+sub" and len(active_channels) in (7, 8):
            sub_mode = "mono" if len(active_channels) == 7 else "stereo"
        else:
            sub_mode = (
                "mono"
                if len(sub_channels) == 1
                or any(len((rows_by_dest.get(ch) or {}).get("sources") or []) > 1 for ch in sub_channels)
                else "stereo"
            )

    role_labels = {"low": "GR", "mid": "MD", "high": "AG", "sub": "SUB", "sup": "SUP"}
    output_names = []
    for ch in active_channels:
        role = roles.get(ch)
        if role is None:
            break
        label = role_labels[role]
        sources = (rows_by_dest.get(ch) or {}).get("sources") or []
        source_channels = {
            source.get("channel")
            for source in sources
            if isinstance(source, dict) and source.get("channel") in (0, 1)
        }
        if role == "sub" and sub_mode == "mono":
            side = ""
        elif len(source_channels) == 1:
            side = " L" if next(iter(source_channels)) == 0 else " R"
        else:
            side = " L" if ch % 2 == 0 else " R"
        output_names.append(f"OUT {ch + 1} ({label}{side})")
    if len(output_names) != len(active_channels):
        labels = {
            "2v": ["GR L", "GR R", "AG L", "AG R"],
            "2v+sub": ["GR L", "GR R", "AG L", "AG R"]
                + (["SUB"] if sub_mode == "mono" else ["SUB L", "SUB R"]),
            "3v": ["GR L", "GR R", "MD L", "MD R", "AG L", "AG R"],
            "3v+sub": ["GR L", "GR R", "MD L", "MD R", "AG L", "AG R"]
                + (["SUB"] if sub_mode == "mono" else ["SUB L", "SUB R"]),
            "4v": ["GR L", "GR R", "MD L", "MD R", "AG L", "AG R", "SUP L", "SUP R"],
        }[profile]
        output_names = [
            f"OUT {ch + 1} ({labels[index] if index < len(labels) else f'CH {ch + 1}'})"
            for index, ch in enumerate(active_channels)
        ]

    role_labels_long = {
        "low": "GRAVES (LOW)",
        "mid": "MEDIOS (MID)",
        "high": "AGUDOS (HIGH)",
        "sub": "SUBGRAVE (SUB)",
        "sup": "SUP",
    }
    grouped_roles = {}
    for ch in active_channels:
        role = roles.get(ch)
        if role:
            grouped_roles.setdefault(role, []).append(ch)
    bands = []
    role_order = {"sub": 0, "low": 1, "mid": 2, "high": 3, "sup": 4}
    for role, channels in sorted(
        grouped_roles.items(),
        key=lambda item: (role_order[item[0]], item[1][0]),
    ):
        names = topology_xover_names(role)
        bands.append({
            "role": role,
            "name": role_labels_long[role] + (
                " (MONO)" if role == "sub" and sub_mode == "mono"
                else " L/R" if role == "sub"
                else ""
            ),
            "channels": channels,
            "highpass_filter": names["highpass"],
            "lowpass_filter": names["lowpass"],
            "highpass": topology_xover_value(cfg, profile, role, "highpass"),
            "lowpass": topology_xover_value(cfg, profile, role, "lowpass"),
        })
    sub_band = next((band for band in bands if band["role"] == "sub"), None)
    sub_sources = [
        source
        for ch in (sub_band["channels"] if sub_band else [])
        for source in (rows_by_dest.get(ch) or {}).get("sources", [])
        if isinstance(source, dict)
    ]
    sub_filter = (cfg.get("filters") or {}).get("corte_sub_lp") or {}
    sub_parameters = sub_filter.get("parameters") or {}
    sub_freq = (
        float(sub_parameters.get("freq", 100.0))
        if sub_band
        else 100.0
    )
    way_freqs = {
        band["role"]: {
            kind: band[kind]["freq"]
            for kind in ("highpass", "lowpass")
        }
        for band in bands
    }
    way_types = {
        band["role"]: {
            kind: {
                "type": band[kind]["type"],
                "order": band[kind]["order"],
                "on": band[kind]["on"],
            }
            for kind in ("highpass", "lowpass")
        }
        for band in bands
    }

    import json
    saved_limits = []
    if UI_STATE_PATH.exists():
        with UI_STATE_PATH.open(encoding="utf-8") as state_file:
            saved_state = json.load(state_file)
        if not isinstance(saved_state, dict):
            raise ValueError("ui_state.json debe contener un objeto JSON")
        saved_limits = saved_state.get(
            "driver_limits",
            saved_state.get("driverLimits", []),
        )
    driver_limits = []
    for index, band in enumerate(bands):
        role = band["role"]
        saved = None
        if isinstance(saved_limits, dict):
            saved = saved_limits.get(role)
        elif isinstance(saved_limits, list):
            saved = next(
                (
                    limit for limit in saved_limits
                    if isinstance(limit, dict)
                    and driver_limit_role(limit) == role
                ),
                None,
            )
        saved = saved if isinstance(saved, dict) else {}
        min_hz = saved.get("minHz", saved.get("min_hz", band["highpass"]["freq"]))
        max_hz = saved.get("maxHz", saved.get("max_hz", band["lowpass"]["freq"]))
        try:
            min_hz = float(min_hz)
            max_hz = float(max_hz)
        except (TypeError, ValueError):
            min_hz = band["highpass"]["freq"]
            max_hz = band["lowpass"]["freq"]
        if not math.isfinite(min_hz) or not 20 <= min_hz <= 20000:
            min_hz = band["highpass"]["freq"]
        if not math.isfinite(max_hz) or not 20 <= max_hz <= 20000:
            max_hz = band["lowpass"]["freq"]
        if min_hz >= max_hz:
            min_hz = band["highpass"]["freq"]
            max_hz = band["lowpass"]["freq"]
        if min_hz >= max_hz:
            min_hz, max_hz = 20.0, 20000.0
        driver_limits.append({
            "role": role,
            "name": f"{index + 1}. {band['name']}",
            "minHz": min_hz,
            "maxHz": max_hz,
        })

    return {
        "profile": profile,
        "sub_mode": sub_mode,
        "sub_inverted": any(bool(source.get("inverted")) for source in sub_sources),
        "sub_freq": sub_freq,
        "sub_cutoff_hz": sub_freq,
        "ways": ways,
        "channels": len(active_channels),
        "active_channels": active_channels,
        "outputs": output_names,
        "bands": bands,
        "way_freqs": way_freqs,
        "way_types": way_types,
        "driver_limits": driver_limits,
    }

def validate_driver_limits(raw_limits, bands):
    if not isinstance(raw_limits, list):
        raise ValueError("'driver_limits' debe ser una lista")

    expected_roles = {band["role"] for band in bands}
    validated = {}
    for item in raw_limits:
        if not isinstance(item, dict):
            raise ValueError("Cada límite de driver debe ser un objeto")
        role = item.get("role")
        if role not in expected_roles or role in validated:
            raise ValueError(f"Vía no válida o repetida en driver_limits: {role}")
        try:
            min_hz = float(item.get("minHz", item.get("min_hz")))
            max_hz = float(item.get("maxHz", item.get("max_hz")))
        except (TypeError, ValueError):
            raise ValueError(f"Límites de frecuencia no válidos para {role}") from None
        if (
            not math.isfinite(min_hz)
            or not math.isfinite(max_hz)
            or not 20 <= min_hz < max_hz <= 20000
        ):
            raise ValueError(
                f"El rango de {role} debe cumplir 20 <= mínimo < máximo <= 20000 Hz"
            )
        validated[role] = {"minHz": min_hz, "maxHz": max_hz}

    if set(validated) != expected_roles:
        missing = ", ".join(sorted(expected_roles - set(validated)))
        raise ValueError(f"Faltan límites para las vías activas: {missing}")
    return validated

def clamp_config_to_driver_limits(cfg, bands, limits_by_role):
    filters = cfg.get("filters") or {}
    for band in bands:
        limits = limits_by_role.get(band["role"])
        if not limits:
            continue
        for kind in ("highpass", "lowpass"):
            filter_config = filters.get(topology_xover_names(band["role"])[kind]) or {}
            parameters = filter_config.get("parameters") or {}
            try:
                freq = float(parameters.get("freq"))
            except (TypeError, ValueError):
                continue
            bypass = (kind == "highpass" and freq == 20) or (
                kind == "lowpass" and freq == 20000
            )
            if not bypass:
                parameters["freq"] = round(
                    max(limits["minHz"], min(limits["maxHz"], freq)),
                    2,
                )

def sync_topology_ui_state(topology, driver_limits=None):
    import json
    import tempfile

    state = {}
    if UI_STATE_PATH.exists():
        with UI_STATE_PATH.open(encoding="utf-8") as state_file:
            state = json.load(state_file)
        if not isinstance(state, dict):
            raise ValueError("ui_state.json debe contener un objeto JSON")
    state["profile"] = topology["profile"]
    state["sub_inverted"] = topology["sub_inverted"]
    state["sub_freq"] = topology["sub_freq"]
    state["sub_cutoff_hz"] = topology["sub_cutoff_hz"]
    if topology["sub_mode"]:
        state["sub_mode"] = topology["sub_mode"]
    else:
        state.pop("sub_mode", None)
    if driver_limits is not None:
        previous_limits = state.get(
            "driver_limits",
            state.get("driverLimits", []),
        )
        limits_by_role = {}
        if isinstance(previous_limits, dict):
            limits_by_role.update(previous_limits)
        elif isinstance(previous_limits, list):
            for item in previous_limits:
                role = driver_limit_role(item)
                if role and isinstance(item, dict):
                    limits_by_role[role] = {
                        "minHz": item.get("minHz", item.get("min_hz")),
                        "maxHz": item.get("maxHz", item.get("max_hz")),
                    }
        for limit in topology.get("driver_limits", []):
            role = limit.get("role")
            if role and role not in limits_by_role:
                limits_by_role[role] = {
                    "minHz": limit["minHz"],
                    "maxHz": limit["maxHz"],
                }
        limits_by_role.update(driver_limits)
        state["driver_limits"] = limits_by_role
        state.pop("driverLimits", None)

    temp_fd, temp_path = tempfile.mkstemp(
        prefix=".ui_state_",
        suffix=".json",
        dir=UI_STATE_PATH.parent,
    )
    try:
        with os.fdopen(temp_fd, "w", encoding="utf-8") as temp_file:
            json.dump(state, temp_file, indent=2, ensure_ascii=False)
            temp_file.write("\n")
        if UI_STATE_PATH.exists():
            os.chmod(temp_path, UI_STATE_PATH.stat().st_mode)
        os.replace(temp_path, UI_STATE_PATH)
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)

def build_topology_config(cfg, profile, sub_mode, sub_inverted, sub_cutoff_hz):
    import copy

    cfg = copy.deepcopy(cfg)
    layout = get_topology_layout(profile, sub_mode)
    channels = [ch for band in layout for ch in band["channels"]]
    old_mapping = (
        cfg.get("mixers", {}).get("stereo_a_3vias", {}).get("mapping", [])
    )
    old_active_channels = set(get_topology_info(cfg)["active_channels"])
    old_rows = {
        row.get("dest"): row
        for row in old_mapping
        if isinstance(row, dict) and isinstance(row.get("dest"), int)
    }
    old_delay_names = {}
    for ch in range(8):
        delay_name = get_strip_delay_name(cfg, ch)
        if delay_name:
            old_delay_names[ch] = delay_name
    filters = cfg.setdefault("filters", {})
    if not isinstance(filters, dict):
        raise ValueError("La configuración de filtros no es válida")

    mixer = cfg.setdefault("mixers", {}).setdefault("stereo_a_3vias", {})
    mixer.setdefault("description", None)
    mixer["channels"] = {"in": 2, "out": 8}
    new_mapping = []
    for band in layout:
        role = band["role"]
        for index, ch in enumerate(band["channels"]):
            old_row = old_rows.get(ch, {})
            old_sources = old_row.get("sources")
            old_sources = old_sources if isinstance(old_sources, list) else []
            if role == "sub" and sub_mode == "mono":
                source_template = next(
                    (source for source in old_sources if isinstance(source, dict)),
                    {},
                )
                source_gain = source_template.get("gain", 0.0)
                try:
                    source_gain = float(source_gain)
                except (TypeError, ValueError):
                    source_gain = 0.0
                if len(old_sources) < 2:
                    source_gain -= 6.02
                sources = []
                for input_ch in (0, 1):
                    source = copy.deepcopy(source_template)
                    source.update({
                        "channel": input_ch,
                        "gain": source_gain,
                        "inverted": sub_inverted,
                    })
                    source.setdefault("mute", None)
                    source.setdefault("scale", None)
                    sources.append(source)
            else:
                source = next(
                    (
                        copy.deepcopy(item)
                        for item in old_sources
                        if isinstance(item, dict)
                    ),
                    {
                        "channel": ch % 2,
                        "gain": 0.0,
                        "inverted": False,
                        "mute": None,
                        "scale": None,
                    },
                )
                if role == "sub":
                    source["inverted"] = sub_inverted
                sources = [source]
            row = copy.deepcopy(old_row)
            row.update({
                "dest": ch,
                "sources": sources,
                "mute": old_row.get("mute") if ch in old_active_channels else None,
            })
            new_mapping.append(row)
    active_destinations = set(channels)
    for ch in range(8):
        if ch in active_destinations:
            continue
        row = copy.deepcopy(old_rows.get(ch, {}))
        sources = row.get("sources")
        if not isinstance(sources, list) or not sources:
            sources = [{
                "channel": ch % 2,
                "gain": 0.0,
                "inverted": False,
                "mute": None,
                "scale": None,
            }]
        row.update({"dest": ch, "sources": sources, "mute": True})
        new_mapping.append(row)
    new_mapping.sort(key=lambda row: row["dest"])
    mixer["mapping"] = new_mapping

    for band in layout:
        for kind in ("highpass", "lowpass"):
            name = topology_xover_names(band["role"])[kind]
            value = topology_xover_value(cfg, profile, band["role"], kind)
            suffix = "Highpass" if kind == "highpass" else "Lowpass"
            if band["role"] == "sub" and kind == "lowpass":
                value["freq"] = sub_cutoff_hz
            old_filter = filters.get(name)
            filters[name] = {
                "type": "BiquadCombo",
                "description": old_filter.get("description") if isinstance(old_filter, dict) else None,
                "parameters": {
                    "type": value["type"] + suffix,
                    "freq": value["freq"],
                    "order": value["order"],
                },
            }

    delay_names = {}
    for band in layout:
        role = band["role"]
        for index, ch in enumerate(band["channels"]):
            delay_name = old_delay_names.get(ch)
            if not delay_name:
                if role == "sub" and sub_mode == "mono":
                    delay_name = "ajuste_sub"
                else:
                    side = "L" if index % 2 == 0 else "R"
                    delay_name = {
                        "low": f"ajuste_grave_{side}",
                        "mid": f"ajuste_medio_{side}",
                        "high": f"ajuste_agudo_{side}",
                        "sub": f"ajuste_sub_{side}",
                        "sup": f"ajuste_sup_{side}",
                    }[role]
            filter_cfg = filters.get(delay_name)
            if not isinstance(filter_cfg, dict) or filter_cfg.get("type") != "Delay":
                delay_name = f"{delay_name}_ch{ch}"
                filter_cfg = filters.get(delay_name)
            if not isinstance(filter_cfg, dict):
                filters[delay_name] = {
                    "type": "Delay",
                    "description": None,
                    "parameters": {"delay": 0.0, "unit": "ms", "subsample": False},
                }
            delay_names[ch] = delay_name

    cfg.setdefault("devices", {}).setdefault("playback", {})["channels"] = 8
    pipeline = cfg.get("pipeline")
    if not isinstance(pipeline, list):
        raise ValueError("La configuración del pipeline no es válida")
    mixer_index = next(
        (
            index for index, step in enumerate(pipeline)
            if isinstance(step, dict)
            and step.get("type") == "Mixer"
            and step.get("name") == "stereo_a_3vias"
        ),
        None,
    )
    old_xover_names = {
        name
        for role in ("low", "mid", "high", "sub", "sup")
        for name in topology_xover_names(role).values()
    }
    old_delay_set = set(old_delay_names.values())
    generated_steps = [
        {"type": "Mixer", "name": "stereo_a_3vias", "description": None, "bypassed": None}
    ]
    for band in layout:
        names = topology_xover_names(band["role"])
        for ch in band["channels"]:
            generated_steps.append({
                "type": "Filter",
                "channels": [ch],
                "names": [
                    names["highpass"],
                    names["lowpass"],
                    delay_names[ch],
                ],
            })

    new_pipeline = []
    if mixer_index is None:
        new_pipeline.extend(generated_steps)
        new_pipeline.extend(copy.deepcopy(pipeline))
        cfg["pipeline"] = new_pipeline
        return cfg

    mixer_inserted = False
    for index, step in enumerate(pipeline):
        if (
            isinstance(step, dict)
            and step.get("type") == "Mixer"
            and step.get("name") == "stereo_a_3vias"
        ):
            if not mixer_inserted:
                new_pipeline.extend(generated_steps)
                mixer_inserted = True
            continue
        if (
            mixer_inserted
            and isinstance(step, dict)
            and step.get("type") == "Filter"
            and isinstance(step.get("channels"), list)
            and isinstance(step.get("names"), list)
        ):
            remaining_names = [
                name for name in step["names"]
                if name not in old_xover_names and name not in old_delay_set
            ]
            remaining_channels = [
                ch for ch in step["channels"] if ch in channels
            ]
            if remaining_names and remaining_channels:
                retained_step = copy.deepcopy(step)
                retained_step["channels"] = remaining_channels
                retained_step["names"] = remaining_names
                new_pipeline.append(retained_step)
            continue
        new_pipeline.append(copy.deepcopy(step))
    if not mixer_inserted:
        new_pipeline.extend(generated_steps)
    cfg["pipeline"] = new_pipeline
    return cfg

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
    c = None
    try:
        c = get_cdsp()
        cfg = c.config.active()
        cap, pb = get_signal_rms(c)
        mapping = (cfg.get("mixers") or {}).get("stereo_a_3vias", {}).get("mapping") or []
        flt = cfg.get("filters") or {}
        topology = get_topology_info(cfg)
        rows_by_dest = {
            row.get("dest"): row
            for row in mapping
            if isinstance(row, dict) and row.get("dest") in topology["active_channels"]
        }
        outs = []
        for ch in topology["active_channels"]:
            row = rows_by_dest.get(ch)
            if row is None:
                continue
            sources = row.get("sources") or []
            if not sources:
                continue
            source = sources[0]
            delay_name = get_strip_delay_name(cfg, ch)
            delay_params = ((flt.get(delay_name) or {}).get("parameters") or {})
            outs.append({
                "ch": ch,
                "in_ch": source.get("channel", 0),
                "in_chs": [
                    item.get("channel")
                    for item in sources
                    if isinstance(item, dict) and item.get("channel") in (0, 1)
                ],
                "gain": source.get("gain", 0.0),
                "inverted": source.get("inverted", False),
                "mute": bool(row.get("mute", False)) or any(
                    bool(item.get("mute", False)) for item in sources if isinstance(item, dict)
                ),
                "delay": delay_params.get("delay", 0.0),
                "rms": round(pb[ch], 1) if len(pb) > ch else -60.0,
                "fir_active": fir_channel_active(cfg, ch),
            })
        return jsonify({
            "ok": True,
            "inputs": (round(cap[0], 1), round(cap[1], 1)),
            "outputs": outs,
            "topology": topology,
        })
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)})
    finally:
        if c is not None:
            c.disconnect()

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
            delay_name = get_strip_delay_name(cfg, ch)
            if delay_name is None:
                raise ValueError(f"El canal {ch} no tiene un filtro de retardo activo")
            cfg.get("filters").get(delay_name).get("parameters")["delay"] = max(0.0, round(float(val), 3))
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
            error = validation.stdout.strip() or validation.stderr.strip()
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
        c = get_cdsp()
        try:
            cfg = c.config.active()
            topology = get_topology_info(cfg)
            band = next(
                (item for item in topology["bands"] if ch in item["channels"]),
                None,
            )
            if band is None:
                return jsonify({"ok": False, "error": "Canal de salida no válido"}), 404

            result = {
                "highpass": band["highpass"],
                "lowpass": band["lowpass"],
            }
            if request.method == "POST":
                data = request.get_json(silent=True)
                if not isinstance(data, dict) or not isinstance(data.get("filters"), dict):
                    return jsonify({"ok": False, "error": "Se requiere un objeto 'filters'"}), 400
                filters = cfg.setdefault("filters", {})
                for kind in ("highpass", "lowpass"):
                    values = data["filters"].get(kind)
                    if not isinstance(values, dict):
                        return jsonify({"ok": False, "error": f"Falta la configuración de {kind}"}), 400
                    suffix = "Highpass" if kind == "highpass" else "Lowpass"
                    filter_type = values.get("type")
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
                    limit = next(
                        (
                            item for item in topology["driver_limits"]
                            if item["role"] == band["role"]
                        ),
                        None,
                    )
                    bypass = (kind == "highpass" and freq == 20) or (
                        kind == "lowpass" and freq == 20000
                    )
                    if (
                        limit
                        and not bypass
                        and not limit["minHz"] <= freq <= limit["maxHz"]
                    ):
                        return jsonify({
                            "ok": False,
                            "error": (
                                f"{kind} para {band['name']} debe estar entre "
                                f"{limit['minHz']:g} y {limit['maxHz']:g} Hz"
                            ),
                        }), 400
                    if order not in XOVER_ORDERS or str(values.get("order")) not in ("2", "4", "6", "8"):
                        return jsonify({"ok": False, "error": "El orden debe ser 2, 4, 6 u 8"}), 400
                    filter_name = band[f"{kind}_filter"]
                    filter_config = filters.setdefault(
                        filter_name,
                        {"type": "BiquadCombo", "description": None, "parameters": {}},
                    )
                    filter_config["type"] = "BiquadCombo"
                    parameters = filter_config.setdefault("parameters", {})
                    parameters.update({
                        "type": filter_type + suffix,
                        "freq": freq,
                        "order": order,
                    })
                    result[kind] = {
                        "type": filter_type,
                        "freq": freq,
                        "order": order,
                        "on": freq > 20 if kind == "highpass" else freq < 20000,
                    }
                c.config.set_active(cfg)
            return jsonify({"ok": True, "ch": ch, "filters": result, "band": band["role"]})
        finally:
            c.disconnect()
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)}), 200

@dsp_bp.route("/api/peq/<int:ch>", methods=("GET", "POST"))
def channel_peq(ch):
    c = None
    try:
        c = get_cdsp()
        cfg = c.config.active()
        active_channels = get_topology_info(cfg)["active_channels"]
        if ch not in active_channels:
            return jsonify({"ok": False, "error": f"Canal de salida no activo: {ch}"}), 404

        if request.method == "GET":
            return jsonify({"ok": True, "ch": ch, "bands": channel_peq_bands(cfg, ch)})

        data = request.get_json(silent=True)
        if not isinstance(data, dict) or not isinstance(data.get("bands"), list):
            return jsonify({"ok": False, "error": "Se requiere una lista 'bands'"}), 400

        filters = cfg.setdefault("filters", {})
        if not isinstance(filters, dict):
            raise ValueError("La configuración de filtros no es válida")
        prefix = f"peq_ch{ch}_"
        normalized_bands = []
        valid_types = {"Peaking", "Lowshelf", "Highshelf", "Lowpass", "Highpass"}
        for index, band in enumerate(data["bands"]):
            if not isinstance(band, dict):
                raise ValueError(f"La banda {index + 1} debe ser un objeto")
            filter_type = band.get("type", "Peaking")
            if filter_type not in valid_types:
                raise ValueError(f"Tipo de PEQ no válido en la banda {index + 1}")
            try:
                freq = float(band.get("freq", 1000))
                q = float(band.get("q", 1.41))
                gain = float(band.get("gain", 0.0))
            except (TypeError, ValueError):
                raise ValueError(f"Parámetros PEQ no válidos en la banda {index + 1}") from None
            if not math.isfinite(freq) or not 20 <= freq <= 20000:
                raise ValueError(f"La frecuencia de la banda {index + 1} debe estar entre 20 y 20000 Hz")
            if not math.isfinite(q) or not 0.2 <= q <= 18:
                raise ValueError(f"El Q de la banda {index + 1} debe estar entre 0.2 y 18")
            if not math.isfinite(gain) or not -24 <= gain <= 12:
                raise ValueError(f"La ganancia de la banda {index + 1} debe estar entre -24 y 12 dB")
            enabled = band.get("enabled", True)
            if not isinstance(enabled, bool):
                raise ValueError(f"El estado de la banda {index + 1} debe ser booleano")
            normalized_bands.append((filter_type, freq, q, gain, enabled))

        for name in tuple(filters):
            if name.startswith(prefix):
                del filters[name]

        active_names = []
        for index, (filter_type, freq, q, gain, enabled) in enumerate(normalized_bands):
            name = f"{prefix}{index}"
            parameters = {"type": filter_type, "freq": freq, "q": q}
            if filter_type in ("Peaking", "Highshelf", "Lowshelf"):
                parameters["gain"] = gain
            filters[name] = {"type": "Biquad", "parameters": parameters}
            if enabled:
                active_names.append(name)

        set_peq_pipeline_names(cfg, ch, active_names)
        activate_and_persist_config(c, cfg)
        return jsonify({"ok": True, "ch": ch, "bands": channel_peq_bands(cfg, ch)}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500
    finally:
        if c is not None:
            c.disconnect()

@dsp_bp.route("/api/peq/backup", methods=("POST",))
def channel_peq_backup():
    import copy
    import json
    import tempfile

    c = None
    try:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            raise ValueError("Se requiere un objeto JSON")
        action = data.get("action")
        if action not in ("flat_channel", "flat_all", "restore"):
            raise ValueError("Acción PEQ no válida")

        c = get_cdsp()
        cfg = c.config.active()
        active_channels = get_topology_info(cfg)["active_channels"]
        filters = cfg.setdefault("filters", {})
        if not isinstance(filters, dict):
            raise ValueError("La configuración de filtros no es válida")

        if PEQ_BACKUP_PATH.exists():
            backup = json.loads(PEQ_BACKUP_PATH.read_text(encoding="utf-8"))
            if not isinstance(backup, dict) or not isinstance(backup.get("channels"), dict):
                raise ValueError("El formato de peq_backup.json no es válido")
        else:
            backup = {"channels": {}}

        if action == "restore":
            if not backup["channels"]:
                raise ValueError("No hay respaldo PEQ para restaurar")
            changed_channels = []
            for channel_key, saved in backup["channels"].items():
                try:
                    channel = int(channel_key)
                except (TypeError, ValueError):
                    raise ValueError("El respaldo contiene un canal PEQ no válido") from None
                if (
                    channel not in range(8)
                    or not isinstance(saved, dict)
                    or not isinstance(saved.get("filters"), dict)
                    or not isinstance(saved.get("active"), list)
                    or any(
                        not isinstance(name, str) or not name.startswith(f"peq_ch{channel}_")
                        for name in saved["filters"]
                    )
                    or any(
                        not isinstance(name, str) or not name.startswith(f"peq_ch{channel}_")
                        for name in saved["active"]
                    )
                ):
                    raise ValueError("El respaldo PEQ contiene datos no válidos")

                prefix = f"peq_ch{channel}_"
                for name in tuple(filters):
                    if name.startswith(prefix):
                        del filters[name]
                filters.update(copy.deepcopy(saved["filters"]))
                set_peq_pipeline_names(
                    cfg,
                    channel,
                    saved["active"] if channel in active_channels else [],
                )
                changed_channels.append(channel)
        else:
            if action == "flat_channel":
                try:
                    channel = int(data.get("ch"))
                except (TypeError, ValueError):
                    raise ValueError("Selecciona un canal de salida válido") from None
                if channel not in active_channels:
                    raise ValueError(f"Canal de salida no activo: {channel}")
                channels_to_flat = [channel]
            else:
                channels_to_flat = list(active_channels)

            if not channels_to_flat:
                raise ValueError("La topología actual no tiene salidas activas")

            changed_backup = False
            for channel in channels_to_flat:
                key = str(channel)
                if key not in backup["channels"]:
                    prefix = f"peq_ch{channel}_"
                    backup["channels"][key] = {
                        "filters": {
                            name: copy.deepcopy(filter_config)
                            for name, filter_config in filters.items()
                            if name.startswith(prefix)
                        },
                        "active": sorted(peq_filter_names(cfg, channel)),
                    }
                    changed_backup = True
            if changed_backup:
                PEQ_BACKUP_PATH.parent.mkdir(parents=True, exist_ok=True)
                temp_fd, temp_name = tempfile.mkstemp(
                    prefix=".peq_backup_",
                    suffix=".json",
                    dir=PEQ_BACKUP_PATH.parent,
                )
                try:
                    with os.fdopen(temp_fd, "w", encoding="utf-8") as backup_file:
                        json.dump(backup, backup_file, indent=2, ensure_ascii=False)
                        backup_file.write("\n")
                    os.replace(temp_name, PEQ_BACKUP_PATH)
                finally:
                    if os.path.exists(temp_name):
                        os.unlink(temp_name)

            for channel in channels_to_flat:
                prefix = f"peq_ch{channel}_"
                for name, filter_config in filters.items():
                    if not name.startswith(prefix) or not isinstance(filter_config, dict):
                        continue
                    parameters = filter_config.get("parameters")
                    if (
                        isinstance(parameters, dict)
                        and parameters.get("type") in ("Peaking", "Lowshelf", "Highshelf")
                    ):
                        parameters["gain"] = 0.0
                set_peq_pipeline_names(cfg, channel, [])
            changed_channels = channels_to_flat

        activate_and_persist_config(c, cfg)
        return jsonify({
            "ok": True,
            "action": action,
            "channels": {
                str(channel): channel_peq_bands(cfg, channel)
                for channel in changed_channels
            },
        }), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500
    finally:
        if c is not None:
            c.disconnect()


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


import json, yaml

PRESETS_JSON_PATH = "/home/diro/camilladsp/configs/presets.json"

@dsp_bp.route("/api/save_yaml", methods=("POST",))
def save_yaml():
    import subprocess

    c = None
    temp_path = ACTIVE_CONFIG_PATH.with_name(ACTIVE_CONFIG_PATH.name + ".tmp")
    try:
        c = get_cdsp()
        cfg = c.config.active()
        c.disconnect()
        c = None

        with temp_path.open("w", encoding="utf-8") as temp_file:
            yaml.safe_dump(cfg, temp_file, sort_keys=False, allow_unicode=True)

        validation = subprocess.run(
            ["camilladsp", "-c", str(temp_path)],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if validation.returncode != 0:
            error = validation.stdout.strip() or validation.stderr.strip()
            raise ValueError(error or "CamillaDSP rechazó la configuración activa")

        os.replace(temp_path, ACTIVE_CONFIG_PATH)
        return jsonify({"ok": True, "path": str(ACTIVE_CONFIG_PATH)}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200
    finally:
        if temp_path.exists():
            temp_path.unlink()
        if c is not None:
            c.disconnect()

@dsp_bp.route("/api/save_active_yaml", methods=("POST",))
def save_active_yaml():
    import subprocess
    import tempfile

    c = None
    temp_path = None
    try:
        c = get_cdsp()
        cfg = c.config.active()
        c.disconnect()
        c = None

        temp_fd, temp_path = tempfile.mkstemp(
            prefix=".active_config_",
            suffix=".yml",
            dir=ACTIVE_CONFIG_PATH.parent,
        )
        with os.fdopen(temp_fd, "w", encoding="utf-8") as temp_file:
            yaml.safe_dump(cfg, temp_file, sort_keys=False, allow_unicode=True)
        if ACTIVE_CONFIG_PATH.exists():
            os.chmod(temp_path, ACTIVE_CONFIG_PATH.stat().st_mode & 0o777)

        validation = subprocess.run(
            ["camilladsp", "-c", temp_path],
            cwd=ACTIVE_CONFIG_PATH.parent,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if validation.returncode != 0:
            error = validation.stderr.strip() or validation.stdout.strip()
            raise ValueError(error or "CamillaDSP rechazó la configuración activa")

        os.replace(temp_path, ACTIVE_CONFIG_PATH)
        temp_path = None
        return jsonify({"ok": True, "path": str(ACTIVE_CONFIG_PATH)}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500
    finally:
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)
        if c is not None:
            c.disconnect()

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
    import subprocess
    import tempfile
    import yaml

    c = None
    temp_path = None
    try:
        c = get_cdsp()
        current_cfg = c.config.active()
        if ACTIVE_CONFIG_PATH.exists():
            with ACTIVE_CONFIG_PATH.open(encoding="utf-8") as config_file:
                persisted_cfg = yaml.safe_load(config_file) or {}
            if not isinstance(persisted_cfg, dict):
                raise ValueError("active_config.yml debe contener un objeto YAML")
            current_cfg = persisted_cfg
        current_topology = get_topology_info(current_cfg)
        if request.method == "GET":
            sync_topology_ui_state(current_topology)
            return jsonify({"ok": True, **current_topology}), 200

        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"ok": False, "error": "Se requiere un objeto JSON"}), 400

        profile = data.get("profile")
        if profile is None and data.get("ways") is not None:
            try:
                profile = {2: "2v", 3: "3v", 4: "4v"}.get(int(data["ways"]))
            except (TypeError, ValueError):
                profile = None
        if profile not in ("2v", "2v+sub", "3v", "3v+sub", "4v"):
            return jsonify({"ok": False, "error": "Perfil de topología no válido"}), 400
        has_sub = profile in ("2v+sub", "3v+sub")
        sub_mode = data.get("sub_mode", current_topology["sub_mode"] or "mono")
        if has_sub and sub_mode not in ("mono", "stereo"):
            return jsonify({"ok": False, "error": "El modo del sub debe ser mono o stereo"}), 400
        if not has_sub:
            sub_mode = None
        sub_inverted = data.get("sub_inverted", current_topology["sub_inverted"])
        if not isinstance(sub_inverted, bool):
            return jsonify({"ok": False, "error": "La fase del sub debe ser booleana"}), 400
        try:
            sub_cutoff_hz = float(
                data.get(
                    "sub_freq",
                    data.get("sub_cutoff_hz", current_topology["sub_freq"]),
                )
            )
        except (TypeError, ValueError):
            return jsonify({"ok": False, "error": "Frecuencia de corte del sub no válida"}), 400
        if not math.isfinite(sub_cutoff_hz) or not 20 <= sub_cutoff_hz <= 20000:
            return jsonify({"ok": False, "error": "El corte del sub debe estar entre 20 y 20000 Hz"}), 400

        layout = get_topology_layout(profile, sub_mode)
        driver_limits = None
        if "driver_limits" in data:
            try:
                driver_limits = validate_driver_limits(data["driver_limits"], layout)
            except ValueError as exc:
                return jsonify({"ok": False, "error": str(exc)}), 400

        cfg = build_topology_config(
            current_cfg,
            profile,
            sub_mode,
            sub_inverted,
            sub_cutoff_hz,
        )
        if driver_limits is not None:
            clamp_config_to_driver_limits(cfg, layout, driver_limits)
        temp_fd, temp_path = tempfile.mkstemp(
            prefix=".active_config_",
            suffix=".yml",
            dir=ACTIVE_CONFIG_PATH.parent,
        )
        with os.fdopen(temp_fd, "w", encoding="utf-8") as temp_file:
            yaml.safe_dump(cfg, temp_file, sort_keys=False, allow_unicode=True)
        if ACTIVE_CONFIG_PATH.exists():
            os.chmod(temp_path, ACTIVE_CONFIG_PATH.stat().st_mode & 0o777)

        validation = subprocess.run(
            ["camilladsp", "-c", temp_path],
            cwd=ACTIVE_CONFIG_PATH.parent,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if validation.returncode != 0:
            error = validation.stderr.strip() or validation.stdout.strip()
            raise ValueError(error or "CamillaDSP rechazó la nueva topología")

        c.config.set_active(cfg)
        os.replace(temp_path, ACTIVE_CONFIG_PATH)
        temp_path = None
        topology = get_topology_info(cfg)
        sync_topology_ui_state(topology, driver_limits)
        topology = get_topology_info(cfg)
        return jsonify({"ok": True, **topology}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500
    finally:
        if temp_path and os.path.exists(temp_path):
            os.unlink(temp_path)
        if c is not None:
            c.disconnect()

def get_throttled_status():
    import subprocess
    import time

    with _THROTTLED_CACHE_LOCK:
        now = time.monotonic()
        if now - _THROTTLED_CACHE["checked_at"] < 4:
            return {key: value for key, value in _THROTTLED_CACHE.items() if key != "checked_at"}

        try:
            result = subprocess.run(
                ["vcgencmd", "get_throttled"],
                capture_output=True,
                text=True,
                timeout=2,
                check=False,
            )
            if result.returncode != 0:
                raise RuntimeError(result.stderr.strip() or "vcgencmd get_throttled falló")
            match = re.search(r"throttled=0x([0-9a-fA-F]+)", result.stdout)
            if not match:
                raise ValueError("Respuesta no válida de vcgencmd get_throttled")
            flags = int(match.group(1), 16)
            result_data = {
                "active": bool(flags & 0xF),
                "value": f"0x{flags:x}",
                "error": None,
            }
        except (OSError, subprocess.SubprocessError, RuntimeError, ValueError) as exc:
            result_data = {"active": None, "value": None, "error": str(exc)}

        _THROTTLED_CACHE.update(checked_at=now, **result_data)
        return result_data

@dsp_bp.route("/api/sys_health", methods=("GET",))
def api_sys_health():
    try:
        temperature_c = int(
            Path("/sys/class/thermal/thermal_zone0/temp").read_text(encoding="utf-8").strip()
        ) / 1000.0

        meminfo = {}
        for line in Path("/proc/meminfo").read_text(encoding="utf-8").splitlines():
            key, _, value = line.partition(":")
            fields = value.split()
            if fields:
                meminfo[key] = int(fields[0])
        ram_total = meminfo["MemTotal"]
        if ram_total <= 0:
            raise ValueError("MemTotal no es válido en /proc/meminfo")
        ram_available = meminfo.get("MemAvailable", meminfo.get("MemFree", 0))
        swap_total = meminfo.get("SwapTotal", 0)
        swap_free = meminfo.get("SwapFree", 0)
        ram_used = max(0, ram_total - ram_available)
        swap_used = max(0, swap_total - swap_free)
        load1 = float(Path("/proc/loadavg").read_text(encoding="utf-8").split()[0])
        throttled = get_throttled_status()

        return jsonify({
            "ok": True,
            "temperature_c": round(temperature_c, 1),
            "ram_percent": round(ram_used / ram_total * 100, 1),
            "ram_used_mb": round(ram_used / 1024, 1),
            "ram_total_mb": round(ram_total / 1024, 1),
            "swap_percent": round(swap_used / swap_total * 100, 1) if swap_total else 0.0,
            "swap_used_mb": round(swap_used / 1024, 1),
            "swap_total_mb": round(swap_total / 1024, 1),
            "load1": round(load1, 2),
            "throttled": throttled["active"],
            "throttled_value": throttled["value"],
            "throttled_error": throttled["error"],
        }), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500

def get_kiosk_service_state():
    import subprocess

    result = subprocess.run(
        ["systemctl", "is-active", "hdmi-kiosk.service"],
        capture_output=True,
        text=True,
        timeout=5,
        check=False,
    )
    state = result.stdout.strip()
    if result.returncode not in (0, 3) or state not in (
        "active", "inactive", "failed", "activating", "deactivating", "reloading"
    ):
        raise RuntimeError(result.stderr.strip() or state or "No se pudo consultar hdmi-kiosk.service")
    return state

@dsp_bp.route("/api/kiosk", methods=("GET", "POST"))
def api_kiosk():
    import subprocess

    if request.method == "GET":
        try:
            state = get_kiosk_service_state()
            return jsonify({"ok": True, "state": state, "active": state == "active"}), 200
        except Exception as exc:
            return jsonify({"ok": False, "error": str(exc)}), 500

    data = request.get_json(silent=True)
    action = data.get("action") if isinstance(data, dict) else None
    if action not in ("start", "stop"):
        return jsonify({"ok": False, "error": "La acción debe ser start o stop"}), 400
    try:
        result = subprocess.run(
            ["sudo", "-n", "systemctl", action, "hdmi-kiosk.service"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if result.returncode != 0:
            error = result.stderr.strip() or result.stdout.strip()
            raise RuntimeError(error or f"systemctl {action} falló")
        state = get_kiosk_service_state()
        return jsonify({"ok": True, "state": state, "active": state == "active"}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 500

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
