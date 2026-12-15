import threading
import time
import json
import os
import requests
from roonapi import RoonApi, RoonDiscovery

TOKEN_FILE = "/home/diro/camilladsp/webapp/roon_token.json"
APP_INFO = {
    "extension_id": "es.diro.dsp_master_control",
    "display_name": "DSP Master Control 3-Vias",
    "display_version": "1.0.0",
    "publisher": "Diro Audio",
    "email": "audio@local"
}

current_media = {
    "playing": False,
    "title": "Esperando flujo Roon...",
    "artist": "Listo para reproduccion PCM",
    "album": "",
    "image_url": "",
    "credits": "Conectando con base de datos...",
    "last_query": ""
}

def buscar_creditos(artist_raw, album, title):
    try:
        artist = artist_raw.split("/").pop(0).strip()
        headers = {"User-Agent": "DSPMasterControl/1.0 (diro@local)"}
        dom = "musicbrainz" + "." + "org"
        api = f"https://{dom}/ws/2/"
        musicos = list()
        year = ""

        # Buscar en el album completo (donde suelen estar los musicos de sesion)
        q = f'release:"{album}" AND artist:"{artist}"' if album else f'artist:"{artist}"'
        r = requests.get(api + "release", params={"query": q, "fmt": "json", "limit": 1}, headers=headers, timeout=6).json()
        rels = r.get("releases") or list()
        if rels:
            first_rel = rels.pop(0)
            rel_id = first_rel.get("id")
            year = str(first_rel.get("date", ""))[:4]
            det = requests.get(f"{api}release/{rel_id}", params={"inc": "artist-rels+recordings+recording-level-rels", "fmt": "json"}, headers=headers, timeout=6).json()
            all_rels = list(det.get("relations") or list())
            for m in (det.get("media") or list()):
                for tr in (m.get("tracks") or list()):
                    rec = tr.get("recording") or {}
                    all_rels.extend(rec.get("relations") or list())
            for rel in all_rels:
                art = rel.get("artist", {}).get("name")
                attrs = rel.get("attributes") or list()
                rol = ", ".join(attrs) if attrs else rel.get("type", "")
                if art and art != artist:
                    musicos.append(f"{art} ({rol})" if rol else art)

        pref = f"Año {year} · " if year else ""
        if musicos:
            unicos = list(dict.fromkeys(musicos))[:8]
            return pref + " · ".join(unicos)
        return pref + f"{artist} — {album}"
    except Exception as e:
        return f"Error busqueda: {e}"

def roon_worker():
    global current_media
    while True:
        try:
            discover = RoonDiscovery(None)
            servers = discover.all()
            discover.stop()
            if not servers:
                time.sleep(5)
                continue
            host, port = servers.pop(0)
            token = None
            if os.path.exists(TOKEN_FILE):
                with open(TOKEN_FILE, "r") as f:
                    token = json.load(f).get("token")

            roon = RoonApi(APP_INFO, token, host, port)
            if roon.token and roon.token != token:
                with open(TOKEN_FILE, "w") as f:
                    json.dump({"token": roon.token}, f)

            while True:
                if roon.token and roon.token != token:
                    token = roon.token
                    with open(TOKEN_FILE, "w") as f:
                        json.dump({"token": token}, f)
                zones = roon.zones or {}
                target = None
                for z in zones.values():
                    if "DSP" in z.get("display_name", "") or z.get("state") == "playing":
                        target = z
                        if "DSP" in z.get("display_name", ""):
                            break
                if target and target.get("now_playing"):
                    np = target.get("now_playing")
                    three = np.get("three_line", {})
                    title = three.get("line1", "Desconocido")
                    artist = three.get("line2", "")
                    album = three.get("line3", "")
                    img_key = np.get("image_key")
                    img_url = f"http://{host}:{port}/api/image/{img_key}?scale=fit&width=400&height=400&format=image/jpeg" if img_key else ""
                    
                    current_media["playing"] = True
                    current_media["title"] = title
                    current_media["artist"] = artist
                    current_media["album"] = album
                    current_media["image_url"] = img_url

                    query_key = f"{artist}-{album}"
                    if query_key != current_media["last_query"] and artist:
                        current_media["last_query"] = query_key
                        current_media["credits"] = "Buscando musicos..."
                        current_media["credits"] = buscar_creditos(artist, album, title)
                time.sleep(2)
        except Exception:
            time.sleep(5)

def start_roon_thread():
    t = threading.Thread(target=roon_worker, daemon=True)
    t.start()
