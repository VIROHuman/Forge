Propose ONE JSON patch on the agent definition. Do not quote eval questions or expected answers.

Failure category: {{category}}
Patterns (no question text): {{patterns}}
Current retrieval: {{retrieval}}

Return JSON:
{"target":"retrieval|prompt|refusal|tools|contract","path":"retrieval.topK","after":8,"why":"..."}
If target is prompt, path must be promptSections.<name> and after is the full new section text.
