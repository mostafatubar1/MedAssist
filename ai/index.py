"""Offline builder and exact-search reader for the owner-managed evidence index.

The runtime path is deliberately local-only. Preparing the pinned FastEmbed
artifacts is an explicit owner action; ``build`` and ``inspect`` never fetch
source documents or model files.
"""

from __future__ import annotations

import argparse
import hashlib
import math
import os
import re
import sys
import tempfile
import urllib.parse
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from ai.config import RAG_DOCUMENTS_DIR, RAG_INDEX_PATH, RAG_MIN_SCORE, RAG_MODEL_CACHE

MAX_QUESTION_MAP_AREAS = 24

MODEL_NAME = "BAAI/bge-small-en-v1.5"
MODEL_REPOSITORY = "Qdrant/bge-small-en-v1.5-onnx-Q"
MODEL_REVISION = "aa8f8b060edb00e03bfdd08813a2949946c8ba55"
MODEL_CACHE_RELATIVE = Path("models--Qdrant--bge-small-en-v1.5-onnx-Q") / "snapshots" / MODEL_REVISION
INDEX_FORMAT = 1
VECTOR_DIMENSION = 384
BATCH_SIZE = 8
MAX_QUESTION_CHARS = 1200
MAX_REGION_LABELS = MAX_QUESTION_MAP_AREAS
MAX_REGION_LABEL_CHARS = 120
MAX_QUERY_CHARS = MAX_QUESTION_CHARS + len("\nRegion labels: ") + MAX_REGION_LABELS * (MAX_REGION_LABEL_CHARS + 2)
ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


class IndexErrorBase(RuntimeError):
    """Base class for safe, typed index failures."""


class IndexUnavailableError(IndexErrorBase):
    """The configured index or required local encoder is not available."""


class IndexBuildError(IndexErrorBase):
    """The input corpus or a rebuild operation is invalid."""


class QueryTooLongError(IndexErrorBase):
    """A query exceeds the bounded local embedding input size."""


@dataclass(frozen=True)
class Passage:
    chunk_id: str
    doc_id: str
    title: str
    url: str
    text: str


def _local_model_artifact(model_cache: Path) -> tuple[Path, str]:
    """Resolve and fingerprint only the immutable, owner-prepared HF snapshot."""
    cache = Path(model_cache)
    model_dir = cache if cache.name == MODEL_REVISION else cache / MODEL_CACHE_RELATIVE
    if not model_dir.is_dir() or model_dir.name != MODEL_REVISION:
        raise IndexUnavailableError(f"Pinned local encoder snapshot is unavailable at {model_dir}.")
    names = ["model_optimized.onnx", "tokenizer.json", "tokenizer_config.json"]
    names.extend(name for name in ("config.json", "special_tokens_map.json") if (model_dir / name).is_file())
    digest = hashlib.sha256((MODEL_REPOSITORY + "@" + MODEL_REVISION).encode())
    for name in sorted(names):
        try:
            digest.update(name.encode() + b"\0" + (model_dir / name).read_bytes() + b"\0")
        except OSError as exc:
            raise IndexUnavailableError(f"Pinned local encoder file is unavailable: {name}.") from exc
    return model_dir, digest.hexdigest()


def _new_encoder(model_cache: Path, artifact_path: Path | None = None):
    try:
        from fastembed import TextEmbedding

        artifact_path = artifact_path or _local_model_artifact(model_cache)[0]
        return TextEmbedding(
            model_name=MODEL_NAME,
            cache_dir=str(model_cache),
            specific_model_path=str(artifact_path),
            local_files_only=True,
            threads=1,
        )
    except IndexErrorBase:
        raise
    except Exception as exc:
        raise IndexUnavailableError("The checked local FastEmbed encoder could not be loaded.") from exc


