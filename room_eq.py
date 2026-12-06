import os, re, wave, struct
import numpy as np
from scipy.signal import hilbert
from flask import Blueprint, jsonify, request

room_bp = Blueprint("room_bp", __name__)
COEFFS_DIR = "/home/diro/camilladsp/coeffs"
os.makedirs(COEFFS_DIR, exist_ok=True)

def parse_rew_measurement(raw_text, filename=""):
    freqs, mags, phases = [], [], []
    for line in raw_text.splitlines():
        line = line.strip()
        if not line or line.startswith(("*", "#", ";", "/")):
            continue
        parts = re.split(r"[\s,;]+", line)
        if len(parts) >= 2:
            try:
                f = float(parts[0])
                db = float(parts[1])
                ph = float(parts[2]) if len(parts) >= 3 else 0.0
                if 10.0 <= f <= 48000.0 and -120.0 <= db <= 160.0:
                    freqs.append(f)
                    mags.append(db)
                    phases.append(ph)
            except ValueError:
                continue
    if len(freqs) < 10:
        raise ValueError("No se encontraron suficientes puntos (Freq SPL) en el archivo REW.")
    arr_f = np.array(freqs, dtype=np.float64)
    arr_m = np.array(mags, dtype=np.float64)
    arr_p = np.array(phases, dtype=np.float64)
    order = np.argsort(arr_f)
    arr_f, arr_m, arr_p = arr_f[order], arr_m[order], arr_p[order]
    uniq_f, idx = np.unique(arr_f, return_index=True)
    return uniq_f, arr_m[idx], arr_p[idx]

def psychoacoustic_smooth(freqs, db_vals):
    # Suavizado variable: 1/12 octava bajo 300 Hz, transicion suave a 1/3 octava arriba
    log_f = np.log2(freqs)
    smoothed = np.zeros_like(db_vals)
    for i, lf in enumerate(log_f):
        f = freqs[i]
        bw = (1.0 / 12.0) if f < 250.0 else ((1.0 / 3.0) if f > 800.0 else (1.0 / 12.0) + ((f - 250.0) / 550.0) * (1.0 / 4.0))
        half_bw = bw * 0.5
        mask = np.abs(log_f - lf) <= half_bw
        if np.any(mask):
            w = np.cos(((log_f[mask] - lf) / max(half_bw, 1e-6)) * (np.pi * 0.5)) ** 2
            smoothed[i] = np.sum(db_vals[mask] * w) / np.sum(w)
        else:
            smoothed[i] = db_vals[i]
    return smoothed

def build_target_curve(freqs, target_type, ref_db):
    t = np.full_like(freqs, ref_db)
    if target_type == "harman":
        # +3.5 dB bajo 70 Hz, plano 150-1000 Hz, -1.8 dB hacia 16 kHz
        for i, f in enumerate(freqs):
            if f < 150.0:
                t[i] += 3.5 * np.clip((np.log10(150.0) - np.log10(max(f, 25.0))) / (np.log10(150.0) - np.log10(30.0)), 0.0, 1.0)
            elif f > 1000.0:
                t[i] -= 1.8 * np.clip((np.log10(min(f, 20000.0)) - np.log10(1000.0)) / (np.log10(20000.0) - np.log10(1000.0)), 0.0, 1.0)
    elif target_type == "bk":
        # Curva Bruel & Kjaer (-0.8 dB/oct desde 200 Hz)
        for i, f in enumerate(freqs):
            if f > 200.0:
                t[i] -= 0.75 * np.log2(min(f, 20000.0) / 200.0)
    return t

