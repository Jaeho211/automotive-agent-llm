#!/usr/bin/env python3
"""Validate provisional English positive review coverage and first-batch inferred labels."""
import sys
from pathlib import Path
from collections import Counter
from run_phase1_qwen35 import ROOT, strict_load
from audit_phase1_pilot import load_candidate

def require(ok, message):
    if not ok:
        raise ValueError(message)

def main():
    rows, audit, _ = load_candidate(sys.argv[1])
    positive = {r["id"]:r for r in rows if r["target"]["tool_calls"]}
    revision_path = ROOT / "training/phase1.5/quality/english-positive-revisions-v1.json"
    revision_rows = strict_load(revision_path.read_text(encoding="utf-8"))["rows"]
    revised = {r["request_id"]:r for r in revision_rows}
    require(len(revised)==len(revision_rows)==13,"invalid revision coverage")
    seen = {}
    inferred = 0
    for v in range(1,5):
        p = ROOT / ("training/phase1.5/quality/english-positive-review-partial-v"+str(v)+".json")
        ledger = strict_load(p.read_text(encoding="utf-8"))
        for r in ledger["rows"]:
            i = r["request_id"]
            require(i in positive and i not in seen, "invalid or duplicate review ID "+i)
            require(r["disposition"] in ("retain_provisional","rewrite_recommended")
                    and r["final_accepted"] is False, "invalid provisional disposition "+i)
            current = positive[i]["messages"][1]["content"]
            if i in revised:
                rev = revised[i]
                require(r["disposition"]=="rewrite_recommended" and r["reason_code"]==rev["reason_code"]
                        and current==rev["utterance"],"revision mismatch "+i)
                original = rev["original_utterance"]
            else:
                require(r["disposition"]!="rewrite_recommended","missing revision "+i)
                original = current
            if "utterance" in r:
                require(r["utterance"] == original, "original utterance mismatch "+i)
            if "batch_id" in r:
                require(r["batch_id"] == audit[i]["batch_id"], "batch mismatch "+i)
            if "expected_tool_calls" in r:
                require(r["batch_id"] == "positive-0001"
                        and r["expected_tool_calls"] == positive[i]["target"]["tool_calls"],
                        "initial batch replay label mismatch "+i)
                inferred += 1
            seen[i] = r["disposition"]
    require(set(seen)==set(positive) and len(seen)==828, "incomplete positive coverage")
    counts=Counter(seen.values())
    require(inferred==16 and counts=={"retain_provisional":815,"rewrite_recommended":13},
            "unexpected provisional totals")
    print("English positive review coverage: 828/828; initial 16 replay matches; "
          "815 unchanged, 13 provisional revisions applied; final accepted 0")
if __name__=="__main__":
    main()
