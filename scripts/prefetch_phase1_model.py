#!/usr/bin/env python3
"""Fetch/check the exact Phase 1 model in a shared standard HF cache.
Only public model files; no GPU, benchmark data, credentials or remote code.
"""
import argparse
from fnmatch import fnmatchcase
import json
import os
from pathlib import Path, PurePosixPath
import tempfile
from run_phase1_qwen35 import ROOT, MODEL, REVISION, sha256, strict_load

PATTERNS = ("*.json", "*.jinja", "*.safetensors", "*.txt", "*.model")
RECEIPT = "automotive-phase1-model-" + REVISION + ".json"

def require(ok, message):
    if not ok:
        raise ValueError(message)

def snapshot(home):
    return home / "hub" / ("models--" + MODEL.replace("/", "--")) / "snapshots" / REVISION

def safe_name(name):
    p = PurePosixPath(name)
    require(isinstance(name, str) and not p.is_absolute() and p.parts
            and ".." not in p.parts and str(p)==name and "\\" not in name
            and any(fnmatchcase(name, pat) for pat in PATTERNS),
            "unexpected model file name: " + str(name))
    return p

def inventory(path, names):
    require(path.is_dir(), "missing pinned snapshot: " + str(path))
    require(len(names)==len(set(names)) and bool(names), "invalid model inventory")
    result = {}
    for name in sorted(names):
        rel = safe_name(name)
        p = path.joinpath(*rel.parts)
        require(p.is_file() and p.stat().st_size>0, "missing/empty file: " + name)
        require(path.parent.parent.resolve() in p.resolve().parents,
                "model file points outside repo cache: " + name)
        result[name] = {"bytes":p.stat().st_size,"sha256":sha256(p)}
    require({"config.json","generation_config.json","tokenizer_config.json","tokenizer.json"} <= set(result),
            "model configuration/tokenizer incomplete")
    weights = {n for n in result if n.endswith(".safetensors")}
    require(bool(weights),"no safetensors weights")
    indexes = [n for n in result if n.endswith(".safetensors.index.json")]
    for index in indexes:
        mapping = strict_load((path/index).read_text(encoding="utf-8"))["weight_map"]
        require(bool(mapping) and set(mapping.values()) <= weights,"missing indexed weights")
    require(bool(indexes) or len(weights)==1,"unindexed multiple weight files")
    return result

def check(home):
    path = home / RECEIPT
    require(path.is_file(),"no model cache receipt; run fetch on an approved connected host")
    receipt = strict_load(path.read_text(encoding="utf-8"))
    require(receipt.get("version")==1 and receipt.get("model")==MODEL and receipt.get("revision")==REVISION,
            "model receipt identity mismatch")
    files = receipt["files"]
    require(inventory(snapshot(home),list(files))==files,"model cache integrity check failed")
    return receipt

def save_receipt(home, receipt):
    with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8",dir=home,delete=False) as f:
        name=f.name
        json.dump(receipt,f,ensure_ascii=False,indent=2,sort_keys=True)
        f.write("\n")
    try:
        os.replace(name,home/RECEIPT)
    finally:
        if os.path.exists(name): os.unlink(name)

def fetch(home):
    # Reuse a previously verified cache without importing HF or touching the network.
    if (home/RECEIPT).exists():
        return check(home)
    from huggingface_hub import HfApi, snapshot_download
    names = sorted(n for n in HfApi().list_repo_files(repo_id=MODEL,revision=REVISION,
                    repo_type="model",token=False) if any(fnmatchcase(n,p) for p in PATTERNS))
    for name in names: safe_name(name)
    path = Path(snapshot_download(repo_id=MODEL,revision=REVISION,repo_type="model",
                    cache_dir=home/"hub",allow_patterns=list(PATTERNS),token=False))
    require(path.resolve()==snapshot(home).resolve(),"unexpected snapshot revision/path")
    files = inventory(path,names)
    receipt={"version":1,"model":MODEL,"revision":REVISION,"files":files}
    save_receipt(home,receipt)
    return receipt

def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        home=Path(tmp)
        p=snapshot(home);p.mkdir(parents=True)
        names=["config.json","generation_config.json","tokenizer_config.json","tokenizer.json",
               "model.safetensors","model.safetensors.index.json"]
        for n in names: (p/n).write_text("synthetic",encoding="utf-8")
        (p/names[-1]).write_text('{"weight_map":{"fake":"model.safetensors"}}',encoding="utf-8")
        receipt={"version":1,"model":MODEL,"revision":REVISION,"files":inventory(p,names)}
        save_receipt(home,receipt)
        assert check(home)==receipt and fetch(home)==receipt
        (p/"model.safetensors").write_text("tampered",encoding="utf-8")
        for callback in (lambda:check(home),lambda:safe_name("../config.json")):
            try: callback()
            except ValueError: pass
            else: raise AssertionError("invalid cache accepted")
        (p/"model.safetensors").unlink()
        try: check(home)
        except ValueError: pass
        else: raise AssertionError("missing weight accepted")
    print("PASS: pinned cache receipt, reuse, mutation, missing file and path rejection")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["fetch","check","self-test"])
    p.add_argument("--hf-home")
    a=p.parse_args()
    if a.mode=="self-test": self_test();return
    if not a.hf_home: p.error("--hf-home required")
    home=Path(a.hf_home).expanduser().resolve()
    require(home!=ROOT and ROOT not in home.parents,"HF cache must be outside repository")
    if a.mode=="fetch": home.mkdir(parents=True,exist_ok=True)
    r=fetch(home) if a.mode=="fetch" else check(home)
    print(json.dumps({"status":"verified","model":MODEL,"revision":REVISION,
                      "files":len(r["files"]),"bytes":sum(v["bytes"] for v in r["files"].values())}))

if __name__=="__main__":
    main()