def _load_tokenizer(path: Path):
    try:
        from tokenizers import Tokenizer

        tokenizer = Tokenizer.from_file(str(path))
        tokenizer.no_truncation()
        tokenizer.no_padding()
        return tokenizer
    except Exception as exc:
        raise IndexUnavailableError("The checked local encoder tokenizer could not be loaded.") from exc


def _token_count(encoder: Any, texts: Sequence[str], tokenizer: Any = None) -> list[int]:
    """Count each formatted input with the checked tokenizer, without truncation."""
    try:
        if tokenizer is not None:
            return [len(tokenizer.encode(text, add_special_tokens=True).ids) for text in texts]
        # Small injected fakes make unit tests independent of model artifacts.
        return [int(encoder.token_count(text)) for text in texts]
    except Exception as exc:
        raise IndexUnavailableError("The local encoder tokenizer could not validate passage length.") from exc


def _normalize_rows(values: Any, expected_rows: int, dimension: int | None = None) -> np.ndarray:
    vectors = np.asarray(values, dtype=np.float32)
    if vectors.ndim == 1 and expected_rows == 1:
        vectors = vectors.reshape(1, -1)
    if vectors.ndim != 2 or vectors.shape[0] != expected_rows:
        raise IndexBuildError("Encoder returned an invalid vector shape.")
    if dimension is not None and vectors.shape[1] != dimension:
        raise IndexBuildError("Encoder vector dimension does not match the index.")
    if vectors.size and (not np.isfinite(vectors).all()):
        raise IndexBuildError("Encoder returned non-finite vector values.")
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    if vectors.shape[0] and (not np.isfinite(norms).all() or np.any(norms <= 0)):
        raise IndexBuildError("Encoder returned a zero-length vector.")
    if vectors.shape[0]:
        vectors = vectors / norms
    return np.asarray(vectors, dtype=np.float32)


def _embedding_rows(encoder: Any, texts: Sequence[str], *, query: bool = False) -> np.ndarray:
    try:
        method = encoder.query_embed if query else encoder.passage_embed
        chunks: list[np.ndarray] = []
        for offset in range(0, len(texts), BATCH_SIZE):
            batch = texts[offset : offset + BATCH_SIZE]
            chunks.extend(np.asarray(vector) for vector in method(batch))
        return _normalize_rows(chunks, len(texts), VECTOR_DIMENSION)
    except IndexErrorBase as exc:
        if query and not isinstance(exc, IndexUnavailableError):
            raise IndexUnavailableError("Local query embedding returned an invalid vector.") from exc
        raise
    except Exception as exc:
        message = (
            "Local query embedding failed." if query else "Local embedding failed; the previous index was preserved."
        )
        error = IndexUnavailableError if query else IndexBuildError
        raise error(message) from exc


def _parse_document(path: Path, raw: str) -> tuple[str, str, list[str], str]:
    lines = raw.splitlines()
    if len(lines) < 4:
        raise IndexBuildError(f"{path.name}: expected title, URL, a blank line, and at least one paragraph.")
    title, url = lines[0].strip(), lines[1].strip()
    if not title:
        raise IndexBuildError(f"{path.name}: title is empty.")
    if not url:
        raise IndexBuildError(f"{path.name}: source URL is empty.")
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise IndexBuildError(f"{path.name}: source URL must be absolute HTTP(S).")
    if lines[2].strip():
        raise IndexBuildError(f"{path.name}: expected a blank line after the URL.")
    paragraphs = [part.strip() for part in re.split(r"\n\s*\n", "\n".join(lines[3:])) if part.strip()]
    if not paragraphs:
        raise IndexBuildError(f"{path.name}: no usable paragraphs.")
    if not ID_PATTERN.fullmatch(path.stem):
        raise IndexBuildError(f"{path.name}: filename stem must be a stable ASCII document ID.")
    return path.stem, title, paragraphs, url


