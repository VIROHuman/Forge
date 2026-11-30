# ForgeAI backend

Node/Express factory: brief + documents → AgentDefinition, eval set, critic loop, quality report.

## Run

```bash
cd server
cp .env.example .env   # set DATABASE_URL (Neon pooled) and LLM_* 
npm install
npm start              # API http://localhost:8080/api

See the root README **Configuration & Security** section for env vars, anonymous client-id scoping (not login), and deploy notes.
```

LLM defaults to local Ollama (`http://localhost:11434/v1`) with `GEN_MODEL=qwen2.5:7b-instruct`, `JUDGE_MODEL=llama3.1:8b`, `EMBED_MODEL=nomic-embed-text`. Point `LLM_BASE_URL` / `LLM_API_KEY` at Groq or OpenRouter to use a hosted Llama 3.1 8B. Set `LLM_MOCK=true` for offline tests.

```bash
npm run forge -- --brief "..." --docs ./folder --unattended
npm run chat -- --agent artifacts/<runId>/agent.final.json
npm run demo:hr
npm run demo:spares
npm run smoke:unseen
npm test
```

Migrations run on boot (`CREATE EXTENSION vector`). If Neon is unreachable the process still serves in-memory state and seeds demo artifacts so the UI is not empty.

## Pipeline

Intake (parse/chunk/embed, ≤5 questions) → requirements → groundability (deterministic veto + LLM) → generate (sectioned prompt, conservative tools) → evalgen (≥20 validated cases) → optional prompt tournament → judge (deterministic first) → ≤3 critic iterations → report with Wilson CIs and suspicion checks.

The runner does **not** use native function calling. The model emits `{"tool","args"}` JSON and the process executes allow-listed tools.

## Design decisions

- Small models get **one JSON task per call** and a repair retry.
- Groundability and the judge give **deterministic checks veto power** over an agreeable LLM.
- Tool attachment is gated in code (HR cannot get `http_api`; CSV lookup requires a CSV).
- Critic patches cannot contain eval-question n-grams.
- Demos are committed under `demos/*/artifacts` and seeded `isDemo: true`.

## Known limits

- nomic embeddings fall back to a hashed vector if the embed endpoint is down (retrieval quality drops).
- Eval n is small; Wilson intervals are wide; 100% would be treated as suspicious.
- PDF extraction depends on `pdf-parse`; scanned PDFs without text will look empty.
- In-memory store is used when `DATABASE_URL` is missing — runs do not survive process restart unless artifacts were written to disk.
