#!/usr/bin/env python3
"""Run the English pilot workflow on a single allocated GPU, with manual approval gates."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from datetime import datetime, timezone

from run_phase1_qwen35 import ROOT, MODEL, REVISION, git, sha256, strict_load, write_json
from train_phase1_qwen35 import approved_rows, private_path, require
from compare_phase1_results import read_run

DEFAULT_CONFIG = ROOT / "training/phase1.6/configs/pilot.yaml"

def read(path):
    return strict_load(Path(path).read_text(encoding="utf-8"))

def now():
    return datetime.now(timezone.utc).isoformat()

def gpu_environment(gpu, inherited):
    env = dict(inherited)
    assigned = env.get("CUDA_VISIBLE_DEVICES")
    visible = None if assigned is None else [x.strip() for x in assigned.split(",") if x.strip()]
    if gpu is not None:
        require(bool(re.fullmatch(r"(?:[0-9]+|GPU-[A-Za-z0-9-]+|MIG-[A-Za-z0-9/-]+)",gpu)),
                "GPU must be a CUDA device index or UUID")
        require(visible is None or gpu in visible, "GPU is not in inherited allocation")
        env["CUDA_VISIBLE_DEVICES"] = gpu
    else:
        require(visible is not None and len(visible)==1,
                "specify --gpu or inherit exactly one allocated CUDA device")
        env["CUDA_VISIBLE_DEVICES"] = visible[0]
    require(int(env.get("WORLD_SIZE","1"))==1,"single-process experiments only")
    # The child sees its assigned device as cuda:0.
    return env

def config_contract(config):
    require(config["model"]["name"]==MODEL and config["model"]["revision"]==REVISION,
            "unexpected model")
    require(config["evaluation"]=={"track":"expanded","selection_split":"dev",
                                  "language":"en","max_new_tokens":256},
            "orchestrator supports English expanded dev only")
    require(config["dataset"]=={"language":"en","tier":"pilot","positive":828,"negative":207},
            "unexpected dataset")
    require(config["tracking"]=={"backend":"trackio","project":"automotive-agent-llm","external_sync":False},
            "local Trackio required")

def load_config(path):
    import yaml
    config=yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    config_contract(config)
    return config

def checkpoint_names(manifest):
    require(manifest["status"]=="completed" and manifest["mode"]=="pilot",
            "completed pilot training required")
    entries=manifest["saved_checkpoint_files_sha256"]
    require("final" in entries and all(k=="final" or re.fullmatch(r"checkpoint-[0-9]+",k)
                                      for k in entries), "invalid checkpoint inventory")
    return sorted((k for k in entries if k!="final"),key=lambda k:int(k.split("-")[1]))+["final"]

def review_template(candidate, baseline):
    rows=[strict_load(s) for s in (candidate/"candidate.jsonl").read_text(encoding="utf-8").splitlines()]
    require(len(rows)==1035 and len({r["id"] for r in rows})==1035,"unexpected candidate count")
    return {"candidate_manifest_sha256":sha256(candidate/"manifest.json"),
            "semantic_review":"pending","reviewer":"","holdout_leakage":"pending",
            "holdout_audit_sha256":"","baseline_manifest_sha256":sha256(baseline/"manifest.json"),
            "baseline_review":"pending",
            "rows":[{"id":r["id"],"disposition":"pending",
                     "utterance_sha256":hashlib.sha256(r["messages"][1]["content"].encode()).hexdigest()}
                    for r in rows]}

def command(script, *args):
    return [sys.executable, str(ROOT/"scripts"/script), *map(str,args)]

def atomic_json(path, obj):
    tmp=path.with_suffix(".tmp")
    write_json(tmp,obj)
    os.replace(tmp,path)

class Journal:
    """New output directory per attempt. Preserve partial artifacts; never retry silently."""
    def __init__(self,out,mode,env,config_path):
        self.out=private_path(out)
        self.out.mkdir(parents=True,exist_ok=False)
        self.env=env
        self.state={"mode":mode,"status":"running","started_at":now(),
                    "repo_commit":git("rev-parse","HEAD"),
                    "cuda_visible_devices":env["CUDA_VISIBLE_DEVICES"],
                    "config_sha256":sha256(Path(config_path)),"stages":[]}
        self.config=self.out/"config.yaml"
        shutil.copyfile(config_path,self.config)
        self.flush()
    def flush(self):
        atomic_json(self.out/"experiment.json",self.state)
    def step(self,name,cmd):
        entry={"name":name,"command":cmd,"status":"running","started_at":now()}
        self.state["stages"].append(entry)
        self.flush()
        print("== "+name+" ==",flush=True)
        try:
            with (self.out/(name+".log")).open("x",encoding="utf-8") as log:
                # No shell expansion or implicit retry.
                process=subprocess.Popen(cmd,cwd=ROOT,env=self.env,stdout=subprocess.PIPE,
                                         stderr=subprocess.STDOUT,text=True,errors="replace",bufsize=1)
                try:
                    for line in process.stdout:
                        print(line,end="",flush=True)
                        log.write(line)
                        log.flush()
                    rc=process.wait()
                except BaseException:
                    process.terminate()
                    try: process.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        process.kill()
                        process.wait()
                    raise
            entry["returncode"]=rc
            require(rc==0,"stage failed: "+name)
            entry["status"]="completed"
        except BaseException as exc:
            entry["status"]="failed"
            entry["error"]=repr(exc)
            raise
        finally:
            entry["finished_at"]=now()
            self.flush()
    def finish(self,status,**fields):
        self.state.update(status=status,finished_at=now(),**fields)
        self.flush()

def prepare(args,env):
    config=Path(args.config).resolve()
    load_config(config)
    j=Journal(args.out,"prepare",env,config)
    try:
        candidate=j.out/"candidate"
        baseline=j.out/"baseline"
        smoke=j.out/"training-smoke"
        j.step("candidate",["node",str(ROOT/"scripts/export_phase1_sft_candidate.mjs"),"export",str(candidate)])
        preflight=j.out/"token-preflight"
        j.step("token-preflight",command("preflight_phase1_tokens.py","run","--candidate",candidate,"--out",preflight))
        token_report=read(preflight/"manifest.json")
        require(token_report["status"]=="completed" and token_report["passed"]==1035 and
                token_report["failed"]==0 and token_report["candidate_manifest_sha256"]==sha256(candidate/"manifest.json"),
                "candidate token preflight incomplete")
        j.step("baseline",command("run_phase1_qwen35.py","dev","--track","expanded","--language","en",
                                  "--device","cuda:0","--out",baseline))
        b=read_run(baseline)
        require(b["manifest"]["model_source"]=={"kind":"base"},"baseline source mismatch")
        j.step("training-smoke",command("train_phase1_qwen35.py","smoke","--config",j.config,"--out",smoke))
        sm=read(smoke/"manifest.json")
        require(sm["status"]=="completed" and sm["mode"]=="smoke","synthetic smoke incomplete")
        require(sha256(baseline/"pip-freeze.txt")==sha256(smoke/"pip-freeze.txt")==sha256(preflight/"pip-freeze.txt"),
                "baseline and smoke environment mismatch")
        write_json(j.out/"approval-template.json",review_template(candidate,baseline))
        j.finish("awaiting_independent_approval",candidate_manifest_sha256=sha256(candidate/"manifest.json"),
                 baseline_manifest_sha256=sha256(baseline/"manifest.json"),
                 smoke_manifest_sha256=sha256(smoke/"manifest.json"),
                 token_preflight_manifest_sha256=sha256(preflight/"manifest.json"),
                 environment_sha256=sha256(smoke/"pip-freeze.txt"))
    except BaseException as exc:
        j.finish("failed",error=repr(exc))
        raise
    print("Preparation completed. Review the baseline, independently adjudicate every row and audit the private holdout. No pilot training was started.",flush=True)

def prepared_inputs(path,approval):
    p=private_path(path)
    state=read(p/"experiment.json")
    require(state["status"]=="awaiting_independent_approval" and state["mode"]=="prepare",
            "completed preparation required")
    require(state["repo_commit"]==git("rev-parse","HEAD"),
            "source commit changed since preparation; create a fresh preparation")
    candidate,baseline,smoke=(p/x for x in ("candidate","baseline","training-smoke"))
    for key,directory in (("candidate",candidate),("baseline",baseline),("smoke",smoke)):
        require(sha256(directory/"manifest.json")==state[key+"_manifest_sha256"],
                key+" manifest changed")
    preflight=p/"token-preflight"
    require(sha256(preflight/"manifest.json")==state["token_preflight_manifest_sha256"],"token preflight manifest changed")
    token_report=read(preflight/"manifest.json")
    require(token_report["status"]=="completed" and token_report["passed"]==1035 and
            token_report["failed"]==0 and token_report["candidate_manifest_sha256"]==state["candidate_manifest_sha256"],
            "candidate token preflight missing")
    for directory in (baseline,smoke,preflight):
        require(sha256(directory/"pip-freeze.txt")==state["environment_sha256"],
                "prepared environment record changed")
    current=subprocess.check_output([sys.executable,"-m","pip","freeze"])
    require(hashlib.sha256(current).hexdigest()==state["environment_sha256"],
            "current environment differs from preparation")
    read_run(baseline)
    # Verify approval BEFORE starting a child training process. Trainer rechecks.
    approved_rows(candidate,approval,baseline)
    return candidate,baseline

def evaluate(j,training,baseline,log_trackio=True):
    manifest=read(training/"manifest.json")
    candidates=[]
    for name in checkpoint_names(manifest):
        dest=j.out/("dev-"+name)
        j.step("dev-"+name,command("run_phase1_qwen35.py","dev","--track","expanded",
               "--language","en","--device","cuda:0","--training-run",training,
               "--checkpoint",name,"--out",dest))
        candidates.extend(["--candidate",str(dest)])
    comparison=j.out/"comparison.json"
    cmd=command("compare_phase1_results.py","compare","--baseline",baseline,*candidates,
                "--out",comparison)
    if log_trackio: cmd.append("--trackio")
    j.step("comparison",cmd)
    report=read(comparison)
    require(report["status"]=="dev_comparison_only" and len(report["candidates"])==len(candidates)//2,
            "comparison incomplete")
    return {"comparison_sha256":sha256(comparison),"best_by_dev_order":report["best_by_dev_order"]}

def run_pilot(args,env):
    config=Path(args.config).resolve()
    load_config(config)
    approval=private_path(args.approval)
    candidate,baseline=prepared_inputs(args.prepared,approval)
    j=Journal(args.out,"run",env,config)
    try:
        j.state.update(prepared=str(private_path(args.prepared)),approval_sha256=sha256(approval))
        j.flush()
        training=j.out/"training"
        cmd=command("train_phase1_qwen35.py","pilot","--config",j.config,
               "--candidate",candidate,"--approval",approval,"--baseline",baseline,"--out",training)
        if args.resume_from:
            cmd.extend(["--resume-from",str(private_path(args.resume_from))])
        j.step("training",cmd)
        j.finish("completed_dev_review_required",**evaluate(j,training,baseline))
    except BaseException as exc:
        j.finish("failed",error=repr(exc))
        raise

def eval_only(args,env):
    config=Path(args.config).resolve()
    load_config(config)
    training,baseline=private_path(args.training_run),private_path(args.baseline)
    b=read_run(baseline)
    m=read(training/"manifest.json")
    checkpoint_names(m)
    require(m["provenance"]["baseline_manifest_sha256"]==b["manifest_sha256"],
            "wrong approved baseline")
    j=Journal(args.out,"evaluate",env,config)
    try:
        j.finish("completed_dev_review_required",**evaluate(j,training,baseline))
    except BaseException as exc:
        j.finish("failed",error=repr(exc))
        raise

def self_test():
    assert gpu_environment("1",{"CUDA_VISIBLE_DEVICES":"0,1"})["CUDA_VISIBLE_DEVICES"]=="1"
    assert gpu_environment(None,{"CUDA_VISIBLE_DEVICES":"GPU-test"})["CUDA_VISIBLE_DEVICES"]=="GPU-test"
    assert checkpoint_names({"status":"completed","mode":"pilot","saved_checkpoint_files_sha256":
                             {"checkpoint-100":{},"final":{},"checkpoint-9":{}}})==["checkpoint-9","checkpoint-100","final"]
    for callback in (lambda:gpu_environment("2",{"CUDA_VISIBLE_DEVICES":"0,1"}),
                     lambda:gpu_environment(None,{}),
                     lambda:checkpoint_names({"status":"failed","mode":"pilot","saved_checkpoint_files_sha256":{"final":{}}}),
                     lambda:checkpoint_names({"status":"completed","mode":"pilot","saved_checkpoint_files_sha256":{"../bad":{},"final":{}}})):
        try: callback()
        except ValueError: pass
        else: raise AssertionError("invalid allocation or checkpoint accepted")
    # CPU-only subprocess journal check with a real success and failure.
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        config=root/"config.yaml"
        config.write_text("synthetic: true\n",encoding="utf-8")
        j=Journal(root/"run","self-test",{"CUDA_VISIBLE_DEVICES":"0",**os.environ},config)
        j.step("ok",[sys.executable,"-c","print('synthetic')"])
        try: j.step("bad",[sys.executable,"-c","raise SystemExit(7)"])
        except ValueError: pass
        else: raise AssertionError("failed subprocess accepted")
        j.finish("failed")
        state=read(j.out/"experiment.json")
        assert [x["status"] for x in state["stages"]]==["completed","failed"]
        assert state["stages"][1]["returncode"]==7
        assert (j.out/"ok.log").read_text().strip()=="synthetic"
    print("PASS: device allocation, checkpoint order, subprocess failure journal")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["self-test","prepare","run","evaluate"])
    p.add_argument("--config",default=str(DEFAULT_CONFIG))
    p.add_argument("--gpu",help="assigned CUDA device token; omit if exactly one inherited")
    p.add_argument("--out")
    p.add_argument("--prepared")
    p.add_argument("--approval")
    p.add_argument("--training-run")
    p.add_argument("--baseline")
    p.add_argument("--resume-from",help="verified checkpoint from stopped interrupted pilot")
    args=p.parse_args()
    if args.mode=="self-test":
        self_test()
        return
    if not args.out: p.error("--out is required")
    if args.resume_from and args.mode!="run": p.error("--resume-from only supported with run")
    if args.mode=="run" and not (args.prepared and args.approval):
        p.error("run requires --prepared and --approval")
    if args.mode=="evaluate" and not (args.training_run and args.baseline):
        p.error("evaluate requires --training-run and --baseline")
    require(not git("status","--porcelain","--untracked-files=no"),"commit tracked changes first")
    env=gpu_environment(args.gpu,os.environ)
    {"prepare":prepare,"run":run_pilot,"evaluate":eval_only}[args.mode](args,env)

if __name__=="__main__":
    main()
