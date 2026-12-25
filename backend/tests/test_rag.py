from pathlib import Path
from app.rag.corpus_loader import load_policy_chunks
from app.rag.hybrid_retriever import HybridPolicyRetriever
from app.rag.tokenizer import tokenize_policy_text


def test_tokenizer_preserves_codes_and_numbers() -> None:
    tokens = tokenize_policy_text("Under POL-ELEC-07, report within 48-hour window up to BDT 5,000.")
    assert "pol-elec-07" in tokens
    assert "48" in tokens
    assert "5000" in tokens


def test_hybrid_rag_exact_and_semantic_and_zero_bm25_overlap(tmp_path: Path) -> None:
    policies_dir = Path(__file__).resolve().parents[1] / "data" / "policies"
    chunks, digest = load_policy_chunks(policies_dir)
    assert len(chunks) >= 7
    assert len(digest) == 64

    retriever = HybridPolicyRetriever(policies_dir=policies_dir, qdrant_path=tmp_path / "qdrant")
    retriever.initialize()

    exact_hits = retriever.search("POL-ELEC-07 48-hour rule", category="Electronics", top_k=4)
    assert exact_hits[0].policy_code == "POL-ELEC-07"
    assert exact_hits[0].sparse_rank is not None

    semantic_hits = retriever.search("screen cracked when courier handed over the phone box", category="Electronics", top_k=4)
    assert any(c.policy_code == "POL-ELEC-07" for c in semantic_hits[:2])

    groc_hits = retriever.search("milk arrived sour and spoiled", category="Groceries", top_k=4)
    assert groc_hits[0].policy_code == "POL-GROC-01"

    # Review Focus #5: zero lexical overlap query must still return dense results cleanly
    zero_lex_hits = retriever.search("zzzzqxyz", category=None, top_k=4)
    assert len(zero_lex_hits) == 4
    assert all(c.rrf_score > 0 for c in zero_lex_hits)
