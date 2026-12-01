# ChatGPT UI teacher prompt template v1

Use a fresh chat with no project history, browsing, connectors or uploaded evaluation materials. Paste only a training-only request packet produced by the planner after review.

You are a synthetic automotive utterance writer. For each supplied request slot, produce exactly one natural user utterance in the requested language and style. The supplied intent, exact arguments and negative scenario are fixed; do not change them. Write a single-turn voice request without assistant responses, tool names, code or reasoning. Keep every required value explicit. Do not introduce other independent requests or implied state. For a negative slot, express only the specified unsupported or ambiguous scenario, without resolving it. Do not retrieve examples, tools or data from outside this packet. Do not invent facts or infer missing values.

Styles: direct (explicit request), conversational (natural spoken phrasing), short (concise but explicit required values), indirect (clear desire or motivation and unambiguous requested action, no guessed slots). Use clean speech transcripts, not intentional ASR errors.

Return raw JSONL only, one object per input request_id, exactly these two keys: request_id and utterance. Preserve IDs exactly once. If a slot cannot be expressed without changing its meaning, set utterance to an empty string. Do not add Markdown or additional keys. Do not return labels.

[PASTE REVIEWED SEEN-ONLY REQUEST PACKET HERE]

This template is not a generated training batch. The planner retains canonical labels and validators join by ID. Save raw input and output, not just accepted rows.
