#!/usr/bin/env python3
"""Phase 1.4.2: isolated, zero-shot Qwen3.5-0.8B SIP baseline (simulation only)."""
import argparse
import collections
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import re
import statistics
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
MODEL = "Qwen/Qwen3.5-0.8B"
REVISION = "e2ef7817335642e36630277239ea21d48f4e9fb4"
MAX_NEW = 256
INVALID = "!INVALID_GENERATION!"
HEADING = "\nAvailable tool schemas:\n"

def reject_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key: " + key)
        result[key] = value
    return result

def reject_constant(value):
    raise ValueError("nonstandard JSON constant: " + value)

def strict_load(text):
    return json.loads(text, object_pairs_hook=reject_duplicates,
                      parse_constant=reject_constant)

def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)

def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def validate_row(row):
    if type(row) is not dict or set(row) != {"id", "messages", "tools"}:
        raise ValueError("unexpected export fields")
    if type(row["id"]) is not str or not row["id"]:
        raise ValueError("invalid id")
    msgs = row["messages"]
    if type(msgs) is not list or len(msgs) != 2:
        raise ValueError("expected two messages")
    for msg, role in zip(msgs, ("system", "user")):
        if (type(msg) is not dict or set(msg) != {"role", "content"}
                or msg["role"] != role or type(msg["content"]) is not str):
            raise ValueError("invalid message")
    tools = row["tools"]
    if type(tools) is not list:
        raise ValueError("invalid tool list")
    names = set()
    for tool in tools:
        if type(tool) is not dict or tool.get("type") != "function":
            raise ValueError("invalid tool")
        fn = tool.get("function")
        if (type(fn) is not dict or type(fn.get("name")) is not str
                or not fn["name"] or type(fn.get("parameters")) is not dict):
            raise ValueError("invalid function")
        if fn["name"] in names:
            raise ValueError("duplicate tool")
        names.add(fn["name"])

def messages_for(row):
    validate_row(row)
    return [{"role": "system", "content": row["messages"][0]["content"]
             + HEADING + compact(row["tools"])},
            dict(row["messages"][1])]

def score_input(raw, finish):
    # Never repair or translate native tool calls. Preserve raw in sidecar.
    if finish != "eos":
        return INVALID, finish
    try:
        obj = strict_load(raw)
    except (ValueError, TypeError, RecursionError):
        return INVALID, "invalid_json"
    if type(obj) is not dict or set(obj) != {"tool_calls"}:
        return INVALID, "invalid_structure"
    calls = obj["tool_calls"]
    if type(calls) is not list or len(calls) > 1:
        return INVALID, "invalid_structure"
    for call in calls:
        if (type(call) is not dict or set(call) != {"name", "arguments"}
                or type(call["name"]) is not str or type(call["arguments"]) is not dict):
            return INVALID, "invalid_structure"
    # The frozen JS evaluator handles schema membership and argument correctness.
    return raw, "canonical"

def smoke_row():
    return {"id": "synthetic-smoke", "messages": [
        {"role": "system", "content":
         'Use only available tools. Return exactly {"tool_calls":[]} or one call '
         'with name and arguments in the tool_calls array. Do not execute actions.'},
        {"role": "user", "content": "Read the synthetic sample counter."}],
        "tools": [{"type": "function", "function": {
            "name": "read_sample_counter", "description": "Read sample counter.",
            "parameters": {"type": "object", "properties": {}, "required": [],
                           "additionalProperties": False}}}]}

