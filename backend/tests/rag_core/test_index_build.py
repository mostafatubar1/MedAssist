from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from tokenizers import Tokenizer, models, pre_tokenizers

from backend.rag_core.index import (
    MODEL_CACHE_RELATIVE,
    IndexBuildError,
    KnowledgeIndex,
    build_index,
)


class FakeEncoder:
    def token_count(self, text: str) -> int:
        return len(text.split())

    @staticmethod
    def _vector(text: str) -> np.ndarray:
        result = np.zeros(384, dtype=np.float32)
        if "alpha" in text.lower():
            result[0] = 1
        elif "beta" in text.lower():
            result[1] = 1
        else:
            result[2] = 1
        return result

    def passage_embed(self, texts):
        return iter([self._vector(text) for text in texts])

    def query_embed(self, texts):
        return iter([self._vector(text) for text in texts])


def setup_model_cache(root: Path) -> Path:
    model_dir = root / MODEL_CACHE_RELATIVE
    model_dir.mkdir(parents=True)
    model_file = model_dir / "model_optimized.onnx"
    model_file.write_bytes(b"local fake model")
    tokenizer_file = model_dir / "tokenizer.json"
    tokenizer = Tokenizer(models.WordLevel({"[UNK]": 0}, unk_token="[UNK]"))
    tokenizer.pre_tokenizer = pre_tokenizers.Whitespace()
    tokenizer_file.write_text(tokenizer.to_str(), encoding="utf-8")
    (model_dir / "tokenizer_config.json").write_text(
        json.dumps({"model_max_length": 512, "pad_token": "[UNK]"}), encoding="utf-8"
    )
    return root


def write_doc(directory: Path, name: str, body: str) -> Path:
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{name}.txt"
    path.write_text(f"A test title\nhttps://example.test/{name}\n\n{body}\n", encoding="utf-8")
    return path


def test_build_splits_paragraphs_and_ids_are_stable(tmp_path):
    docs = tmp_path / "docs"
    model_cache = setup_model_cache(tmp_path / "models")
    write_doc(docs, "source-a", "Alpha passage.\n\nBeta passage.")
    target = tmp_path / "index.npz"

    assert build_index(docs, target, model_cache, encoder=FakeEncoder()) == 2
    with np.load(target, allow_pickle=False) as archive:
        first_ids = archive["chunk_id"].tolist()
        assert archive["vectors"].dtype == np.float32
        assert archive["vectors"].shape == (2, 384)
        assert np.allclose(np.linalg.norm(archive["vectors"], axis=1), 1)
        assert archive["text"].tolist() == ["Alpha passage.", "Beta passage."]

    assert build_index(docs, target, model_cache, encoder=FakeEncoder()) == 2
    with np.load(target, allow_pickle=False) as archive:
        assert archive["chunk_id"].tolist() == first_ids


def test_build_rejects_bad_source_and_preserves_previous_archive(tmp_path):
    docs = tmp_path / "docs"
    model_cache = setup_model_cache(tmp_path / "models")
    source = write_doc(docs, "valid", "Alpha evidence.")
    target = tmp_path / "index.npz"
    build_index(docs, target, model_cache, encoder=FakeEncoder())
    previous = target.read_bytes()
    source.write_text("missing required metadata", encoding="utf-8")

    with pytest.raises(IndexBuildError, match="expected title"):
        build_index(docs, target, model_cache, encoder=FakeEncoder())
    assert target.read_bytes() == previous


def test_building_empty_directory_replaces_old_rows(tmp_path):
    docs = tmp_path / "docs"
    docs.mkdir()
    model_cache = setup_model_cache(tmp_path / "models")
    target = tmp_path / "index.npz"
    write_doc(docs, "old", "Alpha passage.")
    build_index(docs, target, model_cache, encoder=FakeEncoder())
    (docs / "old.txt").unlink()

    assert build_index(docs, target, model_cache, encoder=FakeEncoder()) == 0
    index = KnowledgeIndex.load(target, model_cache, 0.1, encoder=FakeEncoder())
    assert index.search("alpha") == []


def test_empty_corpus_builds_without_model_artifacts(tmp_path):
    docs = tmp_path / "empty-docs"
    docs.mkdir()
    target = tmp_path / "index.npz"

    assert build_index(docs, target, tmp_path / "no-model-cache") == 0
    index = KnowledgeIndex.load(target, tmp_path / "no-model-cache", 0.2)
    assert index.search("nonmedical question") == []