def synthesize_fir_wav(filepath, grid_f, corr_db, sample_rate=96000, num_taps=8192, phase_mode="linear", meas_phase_deg=None):
    half = num_taps // 2
    fft_freqs = np.linspace(0.0, sample_rate / 2.0, half + 1)
    interp_db = np.interp(fft_freqs, grid_f, corr_db, left=0.0, right=0.0)
    mag = 10.0 ** (interp_db / 20.0)
    full_mag = np.concatenate([mag, mag[-2:0:-1]])

    if phase_mode == "min":
        log_mag = np.log(np.maximum(full_mag, 1e-6))
        phase = -np.imag(hilbert(log_mag))
        spec = full_mag * np.exp(1j * phase)
        ir = np.real(np.fft.ifft(spec))[:num_taps]
        win = np.ones(num_taps)
        fade = num_taps // 4
        win[-fade:] = 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fade)))
        ir = ir * win
    elif phase_mode == "excess" and meas_phase_deg is not None:
        # Linealizacion de fase en exceso + amplitud (invierte desfases de filtros/sala)
        unwrapped_rad = np.unwrap(np.deg2rad(meas_phase_deg))
        interp_ph = np.interp(fft_freqs, grid_f, unwrapped_rad, left=0.0, right=0.0)
        # Suavizado ligero de fase inversa limitado a banda media-alta (>80 Hz) para evitar pre-ringing en subgrave
        weight = np.clip((fft_freqs - 80.0) / 180.0, 0.0, 1.0) * np.clip((16000.0 - fft_freqs) / 4000.0, 0.0, 1.0)
        inv_ph = -interp_ph * weight
        half_spec = mag * np.exp(1j * inv_ph)
        full_spec = np.concatenate([half_spec, np.conj(half_spec[-2:0:-1])])
        ir = np.fft.fftshift(np.real(np.fft.ifft(full_spec))) * np.blackman(num_taps)
    else:
        # Ecualizacion de Fase Lineal pura (sin retrasos temporales ni rotacion de fase)
        ir = np.fft.fftshift(np.real(np.fft.ifft(full_mag))) * np.blackman(num_taps)

    peak = float(np.max(np.abs(ir)))
    if peak > 0.92:
        ir = ir * (0.92 / peak)

    data_bytes = struct.pack(f"<{num_taps}f", *ir.astype(np.float32).tolist())
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF", 36 + len(data_bytes), b"WAVE",
        b"fmt ", 16, 3, 1, sample_rate, sample_rate * 4, 4, 32,
        b"data", len(data_bytes)
    )
    with open(filepath, "wb") as f:
        f.write(header + data_bytes)

from camilladsp import CamillaClient

def _cdsp():
    c = CamillaClient("127.0.0.1", 1234)
    c.connect()
    return c

