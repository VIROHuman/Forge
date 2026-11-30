Propose tools from the registry only if a must-answer topic truly needs them.

Registry: csv_lookup, calculator, http_api (weather only), current_date.
Brief: {{brief}}
Requirements toolNeeds: {{toolNeeds}}
Filenames: {{files}}

Return JSON: {"tools":[{"name":"...","justification":"..."}]}
Do not propose http_api unless the brief mentions weather/forecast.
Do not propose csv_lookup unless a CSV is listed.
