#!/usr/bin/env python3
"""Separate, paired English IFEval regression using the official lm-eval task."""
import argparse
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from run_phase1_qwen35 import (ROOT, MODEL, REVISION, git, sha256, strict_load,
                              write_json, model_files, local_checkpoint)
from train_phase1_qwen35 import require, private_path

N=541
CONTEXT=16384
GEN=2048
KEYS=("prompt_level_strict_acc","inst_level_strict_acc",
      "prompt_level_loose_acc","inst_level_loose_acc")
GEN_KWARGS={"do_sample":False,"temperature":0.0,"max_gen_toks":GEN}
PROTOCOL={"task":"ifeval","fewshot":0,"dtype":"bfloat16","backend":"hf",
          "context":CONTEXT,"max_gen_toks":GEN,"enable_thinking":False,
          "batch_size":1,"seed":42,"apply_chat_template":True,
          "generation":GEN_KWARGS,"system_instruction":None}

def digest(obj):
    return hashlib.sha256(json.dumps(obj,ensure_ascii=False,sort_keys=True,
                                    separators=(",",":"),allow_nan=False).encode()).hexdigest()

def metrics(results):
    raw=results["results"]["ifeval"]
    out={}
    for key in KEYS:
        v=raw[key+",none"]
        require(type(v) in (int,float) and math.isfinite(v) and 0<=v<=1,
                "invalid metric "+key)
        out[key]=v
    out["strict_mean"]=(out[KEYS[0]]+out[KEYS[1]])/2
    return out

def sample_identity(samples,expected):
    ids={}
    for s in samples:
        i=s["doc_id"]
        require(type(i) is int and i not in ids,"duplicate or invalid document id")
        ids[i]=digest(s["doc"])
    require(len(ids)==expected,"IFEval coverage mismatch")
    return digest(sorted(ids.items()))

def paired(a,b):
    require(a["status"]==b["status"]=="completed" and a["n"]==b["n"]==N,
            "full completed 541-case runs required")
    require(a["model_source"]=={"kind":"base"} and b["model_source"]["kind"]=="sft",
            "expected base and SFT run")
    for key in ("model","revision","protocol","repo_commit","runner_sha256",
                "environment_sha256","lm_eval_version","task_files_sha256",
                "template_sha256","sample_identity_sha256","request_identity_sha256"):
        require(a[key]==b[key],"IFEval comparison mismatch: "+key)
    require(set(a["metrics"])==set(b["metrics"])==set(KEYS)|{"strict_mean"},
            "metric coverage mismatch")
    return {k:{"base":a["metrics"][k],"sft":b["metrics"][k],
               "delta_pp":100*(b["metrics"][k]-a["metrics"][k])}
            for k in (*KEYS,"strict_mean")}

def self_test():
    raw={"results":{"ifeval":{k+",none":0.5 for k in KEYS}}}
    m=metrics(raw)
    assert m["strict_mean"]==0.5
    d=[{"doc_id":1,"doc":{"prompt":"a"}},{"doc_id":0,"doc":{"prompt":"b"}}]
    assert sample_identity(d,2)==sample_identity(d[::-1],2)
    try: sample_identity([d[0],d[0]],2)
    except ValueError: pass
    else: raise AssertionError("duplicate accepted")
    a={k:"same" for k in ("model","revision","protocol","repo_commit","runner_sha256",
                          "environment_sha256","lm_eval_version","task_files_sha256",
                          "template_sha256","sample_identity_sha256","request_identity_sha256")}
    a.update(status="completed",n=N,model_source={"kind":"base"},metrics=m)
    b=dict(a,model_source={"kind":"sft"},metrics=dict(m,strict_mean=0.25))
    assert paired(a,b)["strict_mean"]["delta_pp"]==-25
    for other in (dict(b,n=8),dict(b,request_identity_sha256="different")):
        try: paired(a,other)
        except ValueError: pass
        else: raise AssertionError("unpaired run accepted")
    print("PASS: IFEval metrics, sample identity and regression comparison")