def _collect_passages(documents_dir: Path) -> tuple[list[Passage], str]:
    try:
        files = sorted(documents_dir.glob("*.txt"), key=lambda item: item.name)
    except OSError as exc:
        raise IndexBuildError(f"Cannot enumerate document directory {documents_dir}.") from exc
    if not documents_dir.is_dir():
        raise IndexBuildError(f"Document directory does not exist: {documents_dir}.")
    if not files:
        # An explicit empty build is useful after the owner removes all sources.
        return [], hashlib.sha256(b"").hexdigest()
    passages: list[Passage] = []
    digest = hashlib.sha256()
    for path in files:
        try:
            raw_bytes = path.read_bytes()
            raw = raw_bytes.decode("utf-8")
        except (OSError, UnicodeError) as exc:
            raise IndexBuildError(f"{path.name}: cannot read as UTF-8 text.") from exc
        doc_id, title, paragraphs, url = _parse_document(path, raw)
        digest.update(path.name.encode("utf-8") + b"\0")
        digest.update(raw_bytes + b"\0")
        content_digest = hashlib.sha256(raw_bytes).hexdigest()[:16]
        for ordinal, text in enumerate(paragraphs, start=1):
            passages.append(Passage(f"{doc_id}:{content_digest}:{ordinal:04d}", doc_id, title, url, text))
    return passages, digest.hexdigest()


def _atomic_save(path: Path, arrays: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_name: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w+b", prefix=f".{path.name}.", suffix=".tmp", dir=path.parent, delete=False
        ) as handle:
            temp_name = handle.name
            np.savez(handle, **arrays)
            handle.flush()
            os.fsync(handle.fileno())
        # Validate the exact bytes before replacing the last known-good index.
        with np.load(temp_name, allow_pickle=False) as archive:
            _validate_archive(archive)
        os.replace(temp_name, path)
        temp_name = None
    except Exception as exc:
        if temp_name:
            try:
                Path(temp_name).unlink(missing_ok=True)
            except OSError:
                pass
        if isinstance(exc, IndexErrorBase):
            raise
        raise IndexBuildError("Could not write the new index; the previous index was preserved.") from exc


def _validate_archive(archive: Any) -> tuple[np.ndarray, dict[str, np.ndarray], str]:
    required = {
        "format",
        "model_name",
        "model_revision",
        "model_fingerprint",
        "dimension",
        "input_digest",
        "vectors",
        "chunk_id",
        "doc_id",
        "title",
        "url",
        "text",
    }
    if not required.issubset(set(archive.files)):
        raise IndexUnavailableError("Index archive is missing required fields.")
    try:
        format_version = int(archive["format"].item())
        model_name = str(archive["model_name"].item())
        revision = str(archive["model_revision"].item())
        fingerprint = str(archive["model_fingerprint"].item())
        dimension = int(archive["dimension"].item())
        input_digest = str(archive["input_digest"].item())
        vectors = np.asarray(archive["vectors"], dtype=np.float32)
        meta = {name: np.asarray(archive[name]) for name in ("chunk_id", "doc_id", "title", "url", "text")}
    except Exception as exc:
        raise IndexUnavailableError("Index archive metadata is malformed.") from exc
    if format_version != INDEX_FORMAT or model_name != MODEL_NAME or revision != MODEL_REVISION:
        raise IndexUnavailableError("Index archive format or encoder revision is unsupported.")
    if fingerprint and not re.fullmatch(r"[0-9a-f]{64}", fingerprint):
        raise IndexUnavailableError("Index encoder fingerprint is invalid.")
    if vectors.shape[0] and not fingerprint:
        raise IndexUnavailableError("Nonempty index is missing its encoder fingerprint.")
    if dimension != VECTOR_DIMENSION or not re.fullmatch(r"[0-9a-f]{64}", input_digest):
        raise IndexUnavailableError("Index archive dimension or source digest is invalid.")
    if vectors.ndim != 2 or vectors.shape[1] != dimension or not np.isfinite(vectors).all():
        raise IndexUnavailableError("Index vectors have an invalid shape or non-finite values.")
    if vectors.shape[0] and (
        np.any(np.linalg.norm(vectors, axis=1) == 0) or not np.allclose(np.linalg.norm(vectors, axis=1), 1, atol=1e-4)
    ):
        raise IndexUnavailableError("Index vectors must be nonzero normalized rows.")
    n = vectors.shape[0]
    if any(values.ndim != 1 or len(values) != n or values.dtype.kind not in "US" for values in meta.values()):
        raise IndexUnavailableError("Index metadata is not aligned safe Unicode data.")
    ids = [str(item) for item in meta["chunk_id"]]
    if len(set(ids)) != len(ids) or any(not item for item in ids):
        raise IndexUnavailableError("Index chunk IDs must be nonempty and unique.")
    if any(not str(item) for name in ("doc_id", "title", "url", "text") for item in meta[name]):
        raise IndexUnavailableError("Index metadata contains an empty field.")
    for url in meta["url"]:
        parsed = urllib.parse.urlsplit(str(url))
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise IndexUnavailableError("Index contains a non-HTTP(S) source URL.")
    return vectors, meta, fingerprint


