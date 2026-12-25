from pathlib import Path

from fastembed import TextEmbedding
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, PointStruct, VectorParams
from rank_bm25 import BM25Okapi

from app.config import Settings
from app.engine.state import PolicyCitation
from app.rag.corpus_loader import PolicyChunk, load_policy_chunks
from app.rag.tokenizer import tokenize_policy_text

COLLECTION_NAME = "desh_policy_chunks"
DEFAULT_CANDIDATES = 8
CATEGORY_BOOST = 0.005


class HybridPolicyRetriever:
    def __init__(
        self,
        policies_dir: Path | str,
        qdrant_path: Path | str,
        settings: Settings | None = None,
    ) -> None:
        self.policies_dir = Path(policies_dir)
        self.qdrant_path = Path(qdrant_path)
        self.settings = settings or Settings()
        self._chunks: list[PolicyChunk] = []
        self._bm25: BM25Okapi | None = None
        self._embedder: TextEmbedding | None = None
        self._qdrant: QdrantClient | None = None

    def initialize(self) -> None:
        self._chunks, digest = load_policy_chunks(self.policies_dir)
        if not self._chunks:
            raise ValueError(f"No policy chunks found in {self.policies_dir}")

        tokenized_docs = [
            tokenize_policy_text(f"{chunk.policy_code} {chunk.category} {chunk.title} {chunk.content}")
            for chunk in self._chunks
        ]
        self._bm25 = BM25Okapi(tokenized_docs)

        self.qdrant_path.mkdir(parents=True, exist_ok=True)
        self._qdrant = QdrantClient(path=str(self.qdrant_path))
        self._embedder = TextEmbedding(model_name="BAAI/bge-small-en-v1.5")

        manifest_path = self.qdrant_path / "corpus.sha256"
        cached_digest = manifest_path.read_text(encoding="utf-8").strip() if manifest_path.exists() else ""
        if cached_digest == digest and self._qdrant.collection_exists(COLLECTION_NAME):
            return

        texts = [
            f"{chunk.policy_code} {chunk.category} {chunk.title}\n{chunk.content}"
            for chunk in self._chunks
        ]
        vectors = [vector.tolist() for vector in self._embedder.embed(texts)]
        if self._qdrant.collection_exists(COLLECTION_NAME):
            self._qdrant.delete_collection(COLLECTION_NAME)
        self._qdrant.create_collection(
            collection_name=COLLECTION_NAME,
            vectors_config=VectorParams(size=len(vectors[0]), distance=Distance.COSINE),
        )
        points = [
            PointStruct(
                id=index,
                vector=vector,
                payload={"chunk_index": index, "policy_code": chunk.policy_code},
            )
            for index, (vector, chunk) in enumerate(zip(vectors, self._chunks))
        ]
        self._qdrant.upsert(collection_name=COLLECTION_NAME, points=points, wait=True)
        manifest_path.write_text(digest, encoding="utf-8")

    def _dense_hits(self, query: str, limit: int) -> list[tuple[int, float]]:
        assert self._qdrant is not None and self._embedder is not None
        query_vector = next(iter(self._embedder.embed([query]))).tolist()
        response = self._qdrant.query_points(
            collection_name=COLLECTION_NAME,
            query=query_vector,
            limit=limit,
            with_payload=True,
        )
        hits: list[tuple[int, float]] = []
        for point in response.points:
            payload = point.payload or {}
            hits.append((int(payload["chunk_index"]), float(point.score)))
        return hits

    def _sparse_hits(self, query: str, limit: int) -> list[int]:
        assert self._bm25 is not None
        query_tokens = tokenize_policy_text(query)
        if not query_tokens:
            return []
        scores = self._bm25.get_scores(query_tokens)
        ranked = sorted(
            ((index, float(score)) for index, score in enumerate(scores) if score > 0),
            key=lambda item: item[1],
            reverse=True,
        )
        return [index for index, _score in ranked[:limit]]

    def search(self, query: str, category: str | None = None, top_k: int = 4) -> list[PolicyCitation]:
        if self._qdrant is None or self._bm25 is None:
            raise RuntimeError("HybridPolicyRetriever.initialize() must be called before search()")

        dense_hits = self._dense_hits(query, DEFAULT_CANDIDATES)
        sparse_hits = self._sparse_hits(query, DEFAULT_CANDIDATES)

        dense_ranks: dict[int, int] = {}
        sparse_ranks: dict[int, int] = {}
        fused: dict[int, float] = {}

        rrf_k = self.settings.rrf_k
        for rank, (index, _score) in enumerate(dense_hits, start=1):
            dense_ranks[index] = rank
            fused[index] = fused.get(index, 0.0) + self.settings.rrf_dense_weight / (rrf_k + rank)
        for rank, index in enumerate(sparse_hits, start=1):
            sparse_ranks[index] = rank
            fused[index] = fused.get(index, 0.0) + self.settings.rrf_sparse_weight / (rrf_k + rank)

        for index in fused:
            chunk = self._chunks[index]
            if category and chunk.category in {category, "General"}:
                fused[index] += CATEGORY_BOOST

        ranked = sorted(fused.items(), key=lambda item: item[1], reverse=True)[:top_k]
        citations: list[PolicyCitation] = []
        for index, score in ranked:
            chunk = self._chunks[index]
            excerpt = chunk.content.replace("\n", " ").strip()[:240]
            citations.append(
                PolicyCitation(
                    policy_code=chunk.policy_code,
                    category=chunk.category,
                    title=chunk.title,
                    window_hours=chunk.window_hours,
                    rrf_score=score,
                    dense_rank=dense_ranks.get(index),
                    sparse_rank=sparse_ranks.get(index),
                    excerpt=excerpt,
                )
            )
        return citations
