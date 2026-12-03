import os, subprocess
from flask import Blueprint, request, jsonify
ed_bp = Blueprint("ed_bp", __name__)
BASE = "/home/diro/camilladsp/webapp"

@ed_bp.route("/editor")
def editor_page():
    return open(os.path.join(BASE, "templates", "editor.html")).read()

@ed_bp.route("/api/deploy", methods=("POST",))
def deploy():
    d = request.json
    target = d.get("target")
    mode = d.get("mode", "w")
    code = d.get("code", "").replace("[LT]", "<")
    path = os.path.join(BASE, target)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, mode).write(code)
    if d.get("restart", True):
        subprocess.Popen(("sudo", "systemctl", "restart", "dsp-webapp"))
    return jsonify({"ok": True})