def verified_index_digest(path: Path, model_cache: Path) -> str:
    """Identify a nonempty archive that matches its local encoder files."""
    with path.open("rb") as stream:
        with np.load(stream, allow_pickle=False) as archive:
            vectors, _, fingerprint = _validate_archive(archive)
        if not len(vectors):
            raise IndexUnavailableError("The evaluation index contains no passages.")
        _, local_fingerprint = _local_model_artifact(model_cache)
        if local_fingerprint != fingerprint:
            raise IndexUnavailableError("The evaluation index differs from its local encoder.")
        stream.seek(0)
        return hashlib.file_digest(stream, "sha256").hexdigest()


def build_index(
    documents_dir: Path = RAG_DOCUMENTS_DIR,
    index_path: Path = RAG_INDEX_PATH,
    model_cache: Path = RAG_MODEL_CACHE,
    *,
    encoder: Any | None = None,
) -> int:
    """Build and atomically replace the local index. Returns passage count."""
    passages, input_digest = _collect_passages(Path(documents_dir))
    model_fingerprint = ""
    vectors = np.empty((0, VECTOR_DIMENSION), dtype=np.float32)
    if passages:
        artifact_path, model_fingerprint = _local_model_artifact(Path(model_cache))
        if encoder is None:
            encoder = _new_encoder(Path(model_cache), artifact_path)
        tokenizer = _load_tokenizer(artifact_path / "tokenizer.json")
        texts_for_check = [f"{p.title}\n{p.text}" for p in passages]
        counts = _token_count(encoder, texts_for_check, tokenizer)
        oversized = [p.chunk_id for p, count in zip(passages, counts, strict=True) if count > 512]
        if oversized:
            raise IndexBuildError(
                f"Passages exceed the 512-token encoder window; split these paragraphs: {', '.join(oversized)}."
            )
        vectors = _embedding_rows(encoder, texts_for_check)
    arrays = {
        "format": np.asarray(INDEX_FORMAT, dtype=np.int64),
        "model_name": np.asarray(MODEL_NAME),
        "model_revision": np.asarray(MODEL_REVISION),
        "model_fingerprint": np.asarray(model_fingerprint),
        "dimension": np.asarray(VECTOR_DIMENSION, dtype=np.int64),
        "input_digest": np.asarray(input_digest),
        "vectors": vectors,
        "chunk_id": np.asarray([p.chunk_id for p in passages], dtype=np.str_),
        "doc_id": np.asarray([p.doc_id for p in passages], dtype=np.str_),
        "title": np.asarray([p.title for p in passages], dtype=np.str_),
        "url": np.asarray([p.url for p in passages], dtype=np.str_),
        "text": np.asarray([p.text for p in passages], dtype=np.str_),
    }
    _atomic_save(Path(index_path), arrays)
    return len(passages)