def run(args):
    import torch
    import lm_eval
    from lm_eval.models.huggingface import HFLM
    from transformers import AutoTokenizer, AutoModelForImageTextToText, GenerationConfig
    from huggingface_hub import snapshot_download
    require(not git("status","--porcelain","--untracked-files=no"),"commit tracked changes first")
    require(torch.cuda.device_count()==1 and torch.cuda.is_bf16_supported(),
            "expose exactly one BF16 GPU using CUDA_VISIBLE_DEVICES")
    require(int(os.environ.get("WORLD_SIZE","1"))==1,"single process only")
    out=private_path(args.out)
    out.mkdir(parents=True,exist_ok=False)
    m={"status":"initializing","model":MODEL,"revision":REVISION,"protocol":PROTOCOL,
       "repo_commit":git("rev-parse","HEAD"),"runner_sha256":sha256(Path(__file__)),
       "lm_eval_version":importlib.metadata.version("lm_eval"),"device":torch.cuda.get_device_name(0)}
    mp=out/"manifest.json"
    write_json(mp,m)
    try:
        torch.manual_seed(42)
        torch.cuda.manual_seed_all(42)
        env=subprocess.check_output([sys.executable,"-m","pip","freeze"])
        (out/"pip-freeze.txt").write_bytes(env)
        m["environment_sha256"]=hashlib.sha256(env).hexdigest()
        if args.training_run:
            path,source=local_checkpoint(args.training_run,args.checkpoint)
        else:
            path=Path(snapshot_download(repo_id=MODEL,revision=REVISION,
                allow_patterns=["*.json","*.jinja","*.safetensors","*.txt","*.model"])).resolve()
            require(path.name==REVISION,"wrong base snapshot")
            source={"kind":"base"}
        m["model_source"]=source
        m["model_files_sha256"]=model_files(path)
        tokenizer=AutoTokenizer.from_pretrained(path,trust_remote_code=False,local_files_only=True)
        model=AutoModelForImageTextToText.from_pretrained(path,trust_remote_code=False,
                     local_files_only=True,dtype=torch.bfloat16,use_safetensors=True).eval().to("cuda:0")
        require(model.config.model_type=="qwen3_5","unexpected architecture")
        require(int(model.config.text_config.max_position_embeddings)>=CONTEXT,"model context insufficient")
        template=tokenizer.get_chat_template()
        require("enable_thinking" in template,"non-thinking switch unavailable")
        m["template_sha256"]=hashlib.sha256(template.encode()).hexdigest()
        task_dir=Path(lm_eval.__file__).resolve().parent/"tasks"/"ifeval"
        m["task_files_sha256"]={str(p.relative_to(task_dir)):sha256(p)
            for p in sorted(task_dir.rglob("*")) if p.is_file() and p.suffix in (".py",".yaml",".yml")}
        require(bool(m["task_files_sha256"]),"IFEval task source unavailable")
        eos=model.generation_config.eos_token_id
        require(eos is not None,"missing EOS")
        model.generation_config=GenerationConfig(do_sample=False,num_beams=1,
            eos_token_id=eos,pad_token_id=tokenizer.pad_token_id if tokenizer.pad_token_id is not None
            else eos if isinstance(eos,int) else eos[0],bos_token_id=tokenizer.bos_token_id,use_cache=True)
        requests_seen=[]
        prompt_lengths=[]
        class CheckedHFLM(HFLM):
            def generate_until(self,requests,**kwargs):
                for r in requests:
                    text,gen=r.args
                    budget=gen.get("max_gen_toks",GEN)
                    require(budget==GEN and gen.get("do_sample",False) is False,
                            "unexpected generation settings")
                    n=len(self.tok_encode(text))
                    require(n+GEN<=CONTEXT,"IFEval prompt would be truncated")
                    requests_seen.append(digest([text,gen]))
                    prompt_lengths.append(n)
                return super().generate_until(requests,**kwargs)
        lm=CheckedHFLM(pretrained=model,tokenizer=tokenizer,backend="causal",batch_size=1,
                      max_length=CONTEXT,max_gen_toks=GEN,truncation=False,
                      enable_thinking=False,trust_remote_code=False,add_bos_token=False)
        probe=[{"role":"user","content":"Synthetic instruction: say hello."}]
        expected=tokenizer.apply_chat_template(probe,tokenize=False,
                                               add_generation_prompt=True,enable_thinking=False)
        alternative=tokenizer.apply_chat_template(probe,tokenize=False,
                                                  add_generation_prompt=True,enable_thinking=True)
        require(expected!=alternative and lm.apply_chat_template(probe)==expected,
                "lm-eval chat rendering does not match non-thinking template")
        m["status"]="running"
        write_json(mp,m)
        results=lm_eval.simple_evaluate(model=lm,tasks=["ifeval"],num_fewshot=0,
            batch_size=1,apply_chat_template=True,gen_kwargs=GEN_KWARGS,
            log_samples=True,limit=8 if args.smoke else None,
            random_seed=42,numpy_random_seed=42,torch_random_seed=42,fewshot_random_seed=42)
        n=8 if args.smoke else N
        samples=results["samples"]["ifeval"]
        m["sample_identity_sha256"]=sample_identity(samples,n)
        require(len(requests_seen)==n,"missing or repeated generation requests")
        m["request_identity_sha256"]=digest(sorted(requests_seen))
        m["prompt_tokens_max"]=max(prompt_lengths)
        m["metrics"]=metrics(results)
        m["n"]=n
        # Samples contain public benchmark text and model output; keep locally only.
        (out/"lm-eval-results.json").write_text(json.dumps(results,ensure_ascii=False,
            indent=2,default=str)+"\n",encoding="utf-8")
        m["results_sha256"]=sha256(out/"lm-eval-results.json")
        m["status"]="smoke_completed" if args.smoke else "completed"
        write_json(mp,m)
        print(json.dumps(m["metrics"],indent=2))
    except BaseException as exc:
        m["status"]="failed"
        m["error"]=repr(exc)
        write_json(mp,m)
        raise

