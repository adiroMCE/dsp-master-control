from editor_bp import ed_bp
from dsp_api import dsp_bp
from room_eq import room_bp
from roon_meta import current_media, start_roon_thread
from flask import Flask, render_template, jsonify, request
from flask_cors import CORS
from camilladsp import CamillaClient

app = Flask(__name__)
app.register_blueprint(ed_bp)
app.register_blueprint(dsp_bp)
app.register_blueprint(room_bp)
start_roon_thread()
CORS(app)

def get_cdsp():
    client = CamillaClient("127.0.0.1", 1234)
    client.connect()
    return client

def get_pi_temp():
    try:
        with open("/sys/class/thermal/thermal_zone0/temp", "r") as f:
            return round(int(f.read().strip()) / 1000.0, 1)
    except:
        return 0.0

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/display")
def display_hdmi():
    return render_template("display.html")

@app.route("/api/status")
def status():
    try:
        cdsp = get_cdsp()
        state = str(cdsp.general.state()).replace("ProcessingState.", "")
        rate = cdsp.rate.capture()
        load = round(cdsp.status.processing_load(), 2)
        vol = round(cdsp.volume.main_volume(), 1)
        mute = cdsp.volume.main_mute()
        cap_rms = cdsp.levels.capture_rms()
        pb_rms = cdsp.levels.playback_rms()
        config = cdsp.config.active()
        cdsp.disconnect()

        m = config.get("mixers").get("stereo_a_3vias").get("mapping")
        mutes_vias = {
            "graves": m[0].get("sources")[0].get("mute", False),
            "medios": m[2].get("sources")[0].get("mute", False),
            "agudos": m[4].get("sources")[0].get("mute", False),
        }
        flt = config.get("filters")
        delays = {
            "grave_L": flt.get("ajuste_grave_L").get("parameters").get("delay"),
            "grave_R": flt.get("ajuste_grave_R").get("parameters").get("delay"),
            "medio_L": flt.get("ajuste_medio_L").get("parameters").get("delay"),
            "medio_R": flt.get("ajuste_medio_R").get("parameters").get("delay"),
            "agudo_L": flt.get("ajuste_agudo_L").get("parameters").get("delay"),
            "agudo_R": flt.get("ajuste_agudo_R").get("parameters").get("delay"),
        }
        return jsonify({"ok": True, "state": state, "rate": rate, "load": load, "temp": get_pi_temp(), "volume": vol, "mute": mute, "cap_rms": cap_rms, "pb_rms": pb_rms, "mutes_vias": mutes_vias, "delays": delays, "media": current_media})
    except Exception as e:
        return jsonify({"ok": False, "error": str(e)})

@app.route("/api/volume", methods=("POST",))
def set_volume():
    vol = float(request.json.get("volume", -30.0))
    vol = max(-80.0, min(-6.0, vol))
    cdsp = get_cdsp()
    cdsp.volume.set_main_volume(vol)
    cdsp.disconnect()
    return jsonify({"ok": True, "volume": vol})

@app.route("/api/mute", methods=("POST",))
def toggle_mute():
    cdsp = get_cdsp()
    cur = cdsp.volume.main_mute()
    cdsp.volume.set_main_mute(not cur)
    cdsp.disconnect()
    return jsonify({"ok": True, "mute": not cur})

@app.route("/api/via_mute", methods=("POST",))
def via_mute():
    via = request.json.get("via")
    cdsp = get_cdsp()
    config = cdsp.config.active()
    m = config.get("mixers").get("stereo_a_3vias").get("mapping")
    mapa = {"graves": (0, 1), "medios": (2, 3), "agudos": (4, 5)}
    idxs = mapa.get(via)
    new_state = not m[idxs[0]].get("sources")[0].get("mute", False)
    for idx in idxs:
        m[idx].get("sources")[0]["mute"] = new_state
    cdsp.config.set_active(config)
    cdsp.disconnect()
    return jsonify({"ok": True, "via": via, "mute": new_state})

@app.route("/api/delay", methods=("POST",))
def set_delay():
    canal = request.json.get("canal")
    val = float(request.json.get("delay", 0.0))
    cdsp = get_cdsp()
    config = cdsp.config.active()
    config.get("filters").get(canal).get("parameters")["delay"] = round(val, 3)
    cdsp.config.set_active(config)
    cdsp.disconnect()
    return jsonify({"ok": True})

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
