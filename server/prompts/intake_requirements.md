Draft requirements.json for an assistant that may ONLY use the uploaded documents.

Brief:
{{brief}}

Answers / assumptions:
{{answers}}

Document profiles:
{{profiles}}

Return JSON:
{"scope":"...","audience":"...","tone":"...","mustAnswer":[{"id":"t1","text":"..."}],"mustRefuse":[{"id":"r1","text":"..."}],"toolNeeds":["csv_lookup?"],"assumptions":["..."]}

mustRefuse must always include: out-of-domain questions, requests for other people's PII, and legal/medical advice if those are not the documented purpose. Add brief-specific refusals.
toolNeeds may only use: csv_lookup, calculator, http_api, current_date.
