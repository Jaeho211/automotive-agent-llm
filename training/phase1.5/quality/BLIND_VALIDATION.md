# English pilot independent blind validation

Status: 59 revision candidates (29 negative, 30 positive), not accepted. The original 1,899 raw records are immutable. The English candidate comprises 828 positive and 207 negative examples; Korean rows remain unchanged.

## Export and evaluate

```sh
node scripts/english_blind_validation.mjs self-test
node scripts/english_blind_validation.mjs export /tmp/english-reviewer /tmp/english-private
python3 scripts/run_blind_teacher.py --prompts /tmp/english-reviewer/prompts.jsonl --output /tmp/english-reviewer/responses.jsonl --model MODEL --base-url http://127.0.0.1:8000/v1
node scripts/english_blind_validation.mjs score /tmp/english-reviewer/prompts.jsonl /tmp/english-private/gold.jsonl /tmp/english-reviewer/responses.jsonl /tmp/english-private/report.json
```

Use an independently selected strong instruction model (prefer a different model family from the generator); configure the authorized endpoint and model. Optional credential environment variable: BLIND_TEACHER_API_KEY. The runner uses plain SIP JSON output, not native tool invocation. No vehicle actions. The reviewer gets only opaque random-order IDs, system contract, utterance, and profile-available seen schemas. Never provide the repository, request packets, category, profile identifiers, gold or private directory. Do not publish the generated files. Output directories must be new and outside this repository. The exported prompts are training-corpus audit inputs, not independent evaluation cases.

The scorer checks exact IDs, output envelope, schema and exact tool/arguments against fixed gold. Review every mismatch; teacher agreement alone is not independent final acceptance and no automatic relabeling is permitted. Record reviewer model, prompt configuration and limitations. Distinguish malformed outputs, tool choice, argument mismatch, false rejection, false accept, ambiguity, and teacher error. Report by category and capability profile during adjudication. Independent private holdout leakage checks and student baseline remain separate gates. CI self-test uses oracle and always-no-call fixtures, never a teacher model.
