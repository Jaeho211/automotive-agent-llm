#!/usr/bin/env python3
"""Phase 1.6 reference TRL runner. Synthetic smoke or explicitly approved pilot."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from run_phase1_qwen35 import (
    ROOT, MODEL, REVISION, git, strict_load, sha256, write_json, smoke_row, model_files
)
from phase1_sft_tokens import encode
from phase1_resume import receipt, verify, atomic_write
import shutil

def require(ok, message):
    if not ok:
        raise ValueError(message)

def read_json(path):
    return strict_load(Path(path).read_text(encoding="utf-8"))

def private_path(path):
    path = Path(path).resolve()
    require(path != ROOT and ROOT not in path.parents, "private path must be outside repo")
    return path

def approved_rows(directory, approval_path, baseline_dir):
    directory = private_path(directory)
    approval_path = private_path(approval_path)
    baseline_dir = private_path(baseline_dir)
    manifest = read_json(directory / "manifest.json")
    require(manifest["status"] == "structural_candidate_only" and
            manifest["language"] == "en" and manifest["tier"] == "pilot",
            "unexpected candidate manifest")
    require(set(manifest["files_sha256"]) == {"candidate.jsonl", "audit.jsonl"},
            "candidate manifest file set")
    for name, digest in manifest["files_sha256"].items():
        require(sha256(directory / name) == digest, "candidate hash mismatch: " + name)
    require(git("merge-base", "--is-ancestor", manifest["repo_commit"], "HEAD") == "",
            "candidate source must be an ancestor of current commit")
    approval = read_json(approval_path)
    require(approval["candidate_manifest_sha256"] == sha256(directory / "manifest.json"),
            "approval not bound to candidate")
    require(approval["semantic_review"] == "independent_completed" and
            approval["holdout_leakage"] == "passed" and
            isinstance(approval["reviewer"], str) and approval["reviewer"].strip() and
            isinstance(approval["holdout_audit_sha256"], str) and
            len(approval["holdout_audit_sha256"]) == 64,
            "independent review and private holdout audit required")
    baseline = read_json(baseline_dir / "manifest.json")
    require(baseline["status"] == "completed" and baseline["model"] == MODEL and
            baseline["revision"] == REVISION and baseline["language"] == "en" and
            baseline["track"] == "expanded" and baseline["split"] == "dev" and
            baseline["dtype"] == "bfloat16" and baseline.get("model_source")=={"kind":"base"}, "English BF16 baseline required")
    require(baseline["artifact_sha256"]["report.json"] == sha256(baseline_dir / "report.json")
            and approval["baseline_manifest_sha256"] == sha256(baseline_dir / "manifest.json")
            and approval["baseline_review"] == "approved_for_pilot",
            "baseline review or report hash missing")
    rows = [strict_load(x) for x in (directory / "candidate.jsonl").read_text(
        encoding="utf-8").splitlines()]
    audit = [strict_load(x) for x in (directory / "audit.jsonl").read_text(
        encoding="utf-8").splitlines()]
    ids = {r["id"] for r in rows}
    require(len(rows) == len(audit) == len(ids) == 1035 and
            {r["id"] for r in audit} == ids and
            all(r["language"] == "en" for r in audit) and
            sum(len(r["target"]["tool_calls"]) == 1 for r in rows) == 828,
            "English pilot coverage mismatch")
    review = approval["rows"]
    require(len(review) == len(ids) and {r["id"] for r in review} == ids and
            all(r["disposition"] == "accepted" for r in review), "all rows need approval")
    by_id = {r["id"]: r for r in review}
    for r in rows:
        require(by_id[r["id"]]["utterance_sha256"] ==
                hashlib.sha256(r["messages"][1]["content"].encode()).hexdigest(),
                "approved utterance mismatch " + r["id"])
    return rows, {"candidate_manifest_sha256": sha256(directory / "manifest.json"),
                  "approval_sha256": sha256(approval_path),
                  "baseline_manifest_sha256": sha256(baseline_dir / "manifest.json")}

def padded(rows, pad_id):
    width = max(len(r["input_ids"]) for r in rows)
    batch = {k: [] for k in ("input_ids", "attention_mask", "labels")}
    for r in rows:
        n = len(r["input_ids"])
        require(n == len(r["attention_mask"]) == len(r["labels"]) and
                all(a == 1 for a in r["attention_mask"]) and
                all(y in (-100, x) for x,y in zip(r["input_ids"],r["labels"])) and
                any(y != -100 for y in r["labels"]), "invalid token row")
        for k, pad in (("input_ids",pad_id),("attention_mask",0),("labels",-100)):
            batch[k].append(list(r[k]) + [pad]*(width-n))
    return batch

def self_test():
    a={"input_ids":[1,2],"attention_mask":[1,1],"labels":[-100,2]}
    b={"input_ids":[3,4,5],"attention_mask":[1,1,1],"labels":[-100,4,5]}
    out=padded([a,b],0)
    assert out["labels"] == [[-100,2,-100],[-100,4,5]]
    assert out["attention_mask"] == [[1,1,0],[1,1,1]]
    try:
        padded([dict(a,labels=[1,9])],0)
    except ValueError:
        pass
    else:
        raise AssertionError("invalid labels accepted")
    print("PASS: padding and loss-mask preservation")

def run(args):
    import torch
    import yaml
    from datasets import Dataset
    from transformers import AutoTokenizer, AutoModelForImageTextToText, TrainerCallback
    from huggingface_hub import snapshot_download
    from trl import SFTConfig, SFTTrainer
    import trackio
    require(not git("status","--porcelain","--untracked-files=no"), "commit tracked changes first")
    require(torch.cuda.device_count() == 1 and torch.cuda.is_bf16_supported(),
            "expose exactly one BF16 CUDA GPU with CUDA_VISIBLE_DEVICES")
    require(int(os.environ.get("WORLD_SIZE","1")) == 1, "single process only")
    # Avoid inherited remote Trackio settings; local directory is the sole exception.
    require(not any(k.startswith("TRACKIO_") and k != "TRACKIO_DIR" and v
                    for k,v in os.environ.items()), "remove inherited TRACKIO_* settings")
    config = yaml.safe_load(Path(args.config).read_text(encoding="utf-8"))
    m,t,d,tr,e = (config[k] for k in ("model","training","dataset","tracking","evaluation"))
    require(m == {"name":MODEL,"revision":REVISION,"enable_thinking":False,"freeze_vision":True}
            and t["method"]=="full_text_path" and t["precision"]=="bf16"
            and t["max_length"]==16384 and t["packing"] is False
            and t["loss"]=="explicit_assistant_and_eos"
            and d == {"language":"en","tier":"pilot","positive":828,"negative":207}
            and tr["backend"]=="trackio" and tr["external_sync"] is False
            and e["selection_split"]=="dev", "unsupported experiment contract")
    if args.mode=="pilot":
        require(all([args.candidate,args.approval,args.baseline]), "approval inputs required")
        rows, provenance = approved_rows(args.candidate,args.approval,args.baseline)
    else:
        rows=[dict(smoke_row(),target={"tool_calls":[{"name":"read_sample_counter","arguments":{}}]})]
        provenance={"synthetic_only":True}
    require(not args.resume_from or args.mode=="pilot","resume requires approved pilot")
    out=private_path(args.out)
    out.mkdir(parents=True,exist_ok=False)
    seed=int(config["experiment"]["seed"])
    torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)
    manifest={"status":"initializing","mode":args.mode,"repo_commit":git("rev-parse","HEAD"),
              "config":config,"config_sha256":sha256(Path(args.config)),
              "provenance":provenance,"device":torch.cuda.get_device_name(0),
              "parameter_storage":"float32","autocast":"bfloat16"}
    mp=out/"manifest.json"
    write_json(mp,manifest)
    try:
        (out/"pip-freeze.txt").write_text(subprocess.check_output(
            [sys.executable,"-m","pip","freeze"],text=True),encoding="utf-8")
        snapshot=Path(snapshot_download(repo_id=MODEL,revision=REVISION,
                      allow_patterns=["*.json","*.jinja","*.safetensors","*.txt","*.model"])).resolve()
        require(snapshot.name==REVISION,"checkpoint revision mismatch")
        manifest["checkpoint_files_sha256"]={str(p.relative_to(snapshot)):sha256(p)
            for p in sorted(snapshot.rglob("*")) if p.is_file()}
        tokenizer=AutoTokenizer.from_pretrained(snapshot,trust_remote_code=False,local_files_only=True)
        model=AutoModelForImageTextToText.from_pretrained(snapshot,trust_remote_code=False,
                  local_files_only=True,dtype=torch.float32,use_safetensors=True)
        require(model.config.model_type=="qwen3_5","unexpected architecture")
        visual=model.model.visual
        visual.requires_grad_(False)
        frozen=sum(p.numel() for p in visual.parameters())
        require(frozen>0 and not any(p.requires_grad for p in visual.parameters()),"vision freeze failed")
        visual_ids={id(p) for p in visual.parameters()}
        require(all(p.requires_grad == (id(p) not in visual_ids) for p in model.parameters()),
                "unexpected frozen/trainable parameter set")
        manifest["frozen_vision_parameters"]=frozen
        manifest["trainable_parameters"]=sum(p.numel() for p in model.parameters() if p.requires_grad)
        model.config.use_cache=False
        eos=model.generation_config.eos_token_id
        eos=[eos] if isinstance(eos,int) else list(eos or [])
        require(bool(eos),"missing EOS")
        encoded=[encode(r,tokenizer,eos,t["max_length"]) for r in rows]
        require(all(sum(y!=-100 for y in r["labels"])<=256 for r in encoded),
                "target exceeds baseline output budget")
        manifest["chat_template_sha256"]=hashlib.sha256(tokenizer.get_chat_template().encode()).hexdigest()
        manifest["token_counts"]={"max":max(len(r["input_ids"]) for r in encoded),
                                   "supervised":sum(sum(y!=-100 for y in r["labels"]) for r in encoded)}
        identity={"repo_commit":manifest["repo_commit"],"config_sha256":manifest["config_sha256"],
                  "provenance":provenance,"environment_sha256":sha256(out/"pip-freeze.txt"),
                  "base_files":manifest["checkpoint_files_sha256"],
                  "template_sha256":manifest["chat_template_sha256"],
                  "encoded_sha256":hashlib.sha256(json.dumps(encoded,separators=(",",":")).encode()).hexdigest()}
        manifest["resume_identity"]=identity
        resume_path=None
        if args.resume_from:
            source=private_path(args.resume_from)
            original=read_json(source.parent.parent/"manifest.json")
            require(original["status"] in ("failed","training") and original["mode"]=="pilot",
                    "resume only from an interrupted pilot; stop old process first")
            r=verify(source,identity)
            require(original["resume_identity"]==identity,"original training identity mismatch")
            # Preserve all verified earlier epoch checkpoints in the new run.
            (out/"checkpoints").mkdir()
            (out/"resume-receipts").mkdir()
            for rec in sorted((source.parent.parent/"resume-receipts").glob("checkpoint-*.json")):
                old=source.parent/rec.stem
                if not old.name.split("-")[-1].isdigit() or int(old.name.split("-")[-1])>r["global_step"]:
                    continue
                verify(old,identity,allow_finished=True)
                new=out/"checkpoints"/old.name
                shutil.copytree(old,new)
                shutil.copy2(rec,out/"resume-receipts"/rec.name)
                verify(new,identity,allow_finished=True)
            resume_path=out/"checkpoints"/source.name
            require(resume_path.is_dir(),"selected checkpoint was not copied")
            manifest["resumed_from"]={"path":str(source),"global_step":r["global_step"]}
        dataset=Dataset.from_list(encoded)
        pad=tokenizer.pad_token_id if tokenizer.pad_token_id is not None else eos[0]
        def collate(features):
            return {k:torch.tensor(v,dtype=torch.long) for k,v in padded(features,pad).items()}
        class LocalTracking(TrainerCallback):
            def on_train_begin(self,args,state,control,**kwargs):
                trackio.init(project=tr["project"],name=config["experiment"]["name"]+"-"+out.parent.name+"-"+out.name,
                             config=config)
            def on_log(self,args,state,control,logs=None,**kwargs):
                clean={k:v for k,v in (logs or {}).items()
                       if type(v) in (int,float) and math.isfinite(v)}
                trackio.log(clean,step=state.global_step)
            def on_train_end(self,args,state,control,**kwargs):
                trackio.finish()
        class ResumeReceipt(TrainerCallback):
            def on_save(self,args,state,control,**kwargs):
                path=Path(args.output_dir)/("checkpoint-"+str(state.global_step))
                receipt(path,state.global_step,identity)
        settings=SFTConfig(output_dir=str(out/"checkpoints"),bf16=True,fp16=False,
             per_device_train_batch_size=t["per_device_train_batch_size"],
             gradient_accumulation_steps=1 if args.mode=="smoke" else t["gradient_accumulation_steps"],
             learning_rate=t["learning_rate"],num_train_epochs=t["epochs"],
             max_steps=1 if args.mode=="smoke" else -1,optim=t["optimizer"],
             lr_scheduler_type=t["lr_scheduler"],warmup_ratio=t["warmup_ratio"],
             max_length=t["max_length"],packing=False,assistant_only_loss=False,
             completion_only_loss=False,dataset_kwargs={"skip_prepare_dataset":True},
             remove_unused_columns=False,gradient_checkpointing=True,
             logging_steps=1,save_strategy="epoch",save_only_model=False,report_to="none",push_to_hub=False,
             seed=seed,data_seed=seed)
        trainer=SFTTrainer(model=model,args=settings,train_dataset=dataset,
                           processing_class=tokenizer,data_collator=collate,
                           callbacks=[LocalTracking(),ResumeReceipt()])
        require(len(trainer.train_dataset)==len(encoded),"trainer changed row count")
        for i, expected in enumerate(encoded):
            require(trainer.train_dataset[i]==expected,"trainer changed tokens or labels")
        require(trainer.data_collator is collate,"trainer replaced collator")
        manifest["status"]="training"
        write_json(mp,manifest)
        result=trainer.train(resume_from_checkpoint=str(resume_path) if resume_path else None)
        require(math.isfinite(result.training_loss),"nonfinite training loss")
        trainer.save_model(str(out/"final"))
        tokenizer.save_pretrained(out/"final")
        saved = {"final": model_files(out/"final")}
        for path in sorted((out/"checkpoints").glob("checkpoint-*")):
            if path.is_dir() and path.name.split("-")[-1].isdigit():
                saved[path.name] = model_files(path)
        require(all(any(k.endswith(".safetensors") for k in files)
                    for files in saved.values()), "missing saved checkpoint weights")
        manifest["saved_checkpoint_files_sha256"]=saved
        manifest["status"]="completed"
        manifest["train_metrics"]=result.metrics
        write_json(mp,manifest)
    except BaseException as exc:
        manifest["status"]="failed"
        manifest["error"]=repr(exc)
        write_json(mp,manifest)
        raise

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["self-test","smoke","pilot"])
    p.add_argument("--config",default=str(ROOT/"training/phase1.6/configs/pilot.yaml"))
    p.add_argument("--out")
    p.add_argument("--candidate")
    p.add_argument("--approval")
    p.add_argument("--baseline")
    p.add_argument("--resume-from",help="verified local checkpoint from stopped interrupted run")
    args=p.parse_args()
    if args.mode=="self-test":
        self_test()
    else:
        if not args.out:
            p.error("--out required")
        run(args)

if __name__=="__main__":
    main()