class KnowledgeIndex:
    """Read-only exact cosine search over a validated local NumPy archive."""

    def __init__(
        self,
        vectors: Any = None,
        records: Sequence[dict[str, str]] | None = None,
        encoder: Any = None,
        min_score: float | None = RAG_MIN_SCORE,
        *,
        model_revision: str | None = None,
    ) -> None:
        self.min_score = min_score
        self.enabled = min_score is not None
        self.encoder = None
        self.model_revision = model_revision
        self.tokenizer: Any = None
        self.vectors = np.empty((0, VECTOR_DIMENSION), dtype=np.float32)
        self.records: list[dict[str, str]] = []
        if not self.enabled:
            return
        if min_score is not None and (not math.isfinite(min_score) or not -1 <= min_score <= 1):
            raise ValueError("min_score must be finite and from -1 to 1")
        self.vectors = _normalize_rows(vectors, len(records or []), VECTOR_DIMENSION)
        self.records = [dict(record) for record in records or []]
        if len(self.records) != self.vectors.shape[0]:
            raise IndexUnavailableError("Index records do not match vector count.")
        self.encoder = encoder
        if self.records and self.encoder is None:
            raise IndexUnavailableError("A local query encoder is required for a nonempty index.")

    @classmethod
    def load(
        cls,
        index_path: Path = RAG_INDEX_PATH,
        model_cache: Path = RAG_MODEL_CACHE,
        min_score: float | None = RAG_MIN_SCORE,
        *,
        encoder: Any | None = None,
    ) -> KnowledgeIndex:
        # Crucially, absent owner calibration disables retrieval before reading
        # the archive or initializing any tokenizer/model files.
        if min_score is None:
            return cls(min_score=None)
        if not math.isfinite(min_score) or not -1 <= min_score <= 1:
            raise ValueError("min_score must be finite and from -1 to 1")
        path = Path(index_path)
        try:
            with np.load(path, allow_pickle=False) as archive:
                vectors, meta, validated_fingerprint = _validate_archive(archive)
                revision = str(archive["model_revision"].item())
                fingerprint = validated_fingerprint
        except IndexErrorBase:
            raise
        except (OSError, ValueError, EOFError) as exc:
            raise IndexUnavailableError(f"Local evidence index is unavailable or invalid: {path}.") from exc
        if vectors.shape[0] == 0:
            return cls(vectors, [], None, min_score, model_revision=revision)
        artifact_path, local_fingerprint = _local_model_artifact(Path(model_cache))
        if local_fingerprint != fingerprint:
            raise IndexUnavailableError(
                "The checked local encoder files differ from the indexed revision; rebuild is required."
            )
        if encoder is None:
            encoder = _new_encoder(Path(model_cache), artifact_path)
        tokenizer = _load_tokenizer(artifact_path / "tokenizer.json")
        records = [
            {name: str(meta[name][i]) for name in ("chunk_id", "doc_id", "title", "url", "text")}
            for i in range(len(meta["chunk_id"]))
        ]
        index = cls(vectors, records, encoder, min_score, model_revision=revision)
        index.tokenizer = tokenizer
        return index

    @staticmethod
    def _query(question: str, region_labels: Sequence[str]) -> str:
        if not isinstance(question, str) or not question.strip() or len(question) > MAX_QUESTION_CHARS:
            raise QueryTooLongError(f"Question must contain 1 to {MAX_QUESTION_CHARS} characters.")
        if isinstance(region_labels, (str, bytes)) or len(region_labels) > MAX_REGION_LABELS:
            raise QueryTooLongError("Too many region labels for local retrieval.")
        labels: list[str] = []
        for label in region_labels:
            if not isinstance(label, str) or len(label) > MAX_REGION_LABEL_CHARS:
                raise QueryTooLongError("A region label exceeds the local retrieval limit.")
            cleaned = label.strip()
            if cleaned:
                labels.append(cleaned)
        query = question.strip()
        if labels:
            query += "\nRegion labels: " + ", ".join(labels)
        if len(query) > MAX_QUERY_CHARS:
            raise QueryTooLongError("Combined question and region labels exceed the local retrieval limit.")
        return query

    def search(self, question: str, region_labels: Sequence[str] = ()) -> list[dict[str, Any]]:
        """Return up to three distinct hits meeting the owner-set score floor."""
        query = self._query(question, region_labels)
        if not self.enabled or not self.records or self.min_score is None:
            return []
        if self.encoder is None:
            raise IndexUnavailableError("Local query encoder is unavailable.")
        if _token_count(self.encoder, [query], self.tokenizer)[0] > 512:
            raise QueryTooLongError("Question exceeds the 512-token local encoder window.")
        query_vector = _embedding_rows(self.encoder, [query], query=True)[0]
        scores = self.vectors @ query_vector
        order = sorted(range(len(scores)), key=lambda i: (-float(scores[i]), self.records[i]["chunk_id"]))
        seen_text: set[str] = set()
        hits: list[dict[str, Any]] = []
        for i in order:
            score = float(scores[i])
            record = self.records[i]
            chunk_id = record["chunk_id"]
            normalized_text = " ".join(record["text"].split()).casefold()
            if score < self.min_score or normalized_text in seen_text:
                continue
            seen_text.add(normalized_text)
            hits.append(
                {
                    "chunk_id": chunk_id,
                    "title": record["title"],
                    "url": record["url"],
                    "text": record["text"],
                    "score": score,
                }
            )
            if len(hits) == 3:
                break
        return hits


