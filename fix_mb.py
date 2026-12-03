import requests

def buscar_creditos(artist_raw, album, title):
    try:
        artist = artist_raw.split("/")[0].strip()
        headers = {"User-Agent": "DSPMasterControl/1.0 (diro@local)"}
        api = "https" + "://" + "musicbrainz" + ".org/ws/2/"
        musicos = list()
        year = ""

        # 1. Buscar por cancion
        q1 = f'recording:"{title}" AND artist:"{artist}"'
        r1 = requests.get(api + "recording", params={"query": q1, "fmt": "json", "limit": 1}, headers=headers, timeout=6).json()
        recs = r1.get("recordings", ())
        if recs:
            rec_id = recs[0].get("id")
            rels_list = recs[0].get("releases", ())
            if rels_list:
                year = rels_list[0].get("date", "")[:4]
            det = requests.get(f"{api}recording/{rec_id}", params={"inc": "artist-rels", "fmt": "json"}, headers=headers, timeout=6).json()
            for rel in det.get("relations", ()):
                art = rel.get("artist", {}).get("name")
                attrs = rel.get("attributes", ())
                rol = ", ".join(attrs) if attrs else rel.get("type", "")
                if art:
                    musicos.append(f"{art} ({rol})" if rol else art)

        # 2. Si no hay musicos en la pista, buscar en el album completo
        if not musicos and album:
            q2 = f'release:"{album}" AND artist:"{artist}"'
            r2 = requests.get(api + "release", params={"query": q2, "fmt": "json", "limit": 1}, headers=headers, timeout=6).json()
            rels = r2.get("releases", ())
            if rels:
                rel_id = rels[0].get("id")
                if not year:
                    year = rels[0].get("date", "")[:4]
                det2 = requests.get(f"{api}release/{rel_id}", params={"inc": "artist-rels+recordings", "fmt": "json"}, headers=headers, timeout=6).json()
                for rel in det2.get("relations", ()):
                    art = rel.get("artist", {}).get("name")
                    attrs = rel.get("attributes", ())
                    rol = ", ".join(attrs) if attrs else rel.get("type", "")
                    if art:
                        musicos.append(f"{art} ({rol})" if rol else art)

        pref = f"[{year}] " if year else ""
        if musicos:
            unicos = list(dict.fromkeys(musicos))[:10]
            return pref + " · ".join(unicos)
        return pref + f"{artist} — {album}"
    except Exception as e:
        return f"{artist_raw} ({album})"

if __name__ == "__main__":
    print(buscar_creditos("Nat King Cole", "After Midnight", "When I Grow Too Old to Dream"))
