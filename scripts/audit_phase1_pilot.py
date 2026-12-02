#!/usr/bin/env python3
"""English pilot lexical screening and blinded reverse-inference review.
No output of this tool is a training approval or private holdout certification.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import secrets
import unicodedata

from run_phase1_qwen35 import ROOT, sha256, strict_load, compact, write_json, validate_row, score_input, INVALID
from train_phase1_qwen35 import private_path, require

def digest(x):
    return hashlib.sha256(json.dumps(x,ensure_ascii=False,sort_keys=True,
                                    separators=(",",":"),allow_nan=False).encode()).hexdigest()

def jsonl(path):
    return [strict_load(s) for s in Path(path).read_text(encoding="utf-8").splitlines()]

def save_jsonl(path,rows):
    with Path(path).open("x",encoding="utf-8") as f:
        for row in rows: f.write(compact(row)+"\n")

def norm(s):
    return "".join(c for c in unicodedata.normalize("NFKC",s).casefold()
                   if not c.isspace() and unicodedata.category(c)[0] not in "PS")

def tokens(s):
    return tuple(re.findall(r"[-+]?\d+(?:\.\d+)?|[^\W\d_]+|[%°]",
                           unicodedata.normalize("NFKC",s).casefold()))

def one_edit(a,b):
    if abs(len(a)-len(b))>1: return False
    if len(a)==len(b): return sum(x!=y for x,y in zip(a,b))<=1
    if len(a)>len(b): a,b=b,a
    i=0
    while i<len(a) and a[i]==b[i]: i+=1
    return a[i:]==b[i+1:]

def load_candidate(directory):
    d=private_path(directory)
    m=strict_load((d/"manifest.json").read_text(encoding="utf-8"))
    require(m["status"]=="structural_candidate_only" and m["language"]=="en" and m["tier"]=="pilot",
            "expected English pilot candidate")
    require(set(m["files_sha256"])=={"candidate.jsonl","audit.jsonl"},"unexpected files")
    for f,h in m["files_sha256"].items():
        require(sha256(d/f)==h,"candidate hash mismatch "+f)
    rows=jsonl(d/"candidate.jsonl")
    audit=jsonl(d/"audit.jsonl")
    by_id={r["id"]:r for r in audit}
    require(len(rows)==len(audit)==len(by_id)==len({r["id"] for r in rows})==1035,
            "incomplete pilot")
    for r in rows:
        require(set(r)=={"id","messages","tools","target"},"unexpected row fields")
        validate_row({k:r[k] for k in ("id","messages","tools")})
        a=by_id[r["id"]]
        require(a["language"]=="en" and a["utterance"]==r["messages"][1]["content"]
                and a["tool_calls"]==r["target"]["tool_calls"],"audit mismatch")
        require(score_input(compact(r["target"]),"eos")[0]!=INVALID,"invalid target")
        require(all(c["name"] in {t["function"]["name"] for t in r["tools"]}
                    for c in r["target"]["tool_calls"]),"unavailable target")
    require(sum(bool(r["target"]["tool_calls"]) for r in rows)==828,"positive quota mismatch")
    return rows,by_id,sha256(d/"manifest.json")

def screen(rows,audit):
    text=[r["messages"][1]["content"] for r in rows]
    tok=[tokens(s) for s in text]
    labels=[digest(r["target"]) for r in rows]
    schemas=[digest(r["tools"]) for r in rows]
    positive=[bool(r["target"]["tool_calls"]) for r in rows]
    out=[]
    for i,a in enumerate(rows):
        for j in range(i+1,len(rows)):
            exact=norm(text[i])==norm(text[j])
            # A one-token substitution, insertion or deletion is a review hint,
            # not semantic equivalence. Preserve numbers, polarity and units.
            near=min(len(tok[i]),len(tok[j]))>=4 and one_edit(tok[i],tok[j])
            if not (exact or near): continue
            same_label=labels[i]==labels[j]
            same_schema=schemas[i]==schemas[j]
            cross=positive[i]!=positive[j]
            kind="cross_call_status" if cross else "different_target" if not same_label else "same_target"
            priority="high" if not same_label and same_schema else "review"
            out.append({"a":a["id"],"b":rows[j]["id"],"match":"normalized_exact" if exact else "one_token_edit",
                        "kind":kind,"same_schema":same_schema,"priority":priority,
                        "utterance_a":text[i],"utterance_b":text[j]})
    summary={"status":"lexical_screen_only","rows":len(rows),
             "by_category":dict(Counter(audit[r["id"]]["category"] for r in rows)),
             "by_profile":dict(Counter(audit[r["id"]]["profile"] for r in rows)),
             "positive_tools":len({r["target"]["tool_calls"][0]["name"] for r in rows if r["target"]["tool_calls"]}),
             "normalized_duplicate_rows":len(rows)-len(set(map(norm,text))),
             "flagged_pairs":len(out),"pair_kinds":dict(Counter(x["kind"] for x in out)),
             "high_priority_pairs":sum(x["priority"]=="high" for x in out),
             "semantic_review":"not_run","private_holdout_leakage":"not_run","final_accepted":0}
    return summary,out

def prepare(rows,source,out):
    # Opaque per-export random identifiers: no train/neg prefix, category, style,
    # expected call, family, batch metadata or held-out evaluation data.
    keys=[]
    blinded=[]
    for r in rows:
        rid=secrets.token_hex(16)
        keys.append({"review_id":rid,"id":r["id"],"row_sha256":digest(r)})
        blinded.append({"review_id":rid,"messages":r["messages"],"tools":r["tools"]})
    require(len({k["review_id"] for k in keys})==len(keys),"duplicate review ID")
    secrets.SystemRandom().shuffle(blinded)
    save_jsonl(out/"review-input.jsonl",blinded)
    save_jsonl(out/"private-review-key.jsonl",keys)
    write_json(out/"review-manifest.json",{"status":"pending_independent_reverse_inference",
       "candidate_manifest_sha256":source,"rows":len(rows),
       "files_sha256":{f:sha256(out/f) for f in ("review-input.jsonl","private-review-key.jsonl")},
       "final_accepted":0})

def reconcile(rows,key,outputs):
    gold={r["id"]:r for r in rows}
    mapping={k["review_id"]:k for k in key}
    require(len(mapping)==len(key)==len(rows) and {k["id"] for k in key}==set(gold),
            "key coverage mismatch")
    seen=set()
    report=[]
    for r in outputs:
        require(set(r)=={"review_id","tool_calls","confidence","note"},"unexpected review fields")
        rid=r["review_id"]
        require(rid in mapping and rid not in seen,"unknown or repeated review id")
        require(r["confidence"] in ("clear","uncertain") and isinstance(r["note"],str)
                and r["note"].strip(),"invalid review evidence")
        require(score_input(compact({"tool_calls":r["tool_calls"]}),"eos")[0]!=INVALID,
                "invalid review tool-call format")
        seen.add(rid)
        k=mapping[rid]; target=gold[k["id"]]
        require(digest(target)==k["row_sha256"],"review row changed")
        matched=digest({"tool_calls":r["tool_calls"]})==digest(target["target"])
        report.append({"id":k["id"],"review_id":rid,
                       "status":"uncertain" if r["confidence"]=="uncertain" else "agreement" if matched else "disagreement",
                       "predicted":{"tool_calls":r["tool_calls"]},"expected":target["target"],"note":r["note"]})
    missing=sorted(set(mapping)-seen)
    return {"status":"review_evidence_only","reviewed":len(report),
            "missing":len(missing),"counts":dict(Counter(r["status"] for r in report)),
            "missing_ids":[mapping[k]["id"] for k in missing],"final_accepted":0,"rows":report}

def self_test():
    assert one_edit(("set","fan","to","one"),("set","fan","to","two"))
    assert one_edit(("turn","the","light","on"),("turn","the","light","on","please"))
    assert not one_edit(("turn","the","light","on"),("turn","a","light","off"))
    assert tokens("Set -1.5%")!=tokens("Set 1.5%")
    def row(i,text,calls):
        return {"id":i,"messages":[{"role":"system","content":"s"},{"role":"user","content":text}],
                "tools":[],"target":{"tool_calls":calls}}
    rows=[row("a","Set the fan to one.",[]),row("b","Set the fan to two.",[{"name":"fan","arguments":{"value":2}}])]
    meta={i:{"category":"x","profile":"p"} for i in ("a","b")}
    summary,pairs=screen(rows,meta)
    assert summary["high_priority_pairs"]==1 and pairs[0]["kind"]=="cross_call_status"
    key=[{"review_id":"opaque"+r["id"],"id":r["id"],"row_sha256":digest(r)} for r in rows]
    result=reconcile(rows,key,[{"review_id":"opaquea","tool_calls":[],"confidence":"clear","note":"synthetic"}])
    assert result["counts"]=={"agreement":1} and result["missing"]==1 and result["final_accepted"]==0
    print("PASS: contrast screen, numeric tokens, blind review reconciliation")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["self-test","screen","prepare","reconcile"])
    p.add_argument("--candidate")
    p.add_argument("--review-dir")
    p.add_argument("--responses")
    p.add_argument("--out")
    a=p.parse_args()
    if a.mode=="self-test":
        self_test()
        return
    if not a.candidate: p.error("--candidate required")
    rows,audit,source=load_candidate(a.candidate)
    if a.mode=="reconcile":
        if not (a.review_dir and a.responses and a.out): p.error("review directory, responses and output required")
        d=private_path(a.review_dir); out=private_path(a.out)
        require(not out.exists(),"output exists")
        m=strict_load((d/"review-manifest.json").read_text(encoding="utf-8"))
        require(m["candidate_manifest_sha256"]==source and m["rows"]==len(rows),"candidate mismatch")
        for f,h in m["files_sha256"].items(): require(sha256(d/f)==h,"review file changed")
        report=reconcile(rows,jsonl(d/"private-review-key.jsonl"),jsonl(private_path(a.responses)))
        report["candidate_manifest_sha256"]=source
        write_json(out,report)
        print(compact({k:v for k,v in report.items() if k!="rows"}))
        return
    if not a.out: p.error("--out required")
    out=private_path(a.out)
    out.mkdir(parents=True,exist_ok=False)
    if a.mode=="screen":
        summary,pairs=screen(rows,audit)
        summary["candidate_manifest_sha256"]=source
        write_json(out/"screen-summary.json",summary)
        save_jsonl(out/"flagged-pairs.jsonl",pairs)
        print(compact(summary))
    else:
        prepare(rows,source,out)

if __name__=="__main__":
    main()
