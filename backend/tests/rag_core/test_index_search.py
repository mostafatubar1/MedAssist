from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

from backend.rag_core.index import (
    MODEL_CACHE_RELATIVE,
    IndexUnavailableError,
    KnowledgeIndex,
    QueryTooLongError,
    build_index,
    inspect_index,
)
from backend.tests.rag_core.test_index_build import FakeEncoder, setup_model_cache, write_doc


def build_fixture(tmp_path: Path):
    docs = tmp_path / "docs"
    cache = setup_model_cache(tmp_path / "models")
    write_doc(docs, "charlie", "Other material.")
    write_doc(docs, "bravo", "Beta material.")
    write_doc(docs, "alpha", "Alpha material.")
    target = tmp_path / "index.npz"
    build_index(docs, target, cache, encoder=FakeEncoder())
    return target, cache


def test_search_returns_top_three_scored_provenance_in_stable_order(tmp_path):
    target, cache = build_fixture(tmp_path)
    index = KnowledgeIndex.load(target, cache, 0.0, encoder=FakeEncoder())

    hits = index.search("alpha question")
    assert [hit["chunk_id"].split(":")[0] for hit in hits] == ["alpha", "bravo", "charlie"]
    assert all(set(hit) == {"chunk_id", "title", "url", "text", "score"} for hit in hits)
    assert all(hit["url"].startswith("https://example.test/") for hit in hits)
    assert all(-1 <= hit["score"] <= 1 for hit in hits)


def test_score_floor_filters_results_and_no_threshold_disables_before_io(tmp_path):
    target, cache = build_fixture(tmp_path)
    index = KnowledgeIndex.load(target, cache, 0.99, encoder=FakeEncoder())
    assert len(index.search("alpha")) == 1

    disabled = KnowledgeIndex.load(tmp_path / "does-not-exist.npz", tmp_path / "missing-cache", None)
    assert disabled.search("alpha") == []


def test_search_bounds_question_and_labels(tmp_path):
    target, cache = build_fixture(tmp_path)
    index = KnowledgeIndex.load(target, cache, 0.0, encoder=FakeEncoder())
    with pytest.raises(QueryTooLongError):
        index.search("x" * 1201)
    with pytest.raises(QueryTooLongError):
        index.search("question", ["arm"] * 25)


def test_load_rejects_stale_model_revision_and_corrupt_artifact(tmp_path):
    target, cache = build_fixture(tmp_path)
    model_dir = cache / MODEL_CACHE_RELATIVE
    (model_dir / "model_optimized.onnx").write_bytes(b"changed")
    with pytest.raises(IndexUnavailableError, match="files differ"):
        KnowledgeIndex.load(target, cache, 0.0, encoder=FakeEncoder())

    target.write_bytes(b"not a numpy archive")
    with pytest.raises(IndexUnavailableError):
        KnowledgeIndex.load(target, cache, 0.0, encoder=FakeEncoder())


def test_load_rejects_invalid_normalized_vectors(tmp_path):
    target, cache = build_fixture(tmp_path)
    with np.load(target, allow_pickle=False) as archive:
        arrays = {name: archive[name] for name in archive.files}
    arrays["vectors"] = np.zeros_like(arrays["vectors"])
    np.savez(target, **arrays)

    with pytest.raises(IndexUnavailableError, match="nonzero normalized"):
        KnowledgeIndex.load(target, cache, 0.0, encoder=FakeEncoder())


def test_identical_passages_do_not_crowd_out_distinct_evidence(tmp_path):
    docs = tmp_path / "docs"
    cache = setup_model_cache(tmp_path / "models")
    write_doc(docs, "alpha", "Repeated passage.")
    write_doc(docs, "beta", "Repeated passage.")
    write_doc(docs, "charlie", "Unique passage.")
    write_doc(docs, "delta", "Other passage.")
    target = tmp_path / "index.npz"
    build_index(docs, target, cache, encoder=FakeEncoder())
    index = KnowledgeIndex.load(target, cache, -1.0, encoder=FakeEncoder())

    hits = index.search("other")
    assert len(hits) == 3
    assert len({" ".join(hit["text"].split()).casefold() for hit in hits}) == 3


def test_inspect_uses_raw_scores_without_the_owner_floor(tmp_path, monkeypatch):
    target, cache = build_fixture(tmp_path)
    import backend.rag_core.index as index_module

    monkeypatch.setattr(index_module, "_new_encoder", lambda *_args: FakeEncoder())
    monkeypatch.setattr(index_module, "RAG_MIN_SCORE", 1.0)

    assert len(inspect_index("unsupported", index_path=target, model_cache=cache)) == 3