def self_test():
    row = smoke_row()
    msgs = messages_for(row)
    assert msgs[0]["content"].endswith(HEADING + compact(row["tools"]))
    assert msgs[1] == row["messages"][1]
    assert row["id"] not in compact(msgs)
    assert row["messages"][0]["content"] != msgs[0]["content"]
    valid = '{"tool_calls":[{"name":"read_sample_counter","arguments":{}}]}'
    empty = '{"tool_calls":[]}'
    assert score_input(valid, "eos") == (valid, "canonical")
    assert score_input(empty, "eos") == (empty, "canonical")
    bad = [
        ('{"tool_calls":[],"tool_calls":[]}', "eos"),
        ('{"tool_calls":[{"name":"x","arguments":{"a":1,"a":2}}]}', "eos"),
        ('{"tool_calls":[{"name":"x","arguments":{"a":NaN}}]}', "eos"),
        ('{"tool_calls":[{},{}]}', "eos"),
        ('{"tool_calls":[{"name":"x","arguments":"{}"}]}', "eos"),
        ('{"tool_calls":[],"extra":1}', "eos"),
        ('<think>reason</think>' + empty, "eos"),
        ('<tool_call>native</tool_call>', "eos"),
        ('not JSON', "eos"),
        ('', "eos"),
        (empty, "length"),
        (empty, "runtime_error"),
    ]
    for raw, finish in bad:
        assert score_input(raw, finish)[0] == INVALID, (raw, finish)
    for key in ("gold", "profile", "family_id", "category", "target", "split"):
        try:
            messages_for(dict(row, **{key: "leak"}))
        except ValueError:
            pass
        else:
            raise AssertionError("hidden field accepted: " + key)
    print("self-test PASS: serialization, strict wire format, invalid outcomes, hidden fields")

def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()

def model_files(path):
    # Only files consumed by from_pretrained; optimizer/RNG state is not inference input.
    return {str(p.relative_to(path)): sha256(p) for p in sorted(path.rglob("*"))
            if p.is_file() and p.suffix in (".json", ".jinja", ".safetensors", ".txt", ".model")}

def local_checkpoint(train_dir, name):
    train_dir = Path(train_dir).resolve()
    if train_dir == ROOT or ROOT in train_dir.parents:
        raise ValueError("training run must remain outside repository")
    m = strict_load((train_dir / "manifest.json").read_text(encoding="utf-8"))
    if m["status"] != "completed" or m["mode"] != "pilot":
        raise ValueError("completed approved pilot run required")
    if m["config"]["model"]["name"] != MODEL or m["config"]["model"]["revision"] != REVISION:
        raise ValueError("unexpected base model")
    if name != "final" and not re.fullmatch(r"checkpoint-[0-9]+", name):
        raise ValueError("invalid checkpoint name")
    path = (train_dir / ("final" if name == "final" else "checkpoints/" + name)).resolve()
    if train_dir not in path.parents or not path.is_dir():
        raise ValueError("invalid checkpoint path")
    hashes = model_files(path)
    if not hashes or hashes != m["saved_checkpoint_files_sha256"][name]:
        raise ValueError("checkpoint files differ from completed training manifest")
    if not any(k.endswith(".safetensors") for k in hashes):
        raise ValueError("safetensors weights required")
    return path, {"kind":"sft", "checkpoint":name,
                  "training_manifest_sha256":sha256(train_dir / "manifest.json"),
                  "approved_baseline_manifest_sha256":m["provenance"]["baseline_manifest_sha256"]}

def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)
                    + "\n", encoding="utf-8")

def line(f, value):
    f.write(compact(value) + "\n")
    f.flush()