def inspect_index(
    question: str,
    *,
    index_path: Path = RAG_INDEX_PATH,
    model_cache: Path = RAG_MODEL_CACHE,
) -> list[dict[str, Any]]:
    """Inspect raw ranked scores independent of RAG_MIN_SCORE."""
    index = KnowledgeIndex.load(index_path, model_cache, min_score=-1.0)
    return index.search(question)


def _read_inspect_question(stream: Any) -> str:
    question = stream.read(MAX_QUESTION_CHARS + 1)
    if len(question) > MAX_QUESTION_CHARS:
        raise QueryTooLongError(f"Inspection question is limited to {MAX_QUESTION_CHARS} characters.")
    if not question.strip():
        raise QueryTooLongError("Inspection question cannot be empty.")
    return question.strip()


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Build or inspect the local MedAssist evidence index.")
    commands = parser.add_subparsers(dest="command", required=True)
    build = commands.add_parser("build", help="rebuild from owner-provided local .txt documents")
    build.add_argument("--documents", type=Path, default=RAG_DOCUMENTS_DIR)
    build.add_argument("--index", type=Path, default=RAG_INDEX_PATH)
    build.add_argument("--model-cache", type=Path, default=RAG_MODEL_CACHE)
    inspect = commands.add_parser("inspect", help="rank a bounded stdin question without a provider call")
    inspect.add_argument("--index", type=Path, default=RAG_INDEX_PATH)
    inspect.add_argument("--model-cache", type=Path, default=RAG_MODEL_CACHE)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    try:
        if args.command == "build":
            count = build_index(args.documents, args.index, args.model_cache)
            print(f"Built local index with {count} passages at {args.index}.")
            return 0
        question = _read_inspect_question(sys.stdin)
        hits = inspect_index(question, index_path=args.index, model_cache=args.model_cache)
        if not hits:
            print("No passages found in the local index.")
            return 0
        for rank, hit in enumerate(hits, start=1):
            excerpt = " ".join(hit["text"].split())[:280]
            print(f"{rank}. {hit['chunk_id']} score={hit['score']:.6f} title={hit['title']}")
            print(f"   {hit['url']}\n   {excerpt}")
        return 0
    except (IndexErrorBase, OSError, ValueError) as exc:
        print(f"Index error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
