#!/usr/bin/env python3
"""Strict SIP tokenization; no truncation or training authorization."""
from run_phase1_qwen35 import messages_for, compact, score_input, INVALID

def encode(row, tokenizer, eos_ids, max_length=16384):
    if set(row) != {"id", "messages", "tools", "target"}:
        raise ValueError("unexpected training row fields")
    prompt = messages_for({k: row[k] for k in ("id", "messages", "tools")})
    target = compact(row["target"])
    if score_input(target, "eos")[0] == INVALID:
        raise ValueError("invalid target")
    names = {t["function"]["name"] for t in row["tools"]}
    if any(c["name"] not in names for c in row["target"]["tool_calls"]):
        raise ValueError("target not available")
    render = lambda messages, generation: tokenizer.apply_chat_template(
        messages, tokenize=False, add_generation_prompt=generation, enable_thinking=False)
    prefix = render(prompt, True)
    full = render(prompt + [{"role":"assistant","content":target}], False)
    # Reject template mismatch; never guess an assistant boundary.
    if not full.startswith(prefix + target):
        raise ValueError("assistant template does not extend inference prefix exactly")
    tokenize = lambda s: tokenizer(s, add_special_tokens=False)["input_ids"]
    p, t, f = tokenize(prefix), tokenize(prefix + target), tokenize(full)
    if not p or t[:len(p)] != p or f[:len(t)] != t or len(t) <= len(p):
        raise ValueError("token boundary mismatch")
    if len(f) <= len(t) or f[len(t)] not in eos_ids:
        raise ValueError("expected immediate EOS after canonical JSON")
    ids = f[:len(t)+1]  # do not supervise post-EOS template whitespace
    if len(p)+256 > max_length or len(ids) > max_length:
        raise ValueError("context overflow: " + row["id"])
    labels = [-100]*len(p) + ids[len(p):]
    return {"input_ids":ids,"attention_mask":[1]*len(ids),"labels":labels}

def self_test():
    from run_phase1_qwen35 import smoke_row
    class Toy:
        def apply_chat_template(self, messages, tokenize, add_generation_prompt, enable_thinking):
            base = "prompt:" + messages[1]["content"] + "|assistant:"
            return base if add_generation_prompt else base + messages[-1]["content"] + "~\n"
        def __call__(self, text, add_special_tokens):
            return {"input_ids":list(map(ord,text))}
    row = dict(smoke_row(),target={"tool_calls":[]})
    result = encode(row,Toy(),[ord("~")])
    supervised = [x for x in result["labels"] if x != -100]
    assert supervised == list(map(ord,compact(row["target"])+"~"))
    assert result["labels"][0] == -100
    for eos, limit in [([0],16384),([ord("~")],32)]:
        try:
            encode(row,Toy(),eos,limit)
        except ValueError:
            pass
        else:
            raise AssertionError("expected rejection")
    print("PASS: synthetic assistant-only loss, EOS, context rejection")

if __name__ == "__main__":
    import sys
    if sys.argv[1:] != ["self-test"]:
        raise SystemExit("Usage: phase1_sft_tokens.py self-test")
    self_test()
