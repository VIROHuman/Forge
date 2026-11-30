Create ONE edge-case question.

Kind: {{kind}}
Context A ({{fileA}}): {{chunkA}}
Context B ({{fileB}}): {{chunkB}}

If kind=ambiguous, expected behavior is clarify_or_assume.
If kind=two_docs, the answer needs both files.

Return JSON:
{"question":"...","subtype":"{{kind}}","keyFacts":["..."],"quoteA":"substring of A","quoteB":"substring of B optional"}