@room_bp.route("/api/room_eq/compute", methods=("POST",))
def compute_room_eq():
    try:
        data = request.get_json(silent=True) or {}
        text_l = str(data.get("text_l", "")).strip()
        text_r = str(data.get("text_r", "")).strip()
        if not text_l and not text_r:
            return jsonify({"ok": False, "error": "Sube al menos la medicion REW del Canal L o R"}), 200
        if not text_l:
            text_l = text_r
        if not text_r:
            text_r = text_l

        target_type = str(data.get("target", "harman")).lower()
        max_boost = max(0.0, min(12.0, float(data.get("max_boost", 5.0))))
        max_cut = max(3.0, min(24.0, float(data.get("max_cut", 14.0))))
        f_min = max(20.0, min(500.0, float(data.get("f_min", 25.0))))
        f_max = max(200.0, min(20000.0, float(data.get("f_max", 500.0))))
        phase_mode = str(data.get("phase", "linear")).lower()
        taps = int(data.get("taps", 8192))
        if taps not in (4096, 8192, 16384):
            taps = 8192

        grid_f = np.geomspace(20.0, 20000.0, 240)
        results = {}

        for ch_key, raw_txt in (("L", text_l), ("R", text_r)):
            f_raw, m_raw, p_raw = parse_rew_measurement(raw_txt)
            p_interp = np.interp(grid_f, f_raw, np.unwrap(np.deg2rad(p_raw)))
            m_interp = np.interp(grid_f, f_raw, m_raw)
            m_smooth = psychoacoustic_smooth(grid_f, m_interp)

            # Nivel medio de referencia en zona 200-1000 Hz
            ref_mask = (grid_f >= 200.0) & (grid_f <= 1000.0)
            ref_db = float(np.mean(m_smooth[ref_mask])) if np.any(ref_mask) else float(np.mean(m_smooth))
            target = build_target_curve(grid_f, target_type, ref_db)

            # Error y correccion inversa acotada en el rango [f_min, f_max]
            raw_corr = target - m_smooth
            corr = np.clip(raw_corr, -max_cut, max_boost)
            for idx, f in enumerate(grid_f):
                if f < f_min:
                    fade = np.clip((f - f_min * 0.7) / max(f_min * 0.3, 1.0), 0.0, 1.0)
                    corr[idx] *= fade
                elif f > f_max:
                    fade = np.clip((f_max * 1.35 - f) / max(f_max * 0.35, 1.0), 0.0, 1.0)
                    corr[idx] *= fade

            # Desplazar para evitar ganancia positiva global por encima de 0 dB
            peak_gain = float(np.max(corr))
            corr_safe = corr - max(0.0, peak_gain)
            predicted = (m_smooth - ref_db) + corr

            wav_name = f"room_eq_{ch_key}.wav"
            synthesize_fir_wav(os.path.join(COEFFS_DIR, wav_name), grid_f, corr_safe, 96000, taps, phase_mode, np.rad2deg(p_interp))

            results[ch_key] = {
                "measured": np.round(m_smooth - ref_db, 2).tolist(),
                "target": np.round(target - ref_db, 2).tolist(),
                "correction": np.round(corr, 2).tolist(),
                "predicted": np.round(predicted, 2).tolist(),
                "wav": wav_name,
            }

        return jsonify({"ok": True, "freqs": np.round(grid_f, 1).tolist(), "L": results["L"], "R": results["R"]}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200

@room_bp.route("/api/room_eq/apply", methods=("POST",))
def apply_room_eq():
    c = None
    try:
        data = request.get_json(silent=True) or {}
        enable = bool(data.get("enable", True))
        c = _cdsp()
        try:
            cfg = c.config.active()
            filters = cfg.setdefault("filters", {})
            pipeline = cfg.setdefault("pipeline", [])
            n_ch = len(cfg.get("mixers", {}).get("stereo_a_3vias", {}).get("mapping", [])) or 6

            for ch in range(n_ch):
                side = "L" if (ch % 2 == 0) else "R"
                fname = f"room_eq_ch{ch}"
                wav_path = os.path.join(COEFFS_DIR, f"room_eq_{side}.wav")
                if enable:
                    if not os.path.isfile(wav_path):
                        return jsonify({"ok": False, "error": f"Primero calcula el filtro ({wav_path})"}), 200
                    filters[fname] = {"type": "Conv", "parameters": {"type": "Wav", "filename": wav_path}}
                    step = next((s for s in pipeline if isinstance(s, dict) and s.get("type") == "Filter" and ch in s.get("channels", [])), None)
                    if step is None:
                        pipeline.append({"type": "Filter", "channels": [ch], "names": [fname]})
                    elif fname not in step.setdefault("names", []):
                        step["names"].append(fname)
                else:
                    for s in pipeline:
                        if isinstance(s, dict) and s.get("type") == "Filter" and ch in s.get("channels", []) and isinstance(s.get("names"), list):
                            s["names"] = [n for n in s["names"] if n != fname]

            c.config.set_active(cfg)
            return jsonify({"ok": True, "enabled": enable}), 200
        finally:
            c.disconnect()
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200

import subprocess, base64, tempfile, urllib.request, json as _json

@room_bp.route("/api/room_eq/rew/list", methods=("POST",))
def rew_list_measurements():
    try:
        data = request.get_json(silent=True) or {}
        host = str(data.get("host", "")).strip() or "192.168.1.10"
        if not host.startswith("http"):
            host = f"http://{host}:4735"
        req = urllib.request.Request(f"{host}/measurements", headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=3.5) as resp:
            raw = _json.loads(resp.read().decode("utf-8"))
        items = []
        if isinstance(raw, dict):
            for k, v in raw.items():
                title = v.get("title", f"Medicion {k}") if isinstance(v, dict) else str(v)
                items.append({"id": str(k), "title": title})
        elif isinstance(raw, list):
            for idx, v in enumerate(raw):
                mid = str(v.get("id", idx + 1)) if isinstance(v, dict) else str(idx + 1)
                title = v.get("title", f"Medicion {mid}") if isinstance(v, dict) else str(v)
                items.append({"id": mid, "title": title})
        return jsonify({"ok": True, "host": host, "measurements": items}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": f"No conecta con REW API ({exc}). Activa Preferences -> API -> Start en REW."}), 200

@room_bp.route("/api/room_eq/rew/import", methods=("POST",))
def rew_import_measurement():
    try:
        data = request.get_json(silent=True) or {}
        host = str(data.get("host", "")).strip()
        if not host.startswith("http"):
            host = f"http://{host}:4735"
        mid = str(data.get("id", "1")).strip()
        req = urllib.request.Request(f"{host}/measurements/{mid}/frequency-response", headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            fr = _json.loads(resp.read().decode("utf-8"))

        # REW devuelve magnitude en Base64 (big-endian float32) + startFreq + ppo (points per octave)
        mag_b64 = fr.get("magnitude", "")
        raw_bytes = base64.b64decode(mag_b64)
        mags = np.frombuffer(raw_bytes, dtype=">f4").astype(np.float64)
        start_f = float(fr.get("startFreq", 20.0))
        ppo = float(fr.get("ppo", 48.0))
        if ppo > 0:
            freqs = start_f * (2.0 ** (np.arange(len(mags)) / ppo))
        else:
            step = float(fr.get("freqStep", 1.0))
            freqs = start_f + np.arange(len(mags)) * step

        ph_b64 = fr.get("phase", "")
        phases = np.frombuffer(base64.b64decode(ph_b64), dtype=">f4").astype(np.float64) if ph_b64 else np.zeros_like(mags)
        if len(phases) != len(mags):
            phases = np.zeros_like(mags)
        lines = [f"{f:.2f} {m:.3f} {p:.2f}" for f, m, p in zip(freqs, mags, phases) if 15.0 <= f <= 24000.0]
        return jsonify({"ok": True, "text": "\n".join(lines), "points": len(lines)}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": f"Error importando desde REW: {exc}"}), 200

@room_bp.route("/api/room_eq/devices", methods=("GET",))
def list_usb_mics():
    try:
        out = subprocess.check_output(["arecord", "-l"], text=True, stderr=subprocess.STDOUT)
        mics = []
        for line in out.splitlines():
            m = re.match(r"^card\s+(\d+):\s+([^\[]+)\[([^\]]+)\],\s+device\s+(\d+):", line.strip())
            if m and "loopback" not in m.group(2).lower():
                mics.append({"device": f"plughw:{m.group(1)},{m.group(4)}", "name": f"{m.group(3).strip()} (card {m.group(1)})"})
        return jsonify({"ok": True, "mics": mics}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc), "mics": []}), 200

@room_bp.route("/api/room_eq/measure_usb", methods=("POST",))
def measure_with_usb_mic():
    try:
        data = request.get_json(silent=True) or {}
        mic_dev = str(data.get("mic", "")).strip()
        side = str(data.get("side", "L")).upper()
        if not mic_dev:
            return jsonify({"ok": False, "error": "Conecta un microfono USB (ej. UMIK-1) a la Raspberry Pi y pulsa Refrescar."}), 200

        sr = 48000
        dur = 4.0
        n = int(sr * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        f1, f2 = 20.0, 20000.0
        K = dur * f1 / np.log(f2 / f1)
        L_const = dur / np.log(f2 / f1)
        sweep = 0.35 * np.sin(2.0 * np.pi * K * (np.exp(t / L_const) - 1.0))
        fade = np.ones(n)
        fade[:480] = np.linspace(0, 1, 480)
        fade[-480:] = np.linspace(1, 0, 480)
        sweep = (sweep * fade).astype(np.float32)

        # Filtro inverso de Farina para deconvolucion exacta
        inv_filter = sweep[::-1] * np.exp(-t / L_const)

        stereo = np.zeros((n, 2), dtype=np.float32)
        stereo[:, 0 if side == "L" else 1] = sweep
        pcm_out = (stereo * 32767.0).astype(np.int16)

        with tempfile.TemporaryDirectory() as tmpd:
            wav_play = os.path.join(tmpd, "sweep.wav")
            wav_rec = os.path.join(tmpd, "rec.wav")
            with wave.open(wav_play, "wb") as wf:
                wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr); wf.writeframes(pcm_out.tobytes())

            rec_proc = subprocess.Popen(["arecord", "-D", mic_dev, "-f", "S16_LE", "-r", str(sr), "-c", "1", "-d", "5", wav_rec], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            subprocess.run(["aplay", "-D", "plughw:Loopback,0,0", wav_play], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8)
            rec_proc.wait(timeout=8)

            with wave.open(wav_rec, "rb") as rf:
                rec_raw = np.frombuffer(rf.readframes(rf.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0

        # Deconvolucion FFT -> Respuesta impulsional -> Respuesta en frecuencia
        fft_len = 1 << int(np.ceil(np.log2(len(rec_raw) + len(inv_filter))))
        ir = np.real(np.fft.ifft(np.fft.rfft(rec_raw, fft_len) * np.fft.rfft(inv_filter, fft_len), fft_len))
        peak_idx = int(np.argmax(np.abs(ir)))
        start_w = max(0, peak_idx - 128)
        end_w = min(len(ir), start_w + 16384)
        ir_win = ir[start_w:end_w]

        spec = np.abs(np.fft.rfft(ir_win, 32768))
        freqs = np.fft.rfftfreq(32768, 1.0 / sr)
        raw_c = np.fft.rfft(ir_win, 32768)
        mags_db = 20.0 * np.log10(np.maximum(np.abs(raw_c), 1e-8))
        ph_deg = np.rad2deg(np.angle(raw_c))
        lines = [f"{f:.2f} {m:.3f} {p:.2f}" for f, m, p in zip(freqs, mags_db, ph_deg) if 20.0 <= f <= 20000.0]

        return jsonify({"ok": True, "text": "\n".join(lines), "points": len(lines)}), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": f"Fallo en medicion USB: {exc}"}), 200

from scipy.signal import correlate

@room_bp.route("/api/measure_delays", methods=("POST",))
def measure_channel_delays():
    c = None
    try:
        data = request.get_json(silent=True) or {}
        mic_dev = str(data.get("mic", "")).strip()
        ref_ch = int(data.get("ref_ch", 0))
        if not mic_dev:
            return jsonify({"ok": False, "error": "Selecciona un microfono USB primero (en 6. ROOM EQ o aqui)."}), 200

        c = _cdsp()
        orig_cfg = c.config.active()
        n_ch = len(orig_cfg.get("mixers", {}).get("stereo_a_3vias", {}).get("mapping", [])) or 6

        sr = 48000
        dur = 0.7
        n = int(sr * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        f1, f2 = 40.0, 16000.0
        K = dur * f1 / np.log(f2 / f1)
        L_c = dur / np.log(f2 / f1)
        sweep = (0.35 * np.sin(2.0 * np.pi * K * (np.exp(t / L_c) - 1.0))).astype(np.float32)
        inv_f = sweep[::-1] * np.exp(-t / L_c)

        arrival_samples = {}
        try:
            for ch in range(n_ch):
                test_cfg = _json.loads(_json.dumps(orig_cfg))
                mapping = test_cfg["mixers"]["stereo_a_3vias"]["mapping"]
                for i in range(n_ch):
                    mapping[i]["sources"][0]["mute"] = (i != ch)
                c.config.set_active(test_cfg)

                stereo = np.zeros((n, 2), dtype=np.float32)
                stereo[:, ch % 2] = sweep
                pcm = (stereo * 32767.0).astype(np.int16)

                with tempfile.TemporaryDirectory() as tmpd:
                    wp = os.path.join(tmpd, "p.wav")
                    wr = os.path.join(tmpd, "r.wav")
                    with wave.open(wp, "wb") as wf:
                        wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr); wf.writeframes(pcm.tobytes())
                    rec = subprocess.Popen(["arecord", "-D", mic_dev, "-f", "S16_LE", "-r", str(sr), "-c", "1", "-d", "1", wr], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    subprocess.run(["aplay", "-D", "plughw:Loopback,0,0", wp], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=4)
                    rec.wait(timeout=4)
                    with wave.open(wr, "rb") as rf:
                        raw = np.frombuffer(rf.readframes(rf.getnframes()), dtype=np.int16).astype(np.float64) / 32768.0

                fft_len = 1 << int(np.ceil(np.log2(len(raw) + len(inv_f))))
                ir = np.real(np.fft.ifft(np.fft.rfft(raw, fft_len) * np.fft.rfft(inv_f, fft_len), fft_len))
                arrival_samples[ch] = int(np.argmax(np.abs(ir)))
        finally:
            c.config.set_active(orig_cfg)
            c.disconnect()

        ref_sample = arrival_samples.get(ref_ch, min(arrival_samples.values()))
        delays_ms = {}
        for ch, smp in arrival_samples.items():
            # Si llega antes que la referencia (smp < ref_sample), necesita retardo positivo
            diff_ms = max(0.0, round(((ref_sample - smp) / sr) * 1000.0, 2))
            delays_ms[str(ch)] = diff_ms

        return jsonify({"ok": True, "ref_ch": ref_ch, "delays_ms": delays_ms}), 200
    except Exception as exc:
        if c:
            try: c.disconnect()
            except: pass
        return jsonify({"ok": False, "error": f"Error midiendo retardos: {exc}"}), 200

ISO_30_BANDS = np.array([
    25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630,
    800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000
], dtype=np.float64)

@room_bp.route("/api/room_eq/live_rta", methods=("POST",))
def live_usb_rta():
    try:
        data = request.get_json(silent=True) or {}
        mic_dev = str(data.get("mic", "")).strip()
        if not mic_dev:
            return jsonify({"ok": False, "error": "No hay microfono USB seleccionado"}), 200

        sr = 48000
        n_samples = 4096  # ~85 ms de captura rapida
        cmd = ["arecord", "-D", mic_dev, "-f", "S16_LE", "-r", str(sr), "-c", "1", "-t", "raw", "-s", str(n_samples)]
        raw_bytes = subprocess.check_output(cmd, stderr=subprocess.DEVNULL, timeout=2.0)
        samples = np.frombuffer(raw_bytes, dtype=np.int16).astype(np.float64) / 32768.0
        if len(samples) < 512:
            return jsonify({"ok": False, "error": "Lectura insuficiente del micro"}), 200

        rms_val = float(np.sqrt(np.mean(samples ** 2)))
        peak_val = float(np.max(np.abs(samples)))
        rms_db = max(-90.0, 20.0 * np.log10(max(rms_val, 1e-5)))
        peak_db = max(-90.0, 20.0 * np.log10(max(peak_val, 1e-5)))

        win = np.hanning(len(samples))
        spec = np.abs(np.fft.rfft(samples * win)) / (len(samples) * 0.25)
        freqs = np.fft.rfftfreq(len(samples), 1.0 / sr)

        levels_14 = []
        for fc in ISO_30_BANDS:
            f_lo, f_hi = fc / (2.0 ** (1.0 / 6.0)), fc * (2.0 ** (1.0 / 6.0))
            mask = (freqs >= f_lo) & (freqs <= f_hi)
            band_energy = float(np.sqrt(np.sum(spec[mask] ** 2))) if np.any(mask) else 1e-6
            band_db = 20.0 * np.log10(max(band_energy, 1e-6))
            # Escala visual 0..14 segmentos (-75 dBFS a -15 dBFS)
            seg = float(np.clip((band_db + 75.0) / 60.0 * 14.0, 0.0, 14.0))
            levels_14.append(round(seg, 2))

        return jsonify({
            "ok": True,
            "bands": levels_14,
            "rms_db": round(rms_db, 1),
            "peak_db": round(peak_db, 1)
        }), 200
    except Exception as exc:
        return jsonify({"ok": False, "error": str(exc)}), 200
