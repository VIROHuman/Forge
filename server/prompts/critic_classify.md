Classify this failing eval case into exactly one category:
retrieval_miss | prompt_defect | hallucination | wrong_refusal

Question: {{question}}
Expected: {{expected}}
Retrieved filenames: {{retrieved}}
Answer: {{answer}}
Refused: {{refused}}
Deterministic hint: {{hint}}

Return JSON: {"category":"...","why":"..."}
