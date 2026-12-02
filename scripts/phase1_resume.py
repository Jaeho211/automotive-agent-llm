"""Receipt-based checkpoint validation for trusted local single-GPU Trainer runs."""
import re
import os
from pathlib import Path
from run_phase1_qwen35 import sha256, strict_load, write_json

def require(ok,msg):
    if not ok: raise ValueError(msg)

def tree_hashes(path):
    path=Path(path)
    files={}
    for p in sorted(path.rglob("*")):
        require(not p.is_symlink(),"checkpoint symlink not allowed")
        if p.is_file(): files[str(p.relative_to(path))]=sha256(p)
    return files

def read(p):
    return strict_load(Path(p).read_text(encoding="utf-8"))

def check_inventory(files):
    require({"optimizer.pt","scheduler.pt","rng_state.pth","trainer_state.json","config.json"}
            <= set(files), "incomplete full Trainer checkpoint")
    require(any(k.endswith(".safetensors") for k in files),"missing weights")

def atomic_write(path,obj):
    tmp=path.with_suffix(".tmp")
    write_json(tmp,obj)
    os.replace(tmp,path)

def receipt(path,step,identity):
    path=Path(path)
    require(path.name=="checkpoint-"+str(step),"checkpoint step mismatch")
    state=read(path/"trainer_state.json")
    require(state["global_step"]==step and 0<step<=state["max_steps"],"invalid Trainer step")
    files=tree_hashes(path)
    check_inventory(files)
    result={"version":1,"global_step":step,"max_steps":state["max_steps"],
            "identity":identity,"files_sha256":files}
    dest=path.parent.parent/"resume-receipts"
    dest.mkdir(exist_ok=True)
    out=dest/(path.name+".json")
    require(not out.exists(),"checkpoint receipt already exists")
    atomic_write(out,result)
    return out

def verify(path,identity,allow_finished=False):
    path=Path(path).resolve()
    require(re.fullmatch(r"checkpoint-[0-9]+",path.name) and path.parent.name=="checkpoints",
            "expected training/checkpoints/checkpoint-N")
    r=read(path.parent.parent/"resume-receipts"/(path.name+".json"))
    require(r["version"]==1 and r["identity"]==identity,"resume identity mismatch")
    step=int(path.name.split("-")[-1])
    require(r["global_step"]==step and 0<step<=r["max_steps"],"invalid checkpoint receipt")
    require(allow_finished or step<r["max_steps"],"checkpoint already at final training step")
    check_inventory(r["files_sha256"])
    require(tree_hashes(path)==r["files_sha256"],"checkpoint hash mismatch")
    state=read(path/"trainer_state.json")
    require(state["global_step"]==step and state["max_steps"]==r["max_steps"],"Trainer state mismatch")
    return r

def self_test():
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        p=Path(d)/"checkpoints"/"checkpoint-1"
        p.mkdir(parents=True)
        for name in ("optimizer.pt","scheduler.pt","rng_state.pth","config.json","model.safetensors"):
            (p/name).write_text(name)
        write_json(p/"trainer_state.json",{"global_step":1,"max_steps":3})
        identity={"config":"a","seed":42}
        receipt(p,1,identity)
        assert verify(p,identity)["global_step"]==1
        for bad in ({"config":"b"},):
            try: verify(p,bad)
            except ValueError: pass
            else: raise AssertionError("identity mismatch accepted")
        (p/"optimizer.pt").write_text("tampered")
        try: verify(p,identity)
        except ValueError: pass
        else: raise AssertionError("tampered state accepted")
    print("PASS: resume receipt and tamper rejection")

if __name__=="__main__":
    self_test()
