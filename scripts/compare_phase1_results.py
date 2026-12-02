#!/usr/bin/env python3
"""Compare completed, paired English dev evaluations. No final-test selection."""
import argparse
import math
import os
from pathlib import Path
from run_phase1_qwen35 import ROOT, strict_load, sha256, write_json

METRICS = ("exact_match","positive_exact_match","tool_selection_accuracy",
           "argument_accuracy_given_correct_tool","no_call_recall",
           "false_rejection_rate","format_validity","schema_validity",
           "unknown_call_rate","known_unavailable_call_rate","negative_call_rate")
MATCH_FIELDS = ("model","revision","track","language","split","dtype","generation_config",
                "chat_template_sha256","prompts_sha256","evaluation_contract_sha256",
                "max_new_tokens","enable_thinking","prompt_contract","context_limit")

def require(ok,msg):
    if not ok:
        raise ValueError(msg)

def read(path):
    return strict_load(path.read_text(encoding="utf-8"))

def outside(path):
    p=Path(path).resolve()
    require(p!=ROOT and ROOT not in p.parents,"private paths must remain outside repo")
    return p

def read_run(path):
    path=outside(path)
    m=read(path/"manifest.json")
    require(m["status"]=="completed" and m["split"]=="dev" and m["language"]=="en",
            "completed English dev run required")
    for name in ("report.json","raw.jsonl","responses.jsonl","timing-summary.json"):
        require(sha256(path/name)==m["artifact_sha256"][name],"artifact hash mismatch "+name)
    require(sha256(path/"prompts.jsonl")==m["prompts_sha256"],"prompts hash mismatch")
    report=read(path/"report.json")
    raw=[strict_load(s) for s in (path/"raw.jsonl").read_text(encoding="utf-8").splitlines()]
    require(report["phase"]=="dev" and report["track"]==m["track"] and report["language"]=="en",
            "report scope mismatch")
    detail=report["detail"]
    ids={r["id"] for r in detail}
    require(len(ids)==len(detail)==len(raw)==m["n"]==report["overall"]["n"]
            and {r["id"] for r in raw}==ids, "incomplete or duplicate paired rows")
    return {"manifest":m,"report":report,"raw":raw,"manifest_sha256":sha256(path/"manifest.json"),
            "path":str(path)}

def rates(a,b,keys):
    return {k:{"base":a[k],"sft":b[k],"delta_pp":None if a[k] is None or b[k] is None
               else 100*(b[k]-a[k])} for k in keys}

def compare(base, candidate):
    a,b=base["manifest"],candidate["manifest"]
    require(a["model_source"]=={"kind":"base"} and b["model_source"]["kind"]=="sft",
            "expected base and trained checkpoint")
    require(b["model_source"]["approved_baseline_manifest_sha256"]==base["manifest_sha256"],
            "checkpoint belongs to a different approved baseline")
    require(all(a[k]==b[k] for k in MATCH_FIELDS),"evaluation protocol mismatch")
    ra,rb=base["report"],candidate["report"]
    da,db=({r["id"]:r for r in x["detail"]} for x in (ra,rb))
    require(da.keys()==db.keys(),"case coverage mismatch")
    pa,pb=({r["id"]:(r["prompt_sha256"],r["prompt_tokens"]) for r in x["raw"]}
           for x in (base,candidate))
    require(pa==pb and pa.keys()==da.keys(),"rendered prompt or token mismatch")
    counts={"both_correct":0,"both_wrong":0,"improved":0,"regressed":0}
    improved,regressed=[],[]
    for i,x in da.items():
        y=db[i]
        require(all(x[k]==y[k] for k in ("positive","target","partition","category","profile","candidate_count")),
                "case metadata mismatch")
        key="both_correct" if x["exact"] and y["exact"] else "regressed" if x["exact"] else "improved" if y["exact"] else "both_wrong"
        counts[key]+=1
        if key=="improved": improved.append(i)
        if key=="regressed": regressed.append(i)
    groups={}
    for name in ("by_category","by_positive_partition","by_domain","by_tool"):
        require(ra[name].keys()==rb[name].keys(),"group coverage mismatch "+name)
        groups[name]={k:{"n":ra[name][k]["n"],"metrics":rates(ra[name][k],rb[name][k],METRICS)}
                      for k in ra[name]}
    return {"checkpoint":b["model_source"]["checkpoint"],"run":candidate["path"],
            "training_manifest_sha256":b["model_source"]["training_manifest_sha256"],
            "n":len(da),"overall":rates(ra["overall"],rb["overall"],METRICS),
            "macro_positive_tool_exact_match":rates(ra,rb,["macro_positive_tool_exact_match"])["macro_positive_tool_exact_match"],
            "paired_counts":counts,"improved_ids":improved,"regressed_ids":regressed,
            "groups":groups}