def load_run(path):
    path=private_path(path)
    m=strict_load((path/"manifest.json").read_text(encoding="utf-8"))
    require(sha256(path/"lm-eval-results.json")==m["results_sha256"],"results hash mismatch")
    require(sha256(path/"pip-freeze.txt")==m["environment_sha256"],"environment hash mismatch")
    r=strict_load((path/"lm-eval-results.json").read_text(encoding="utf-8"))
    require(metrics(r)==m["metrics"] and sample_identity(r["samples"]["ifeval"],m["n"])==
            m["sample_identity_sha256"],"results manifest mismatch")
    return m

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["self-test","run","compare"])
    p.add_argument("--training-run")
    p.add_argument("--checkpoint",default="final")
    p.add_argument("--smoke",action="store_true")
    p.add_argument("--baseline")
    p.add_argument("--candidate")
    p.add_argument("--out")
    p.add_argument("--trackio",action="store_true")
    args=p.parse_args()
    if args.mode=="self-test":
        self_test()
        return
    if not args.out: p.error("--out required")
    if args.mode=="run":
        if not args.training_run and args.checkpoint!="final": p.error("checkpoint requires training-run")
        run(args)
        return
    if not (args.baseline and args.candidate): p.error("comparison requires baseline and candidate")
    a,b=load_run(args.baseline),load_run(args.candidate)
    report={"status":"diagnostic_only","n":N,"metrics":paired(a,b),
            "baseline":str(private_path(args.baseline)),"candidate":str(private_path(args.candidate))}
    dest=private_path(args.out)
    require(not dest.exists(),"comparison exists")
    dest.parent.mkdir(parents=True,exist_ok=True)
    write_json(dest,report)
    if args.trackio:
        require(not any(k.startswith("TRACKIO_") and k!="TRACKIO_DIR" and v
                        for k,v in os.environ.items()),"remove inherited TRACKIO_* settings")
        import trackio
        trackio.init(project="automotive-agent-llm",name="ifeval-"+Path(args.candidate).name)
        try:
            trackio.log({"ifeval/"+k+"/"+stat:v for k,row in report["metrics"].items()
                         for stat,v in row.items()})
        finally: trackio.finish()
    print(json.dumps(report["metrics"],indent=2))

if __name__=="__main__":
    main()
