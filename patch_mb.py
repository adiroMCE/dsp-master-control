p = "/home/diro/camilladsp/webapp/roon_meta.py"
code = open(p).read()

old_block = """            for rel in (det.get("relations") or list()):
                art = rel.get("artist", {}).get("name")
                attrs = rel.get("attributes") or list()
                rol = ", ".join(attrs) if attrs else rel.get("type", "")
                if art:
                    musicos.append(f"{art} ({rol})" if rol else art)"""

new_block = """            all_rels = list(det.get("relations") or list())
            for m in (det.get("media") or list()):
                for tr in (m.get("tracks") or list()):
                    rec = tr.get("recording") or {}
                    all_rels.extend(rec.get("relations") or list())
            for rel in all_rels:
                art = rel.get("artist", {}).get("name")
                attrs = rel.get("attributes") or list()
                rol = ", ".join(attrs) if attrs else rel.get("type", "")
                if art and art != artist:
                    musicos.append(f"{art} ({rol})" if rol else art)"""

open(p, "w").write(code.replace(old_block, new_block))