def rank_key(r):
    # Provisional deterministic dev ordering, not a safety gate or final approval.
    values=[r["macro_positive_tool_exact_match"]["sft"],
            r["overall"]["no_call_recall"]["sft"],r["overall"]["exact_match"]["sft"],
            r["overall"]["format_validity"]["sft"]]
    require(all(type(x) in (int,float) and math.isfinite(x) for x in values),"missing ranking metric")
    return tuple(-x for x in values)+(r["checkpoint"],r["run"])

def self_test():
    a={k:0.5 for k in METRICS}
    b=dict(a,exact_match=0.75,argument_accuracy_given_correct_tool=None)
    assert rates(a,b,METRICS)["exact_match"]["delta_pp"]==25
    assert rates(a,b,METRICS)["argument_accuracy_given_correct_tool"]["delta_pp"] is None
    m={k:"same" for k in MATCH_FIELDS}
    m.update(model_source={"kind":"base"})
    row={"id":"x","positive":True,"target":"a","partition":"seen","category":"positive",
         "profile":"p","candidate_count":1,"exact":False}
    report={"detail":[row],"overall":dict(a,n=1),"macro_positive_tool_exact_match":0.5}
    for k in ("by_category","by_positive_partition","by_domain","by_tool"):
        report[k]={"x":dict(a,n=1)}
    raw=[{"id":"x","prompt_sha256":"p","prompt_tokens":5}]
    base={"manifest":m,"report":report,"raw":raw,"manifest_sha256":"hash","path":"base"}
    candidate={"manifest":dict(m,model_source={"kind":"sft","checkpoint":"final",
                "training_manifest_sha256":"train","approved_baseline_manifest_sha256":"hash"}),
               "report":dict(report,detail=[dict(row,exact=True)],overall=dict(b,n=1)),
               "raw":raw,"path":"candidate"}
    out=compare(base,candidate)
    assert out["paired_counts"]["improved"]==1 and out["improved_ids"]==["x"]
    rank_key(out)
    for changed in (dict(candidate,raw=[dict(raw[0],prompt_tokens=6)]),
                    dict(candidate,manifest=dict(candidate["manifest"],track="other"))):
        try: compare(base,changed)
        except ValueError: pass
        else: raise AssertionError("mismatch accepted")
    print("PASS: paired deltas, ranking, null metrics and mismatch rejection")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["self-test","compare"])
    p.add_argument("--baseline")
    p.add_argument("--candidate",action="append",default=[])
    p.add_argument("--out")
    p.add_argument("--trackio",action="store_true",help="log aggregate metrics locally")
    args=p.parse_args()
    if args.mode=="self-test":
        self_test()
        return
    if not (args.baseline and args.candidate and args.out): p.error("comparison inputs required")
    base=read_run(args.baseline)
    results=[compare(base,read_run(x)) for x in args.candidate]
    require(len({r["run"] for r in results})==len(results),"duplicate candidate run")
    results.sort(key=rank_key)
    output=outside(args.out)
    require(not output.exists(),"output exists")
    output.parent.mkdir(parents=True,exist_ok=True)
    write_json(output,{"status":"dev_comparison_only","selection":"provisional_dev_ranking",
        "baseline_manifest_sha256":base["manifest_sha256"],"best_by_dev_order":results[0]["run"],
        "ranking_order":["macro_positive_tool_exact_match","no_call_recall","exact_match","format_validity"],
        "candidates":results})
    if args.trackio:
        require(not any(k.startswith("TRACKIO_") and k!="TRACKIO_DIR" and v
                    for k,v in os.environ.items()),"remove inherited TRACKIO_* settings")
        import trackio
        for r in results:
            trackio.init(project="automotive-agent-llm",name="dev-"+Path(r["run"]).parent.name+"-"+Path(r["run"]).name)
            try:
                log={}
                for k,v in dict(r["overall"],macro_positive_tool_exact_match=r["macro_positive_tool_exact_match"]).items():
                    for stat in ("base","sft","delta_pp"):
                        if v[stat] is not None: log["dev/"+k+"/"+stat]=v[stat]
                trackio.log(log)
            finally:
                trackio.finish()
    print(str(output))

if __name__=="__main__":
    main()
