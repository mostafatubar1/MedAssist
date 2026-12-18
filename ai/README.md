# Evidence and the private worker

The Python service handles local retrieval, answer generation, and validation of an optional reviewed evaluation summary. PHP owns sign-in, permissions, persisted questions, and the public API. Keep port 8010 on loopback and configure a distinct `AI_SERVICE_TOKEN` shared only by PHP and the worker.

## Prepare evidence

Supply a local corpus you have permission to use, with no personal records. Store one UTF-8 `.txt` file per source in `RAG_DOCUMENTS_DIR` (default `kb/documents`). Use a stable filename, title on the first line, absolute HTTP(S) source URL on the second, then a blank line and one or more paragraphs separated by blank lines.

From the repository root, use the installed Python environment to download the pinned CPU embedding model. If you customize `RAG_MODEL_CACHE` in `.env`, export the same value for this download command.

```sh
.venv-ai/bin/python - <<'PY'
import os
from huggingface_hub import snapshot_download

snapshot_download(
    repo_id="Qdrant/bge-small-en-v1.5-onnx-Q",
    revision="aa8f8b060edb00e03bfdd08813a2949946c8ba55",
    cache_dir=os.environ.get("RAG_MODEL_CACHE", ".model-cache"),
    allow_patterns=[
        "model_optimized.onnx", "tokenizer.json", "tokenizer_config.json",
        "config.json", "special_tokens_map.json",
    ],
    token=False,
)
PY
```

The quantized encoder is distributed by Qdrant under MIT and is based on BAAI's BGE small English model. [Pinned model card](https://huggingface.co/Qdrant/bge-small-en-v1.5-onnx-Q/tree/aa8f8b060edb00e03bfdd08813a2949946c8ba55)

Build the local index and inspect its ranking with a representative non-identifying question.

```sh
.venv-ai/bin/python deploy/medassist index build
printf '%s\n' 'What is a polygon?' | .venv-ai/bin/python deploy/medassist index inspect
```

The build creates `RAG_INDEX_PATH` (default `kb/index.npz`) with the cached encoder. Set `RAG_MIN_SCORE` in `.env` after inspecting representative queries against your own corpus. The polygon question is a nonmedical example for a test corpus. Choose a question matched to the sources you installed when calibrating.

Set `GROQ_API_KEY` in root `.env` or in the private worker environment. Start or restart the service after rebuilding the index or changing settings.

```sh
.venv-ai/bin/python deploy/medassist ai
```

An unavailable index, missing cutoff, or insufficient evidence prevents generation. For a supported question, Groq receives the approved educational question, category, and bounded excerpts. Optional body-region labels are used only for local retrieval. The service validates selected excerpts against those retrieved for the question. This check measures source linkage. It cannot establish clinical correctness.

## Reviewed evaluation

To display reviewed aggregate results in the administrator workspace, provide a JSON summary at `AI_SUMMARY_PATH` (default `var/evaluation/summary.json`). Include `date` in ISO format, `sample_id` for a public or synthetic case set, `index_digest` as the SHA-256 of the active NPZ archive, and `n` as the number of cases. For measured accuracy, include `accuracy_reviewed`, `accuracy_correct`, and `accuracy` as the ratio of correct to reviewed cases. Optional measures are `faithfulness` and `retrieval_quality` from 0 to 1 and `latency_ms` in milliseconds. Omit unmeasured fields or set them to `null`.
