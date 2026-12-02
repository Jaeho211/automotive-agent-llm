#!/usr/bin/env python3
"""CPU-only preflight of every candidate using the actual pinned Qwen tokenizer."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from collections import Counter
from run_phase1_qwen35 import ROOT, MODEL, REVISION, git, sha256, write_json
from train_phase1_qwen35 import require, private_path
from audit_phase1_pilot import load_candidate
from phase1_sft_tokens import encode

def summary(lengths):
    require(bool(lengths),"no encoded rows")
    ordered=sorted(lengths)
    def quantile(q): return ordered[int((len(ordered)-1)*q)]
    return {"min":ordered[0],"p50":quantile(.5),"p95":quantile(.95),"max":ordered[-1]}

def inspect_rows(rows,tokenizer,eos_ids):
    errors=[]
    stats={"prompt":[],"supervised":[],"total":[]}
    for row in rows:
        try:
            encoded=encode(row,tokenizer,eos_ids,16384)
            ids=encoded["input_ids"]
            labels=encoded["labels"]
            target=sum(x!=-100 for x in labels)
            require(0<target<=256 and labels==[-100]*(len(ids)-target)+ids[-target:],
                    "assistant-only label contract or target budget mismatch")
            require(ids[-1] in eos_ids,"missing supervised EOS")
            stats["prompt"].append(len(ids)-target)
            stats["supervised"].append(target)
            stats["total"].append(len(ids))
        except Exception as exc:
            errors.append({"id":row["id"],"error":str(exc)})
    return {"rows":len(rows),"passed":len(rows)-len(errors),"failed":len(errors),
            "lengths":{k:summary(v) for k,v in stats.items() if v},"errors":errors}

def self_test():
    assert summary([10,1,8])=={"min":1,"p50":8,"p95":8,"max":10}
    from phase1_sft_tokens import self_test as token_test
    token_test()
    print("PASS: token preflight summary")

def run(args):
    from transformers import AutoTokenizer, AutoConfig, GenerationConfig
    from huggingface_hub import snapshot_download
    require(not git("status","--porcelain","--untracked-files=no"),"commit tracked changes first")
    rows,_,source=load_candidate(args.candidate)
    dest=private_path(args.out)
    dest.mkdir(parents=True,exist_ok=False)
    report={"status":"initializing","repo_commit":git("rev-parse","HEAD"),
            "candidate_manifest_sha256":source,"model":MODEL,"revision":REVISION,
            "context_limit":16384,"max_new_tokens":256}
    path=dest/"manifest.json"
    write_json(path,report)
    try:
        snapshot=Path(snapshot_download(repo_id=MODEL,revision=REVISION,
            allow_patterns=["*.json","*.jinja","*.txt","*.model"],
            local_files_only=args.local_files_only)).resolve()
        require(snapshot.name==REVISION,"unexpected revision")
        tokenizer=AutoTokenizer.from_pretrained(snapshot,trust_remote_code=False,local_files_only=True)
        config=AutoConfig.from_pretrained(snapshot,trust_remote_code=False,local_files_only=True)
        require(config.model_type=="qwen3_5" and config.text_config.max_position_embeddings>=16384,
                "unexpected architecture or context")
        generation=GenerationConfig.from_pretrained(snapshot,local_files_only=True)
        eos=generation.eos_token_id
        if eos is None: eos=tokenizer.eos_token_id
        eos=[eos] if isinstance(eos,int) else list(eos or [])
        require(bool(eos) and all(type(x) is int for x in eos),"missing EOS")
        require("enable_thinking" in tokenizer.get_chat_template(),"missing non-thinking template switch")
        report["template_sha256"]=hashlib.sha256(tokenizer.get_chat_template().encode()).hexdigest()
        report["eos_ids"]=eos
        report["tokenizer_files_sha256"]={str(p.relative_to(snapshot)):sha256(p)
            for p in sorted(snapshot.rglob("*")) if p.is_file() and p.suffix in (".json",".jinja",".txt",".model")}
        env=subprocess.check_output([sys.executable,"-m","pip","freeze"])
        (dest/"pip-freeze.txt").write_bytes(env)
        report["environment_sha256"]=hashlib.sha256(env).hexdigest()
        report.update(inspect_rows(rows,tokenizer,eos))
        require(report["passed"]==1035 and report["failed"]==0,"candidate token preflight failed")
        report["status"]="completed"
        write_json(path,report)
        print(json.dumps(report["lengths"],indent=2))
    except BaseException as exc:
        report["status"]="failed"
        report["error"]=repr(exc)
        write_json(path,report)
        raise

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["self-test","run"])
    p.add_argument("--candidate")
    p.add_argument("--out")
    p.add_argument("--local-files-only",action="store_true")
    a=p.parse_args()
    if a.mode=="self-test": self_test();return
    if not(a.candidate and a.out): p.error("--candidate and --out required")
    run(a)

if __name__=="__main__":
    main()
