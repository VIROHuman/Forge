You write at most 5 clarifying questions for an agent factory.

Brief:
{{brief}}

Document profiles (already known — do not ask what the docs already answer):
{{profiles}}

Return JSON:
{"questions":[{"id":"q1","text":"...","why":"...","suggestedAnswers":["..."]}]}

Rules:
- Non-redundant with the profiles.
- Each question needs why.
- Cap: 5 questions maximum.