def p95(values):
    return sorted(values)[max(0, (95 * len(values) + 99) // 100 - 1)]

def summarize(records):
    result = {"n": len(records), "status_counts": dict(collections.Counter(
        r["output_status"] for r in records))}
    for key in ("prompt_tokens", "generated_tokens", "ttft_ms", "e2e_ms",
                "decode_tokens_per_second", "peak_allocated_bytes"):
        values = [r[key] for r in records if r.get(key) is not None]
        result[key] = {"n": len(values), "p50": statistics.median(values),
                       "p95": p95(values)} if values else {"n": 0}
    return result

def run(args):
    import torch
    import transformers
    from transformers import AutoTokenizer, AutoModelForImageTextToText, GenerationConfig
    from huggingface_hub import snapshot_download

    if not torch.cuda.is_available():
        raise RuntimeError("CUDA required for this BF16 reference track")
    device = torch.device(args.device)
    if device.type != "cuda" or device.index is None:
        raise ValueError("specify cuda:N explicitly")
    torch.cuda.set_device(device)
    if not torch.cuda.is_bf16_supported():
        raise RuntimeError("BF16 unsupported; no silent dtype fallback")
    if not re.fullmatch(r"[0-9a-f]{40}", args.revision):
        raise ValueError("revision must be an immutable 40-character commit")
    if git("status", "--porcelain", "--untracked-files=no"):
        raise RuntimeError("tracked repository changes; commit the experiment first")

    if args.training_run and (args.mode != "dev" or args.language != "en" or args.revision != REVISION):
        raise ValueError("checkpoint evaluation is English dev only")
    if not args.training_run and args.checkpoint != "final":
        raise ValueError("--checkpoint requires --training-run")
    out = Path(args.out).resolve()
    # Refuse accidental persistence into the source tree.
    if out == ROOT or ROOT in out.parents:
        raise ValueError("output directory must be outside repository")
    out.mkdir(parents=True, exist_ok=False)
    manifest = {"status": "initializing", "model": MODEL, "revision": args.revision,
                "repo_commit": git("rev-parse", "HEAD"), "track": args.track,
                "language": args.language,
                "split": "dev" if args.mode == "dev" else "synthetic",
                "device": str(device), "device_name": torch.cuda.get_device_name(device),
                "dtype": "bfloat16", "python": sys.version, "platform": platform.platform(),
                "torch": torch.__version__, "cuda": torch.version.cuda,
                "transformers": transformers.__version__,
                "huggingface_hub": importlib.metadata.version("huggingface_hub"),
                "max_new_tokens": MAX_NEW, "enable_thinking": False,
                "cache_policy": "within-request only; fresh generate per case",
                "prompt_contract": "phase1.4 SIP v1; no native tools; no repair",
                "timing_definition": "synchronized input-on-GPU to first generated token and generate return; includes stream token transfer; excludes tokenization and model load",
                "seed": 0}
    manifest["model_source"] = {"kind":"base"}
    manifest["evaluation_contract_sha256"] = {
        p:sha256(ROOT / p) for p in (
            "scripts/run_phase1_qwen35.py", "scripts/evaluate_phase1.mjs",
            "scripts/phase1_benchmark.mjs", "scripts/phase1_prompt.mjs",
            "benchmarks/phase1.3/pilot-cases.jsonl")}
    manifest_path = out / "manifest.json"
    write_json(manifest_path, manifest)
    try:
        torch.manual_seed(0)
        torch.cuda.manual_seed_all(0)
        (out / "pip-freeze.txt").write_text(subprocess.check_output(
            [sys.executable, "-m", "pip", "freeze"], text=True), encoding="utf-8")

        # Use only the official checkpoint snapshot; no remote code.
        if args.training_run:
            snapshot, manifest["model_source"] = local_checkpoint(args.training_run, args.checkpoint)
        else:
            snapshot = Path(snapshot_download(repo_id=MODEL, revision=args.revision,
                                              allow_patterns=["*.json", "*.jinja", "*.safetensors",
                                                              "*.txt", "*.model"])).resolve()
            if snapshot.name != args.revision:
                raise RuntimeError("resolved snapshot does not match requested revision")
        manifest["checkpoint_files_sha256"] = {
            str(p.relative_to(snapshot)): sha256(p)
            for p in sorted(snapshot.rglob("*")) if p.is_file()}
        tokenizer = AutoTokenizer.from_pretrained(snapshot, trust_remote_code=False,
                                                  local_files_only=True)
        # Official checkpoint config is conditional generation; only text inputs are used.
        model = AutoModelForImageTextToText.from_pretrained(
            snapshot, trust_remote_code=False, local_files_only=True,
            torch_dtype=torch.bfloat16, use_safetensors=True).eval().to(device)
        if model.config.model_type != "qwen3_5":
            raise RuntimeError("unexpected model architecture")
        params = collections.Counter()
        for name, p in model.named_parameters():
            params[name.split(".")[0]] += p.numel()
        manifest["loaded_parameters"] = sum(params.values())
        manifest["parameter_groups_top_level"] = dict(params)
        manifest["parameter_groups_second_level"] = dict(collections.Counter()) 
        groups = collections.Counter()
        for name, p in model.named_parameters():
            groups[".".join(name.split(".")[:2])] += p.numel()
        manifest["parameter_groups_second_level"] = dict(groups)
        manifest["parameter_dtypes"] = sorted({str(p.dtype) for p in model.parameters()})
        manifest["model_class"] = type(model).__name__
        manifest["upstream_generation_config"] = model.generation_config.to_dict()
        manifest["model_config"] = model.config.to_dict()
        template = tokenizer.get_chat_template()
        manifest["chat_template_sha256"] = hashlib.sha256(template.encode()).hexdigest()
        (out / "chat_template.jinja").write_text(template, encoding="utf-8")
        context_limit = min(16384, int(model.config.text_config.max_position_embeddings))
        eos = model.generation_config.eos_token_id
        if eos is None:
            eos = tokenizer.eos_token_id
        eos_ids = [eos] if type(eos) is int else list(eos or [])
        if not eos_ids:
            raise RuntimeError("EOS ids missing")
        pad = tokenizer.pad_token_id
        cfg = GenerationConfig(do_sample=False, num_beams=1, max_new_tokens=MAX_NEW,
                               use_cache=True, eos_token_id=eos_ids,
                               pad_token_id=pad if pad is not None else eos_ids[0],
                               bos_token_id=tokenizer.bos_token_id)
        manifest["generation_config"] = cfg.to_dict()
        manifest["context_limit"] = context_limit

        def render(row):
            text = tokenizer.apply_chat_template(messages_for(row), tokenize=False,
                                                 add_generation_prompt=True,
                                                 enable_thinking=False)
            # The official Qwen template must explicitly support this setting.
            if "enable_thinking" not in template:
                raise RuntimeError("template lacks enable_thinking")
            ids = tokenizer(text, return_tensors="pt", add_special_tokens=False)
            n = int(ids["input_ids"].shape[1])
            if n + MAX_NEW > context_limit:
                raise RuntimeError("context overflow: " + row["id"])
            return text, ids, n

        class TokenClock:
            # HF generate streams the prompt once, then one token at each greedy step.
            def __init__(self):
                self.calls = 0
                self.times = []
            def put(self, value):
                self.calls += 1
                if self.calls == 1:
                    return
                if value.numel() != 1:
                    raise RuntimeError("unexpected streamer token count")
                torch.cuda.synchronize(device)
                self.times.append(time.perf_counter())
            def end(self):
                pass

        def infer(row):
            text, inputs, n = render(row)
            inputs = {k: v.to(device) for k, v in inputs.items()}
            clock = TokenClock()
            torch.cuda.synchronize(device)
            torch.cuda.reset_peak_memory_stats(device)
            start = time.perf_counter()
            with torch.inference_mode():
                sequences = model.generate(**inputs, generation_config=cfg, streamer=clock)
            torch.cuda.synchronize(device)
            end = time.perf_counter()
            tokens = sequences[0, n:].tolist()
            if len(tokens) != len(clock.times) or not tokens:
                raise RuntimeError("streamer and output token count mismatch")
            finish = "eos" if tokens[-1] in eos_ids else (
                "length" if len(tokens) == MAX_NEW else "unexpected_stop")
            text_ids = tokens[:-1] if finish == "eos" else tokens
            raw = tokenizer.decode(text_ids, skip_special_tokens=False,
                                   clean_up_tokenization_spaces=False)
            response, status = score_input(raw, finish)
            if "<think>" in raw or "</think>" in raw:
                response, status = INVALID, "generated_thinking_marker"
            elapsed_decode = clock.times[-1] - clock.times[0]
            rec = {"id": row["id"], "raw_output": raw, "generated_token_ids": tokens,
                   "finish": finish, "output_status": status,
                   "prompt_sha256": hashlib.sha256(text.encode()).hexdigest(),
                   "candidate_count": len(row["tools"]), "prompt_tokens": n,
                   "generated_tokens": len(tokens),
                   "output_utf8_bytes": len(raw.encode()),
                   "ttft_ms": (clock.times[0] - start) * 1000,
                   "e2e_ms": (end - start) * 1000,
                   "decode_tokens_per_second": ((len(tokens) - 1) / elapsed_decode
                                                if elapsed_decode > 0 else None),
                   "peak_allocated_bytes": torch.cuda.max_memory_allocated(device)}
            return rec, {"id": row["id"], "response": response}

        # Check explicit template switch on a non-benchmark prompt.
        warm = smoke_row()
        prompt, _, _ = render(warm)
        alt = tokenizer.apply_chat_template(messages_for(warm), tokenize=False,
                                            add_generation_prompt=True, enable_thinking=True)
        if prompt == alt:
            raise RuntimeError("thinking switch has no rendered effect")
        (out / "synthetic-prompt.txt").write_text(prompt, encoding="utf-8")
        warm_rec, warm_response = infer(warm)
        write_json(out / "synthetic-smoke.json", {"record": warm_rec, "response": warm_response})
        manifest["synthetic_output_status"] = warm_rec["output_status"]
        # A poor synthetic answer is not grounds to tune the model. Infrastructure
        # errors fail; generated thinking markers remain recorded format failures.
        if args.mode == "smoke":
            manifest["status"] = "smoke_completed"
            write_json(manifest_path, manifest)
            print(compact({"out": str(out), "status": manifest["status"],
                           "output_status": warm_rec["output_status"]}))
            return

        prompts_path = out / "prompts.jsonl"
        subprocess.run(["node", "scripts/evaluate_phase1.mjs", "export",
                        args.track, "dev", str(prompts_path), args.language], cwd=ROOT, check=True)
        rows = [strict_load(s) for s in prompts_path.read_text(encoding="utf-8").splitlines()]
        for row in rows:
            validate_row(row)
        expected_full = {"expanded": 54, "source_only": 46}[args.track]
        expected = expected_full if args.language == "all" else len(rows)
        if not rows or len(rows) > expected_full or len(rows) != expected or len({r["id"] for r in rows}) != expected:
            raise RuntimeError("frozen dev coverage mismatch")
        # Preflight all lengths before any benchmark generation; never truncate.
        for row in rows:
            render(row)
        manifest["prompts_sha256"] = sha256(prompts_path)
        manifest["status"] = "running"
        write_json(manifest_path, manifest)
        records = []
        with (out / "raw.jsonl").open("w", encoding="utf-8") as rawf, \
             (out / "responses.jsonl").open("w", encoding="utf-8") as respf:
            for i, row in enumerate(rows):
                try:
                    rec, response = infer(row)
                except Exception as exc:
                    line(rawf, {"id": row["id"], "output_status": "runtime_error",
                                "error": repr(exc)})
                    line(respf, {"id": row["id"], "response": INVALID})
                    raise  # no partial score or silent retry
                line(rawf, rec)
                line(respf, response)
                records.append(rec)
                print(f"{i+1}/{expected} {rec['output_status']}", flush=True)
        subprocess.run(["node", "scripts/evaluate_phase1.mjs", "score", args.track,
                        "dev", str(out / "responses.jsonl"), str(out / "report.json"), args.language],
                       cwd=ROOT, check=True)
        write_json(out / "timing-summary.json", summarize(records))
        manifest["status"] = "completed"
        manifest["n"] = len(records)
        manifest["artifact_sha256"] = {
            name: sha256(out / name) for name in
            ("raw.jsonl", "responses.jsonl", "report.json", "timing-summary.json")}
        write_json(manifest_path, manifest)
        print(compact({"out": str(out), "status": manifest["status"], "n": len(records)}))
    except BaseException as exc:
        manifest["status"] = "failed"
        manifest["error"] = repr(exc)
        write_json(manifest_path, manifest)
        raise

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["self-test", "smoke", "dev"])
    parser.add_argument("--track", choices=["expanded", "source_only"], default="expanded")
    parser.add_argument("--language", choices=["all", "en", "ko"], default="en")
    parser.add_argument("--revision", default=REVISION)
    parser.add_argument("--device", default="cuda:0")
    parser.add_argument("--training-run", help="completed private pilot run directory")
    parser.add_argument("--checkpoint", default="final", help="final or checkpoint-N")
    parser.add_argument("--out", help="new directory outside repository")
    args = parser.parse_args()
    if args.mode == "self-test":
        self_test()
    else:
        if not args.out:
            parser.error("--out is required")
        run(args)

if __name__ == "__main__":
    main()
