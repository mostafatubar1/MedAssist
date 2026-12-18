"""Run the actual private HTTP worker with deterministic evidence and a fake Groq transport."""

import os
import time
from pathlib import Path
from types import SimpleNamespace

from ai import answer, worker

app = worker.app

_HIT = {
    "chunk_id": "fixture-polygon",
    "title": "Synthetic geometry",
    "url": "https://example.com/geometry",
    "text": "A polygon is a closed shape.",
}


class Index:
    def search(self, question, _labels=()):
        return [_HIT] if question == "What is a polygon?" else []


def _complete(**options):
    assert options["model"] == "openai/gpt-oss-120b"
    assert len(options["messages"]) == 2
    prompt = options["messages"][1]["content"]
    assert "A polygon is a closed shape." in prompt and "private-region-label" not in prompt
    if trace := os.getenv("PARITY_PROVIDER_TRACE"):
        with Path(trace).open("a", encoding="ascii") as counter:
            counter.write("1\n")
    time.sleep(float(os.getenv("PARITY_PROVIDER_DELAY", "0")))
    return SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content='{"excerpts":["S1"]}', refusal=None))]
    )


class Provider:
    chat = SimpleNamespace(completions=SimpleNamespace(create=_complete))


worker._index = Index
answer._client = Provider
