#!/usr/bin/env python3
"""Bounded, explicit YAML pilot sweep across distinct allocated CUDA devices."""
import argparse
import concurrent.futures
import os
from pathlib import Path
import re
import subprocess
import sys
import copy

from run_phase1_experiment import (DEFAULT_CONFIG, gpu_environment, load_config,
    prepared_inputs, private_path, require, read, atomic_json, now, command)
from compare_phase1_results import rank_key
from run_phase1_qwen35 import ROOT, git, sha256

def expand(spec,base):
    require(set(spec)=={"version","experiments"} and spec["version"]==1,"invalid sweep version")
    items=spec["experiments"]
    require(isinstance(items,list) and 1<=len(items)<=12,"sweep must contain 1-12 experiments")
    seen=set()
    result=[]
    for e in items:
        require(set(e)=={"name","learning_rate","epochs","seed"},"unexpected sweep fields")
        name=e["name"]
        require(isinstance(name,str) and re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}",name)
                and name not in seen,"invalid/duplicate experiment name")
        require(type(e["learning_rate"]) in (int,float) and 0<e["learning_rate"]<=0.001,
                "learning rate out of bounds")
        require(type(e["epochs"]) is int and 1<=e["epochs"]<=10,"invalid epochs")
        require(type(e["seed"]) is int and 0<=e["seed"]<2**32,"invalid seed")
        seen.add(name)
        c=copy.deepcopy(base)
        c["experiment"].update(name=name,seed=e["seed"])
        c["training"].update(learning_rate=e["learning_rate"],epochs=e["epochs"])
        result.append((name,c))
    return result

def devices(tokens,env):
    require(tokens and len(set(tokens))==len(tokens),"distinct allocated GPU tokens required")
    # Do not mix numeric and UUID namespaces: they can identify the same physical GPU.
    require(all(x.isdigit() for x in tokens) or all(x.startswith("GPU-") for x in tokens),
            "use all GPU indices or all full GPU UUIDs")
    require(len({int(x) for x in tokens})==len(tokens) if tokens[0].isdigit() else True,
            "aliased numeric devices")
    return [gpu_environment(x,env) for x in tokens]

def execute(task,env,root,prepared,approval):
    name,config=task
    dest=root/name
    cmd=command("run_phase1_experiment.py","run","--config",config,"--prepared",prepared,
                "--approval",approval,"--out",dest)
    record={"name":name,"gpu":env["CUDA_VISIBLE_DEVICES"],"command":cmd,"started_at":now()}
    try:
        with (root/(name+".log")).open("x",encoding="utf-8") as log:
            rc=subprocess.run(cmd,cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT).returncode
        record["returncode"]=rc
        require(rc==0,"child experiment failed")
        state=read(dest/"experiment.json")
        require(state["status"]=="completed_dev_review_required" and
                state["comparison_sha256"]==sha256(dest/"comparison.json"),"invalid child comparison")
        report=read(dest/"comparison.json")
        require(report["status"]=="dev_comparison_only","invalid comparison scope")
        record.update(status="completed",best=report["candidates"][0])
    except Exception as exc:
        record.update(status="failed",error=repr(exc))
    record["finished_at"]=now()
    return record

def self_test():
    base={"experiment":{},"training":{}}
    item={"name":"lr-low","learning_rate":1e-5,"epochs":3,"seed":42}
    spec={"version":1,"experiments":[item]}
    out=expand(spec,base)
    assert out[0][1]["training"]["learning_rate"]==1e-5 and base["training"]=={}
    assert len(devices(["0","1"],{"CUDA_VISIBLE_DEVICES":"0,1"}))==2
    for fn in (lambda:expand(dict(spec,experiments=[item,item]),base),
               lambda:expand(dict(spec,experiments=[dict(item,name="../bad")]),base),
               lambda:devices(["0","00"],{}),
               lambda:devices(["2"],{"CUDA_VISIBLE_DEVICES":"0,1"})):
        try: fn()
        except ValueError: pass
        else: raise AssertionError("invalid sweep accepted")
    print("PASS: sweep expansion, isolation and GPU allocation")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["self-test","plan","run"])
    p.add_argument("--config",default=str(DEFAULT_CONFIG))
    p.add_argument("--sweep")
    p.add_argument("--gpus",nargs="+")
    p.add_argument("--prepared")
    p.add_argument("--approval")
    p.add_argument("--out")
    args=p.parse_args()
    if args.mode=="self-test":
        self_test()
        return
    if not args.sweep: p.error("--sweep required")
    import yaml
    spec=yaml.safe_load(Path(args.sweep).read_text(encoding="utf-8"))
    tasks=expand(spec,load_config(args.config))
    if args.mode=="plan":
        print(yaml.safe_dump(dict(experiments=[c for _,c in tasks]),sort_keys=False))
        return
    if not all([args.gpus,args.prepared,args.approval,args.out]):
        p.error("run requires --gpus, --prepared, --approval and --out")
    require(not git("status","--porcelain","--untracked-files=no"),"commit tracked changes first")
    envs=devices(args.gpus,os.environ)
    prepared,approval=private_path(args.prepared),private_path(args.approval)
    prepared_inputs(prepared,approval)
    root=private_path(args.out)
    root.mkdir(parents=True,exist_ok=False)
    cfg=root/"configs"
    cfg.mkdir()
    queued=[]
    for name,c in tasks:
        path=cfg/(name+".yaml")
        path.write_text(yaml.safe_dump(c,sort_keys=False),encoding="utf-8")
        queued.append((name,path))
    state={"status":"running","repo_commit":git("rev-parse","HEAD"),
           "prepared":str(prepared),"approval_sha256":sha256(approval),
           "sweep_sha256":sha256(Path(args.sweep)),"started_at":now(),"runs":[],
           "not_started":[name for name,_ in queued]}
    summary=root/"sweep.json"
    atomic_json(summary,state)
    try:
        # Fixed waves: each worker owns one GPU; failures prevent the next wave.
        for start in range(0,len(queued),len(envs)):
            wave=queued[start:start+len(envs)]
            state["active"]=[name for name,_ in wave]
            state["not_started"]=[name for name,_ in queued[start+len(wave):]]
            atomic_json(summary,state)
            with concurrent.futures.ThreadPoolExecutor(max_workers=len(wave)) as pool:
                futures=[pool.submit(execute,task,env,root,prepared,approval)
                         for task,env in zip(wave,envs)]
                state["runs"].extend(f.result() for f in futures)
            state["active"]=[]
            atomic_json(summary,state)
            require(all(r["status"]=="completed" for r in state["runs"]),"sweep stopped after failed wave")
        ranked=sorted(state["runs"],key=lambda r:rank_key(r["best"]))
        state.update(status="completed_dev_review_required",provisional_ranking=[r["name"] for r in ranked],
                     best_by_dev_order=ranked[0]["name"])
    except BaseException as exc:
        state.update(status="failed",error=repr(exc))
        raise
    finally:
        state["finished_at"]=now()
        atomic_json(summary,state)

if __name__=="__main__":
    main()
