#!/usr/bin/env python3
"""Run a separately configured OpenAI-compatible reviewer; no native tool calls."""
import argparse
import concurrent.futures
import json
import os
import pathlib
import urllib.request

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--prompts", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--model", required=True)
    p.add_argument("--base-url", required=True)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--timeout", type=float, default=120)
    p.add_argument("--max-tokens", type=int, default=1024)
    a = p.parse_args()
    if not 1 <= a.workers <= 32:
        p.error("workers must be 1..32")
    rows = [json.loads(s) for s in pathlib.Path(a.prompts).read_text(encoding="utf-8").splitlines()]
    ids = [r["id"] for r in rows]
    if len(rows) != 1035 or len(set(ids)) != 1035:
        raise ValueError("expected 1035 unique blind prompts")
    output = pathlib.Path(a.output)
    meta = pathlib.Path(str(output) + ".manifest.json")
    if output.exists() or meta.exists():
        raise FileExistsError(output)
    key = os.environ.get("BLIND_TEACHER_API_KEY")
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    def run(r):
        if set(r) != {"id", "messages", "tools"}:
            raise ValueError("unexpected reviewer fields")
        msgs = [dict(m) for m in r["messages"]]
        msgs[0]["content"] += "\nAvailable tool schemas:\n" + json.dumps(r["tools"], ensure_ascii=False, separators=(",", ":"))
        payload = {"model": a.model, "messages": msgs, "temperature": 0, "max_tokens": a.max_tokens}
        req = urllib.request.Request(a.base_url.rstrip("/") + "/chat/completions", data=json.dumps(payload).encode(), headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=a.timeout) as resp:
            x = json.load(resp)
        content = x["choices"][0]["message"]["content"]
        if not isinstance(content, str):
            raise ValueError("missing textual response")
        return {"id": r["id"], "response": content}
    with output.open("x", encoding="utf-8") as out:
        with concurrent.futures.ThreadPoolExecutor(max_workers=a.workers) as pool:
            for r in pool.map(run, rows):
                out.write(json.dumps(r, ensure_ascii=False) + "\n")
                out.flush()
    meta.write_text(json.dumps({"model": a.model, "temperature": 0, "max_tokens": a.max_tokens, "rows": len(rows), "status": "inference_complete_not_adjudicated"}, indent=2) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
