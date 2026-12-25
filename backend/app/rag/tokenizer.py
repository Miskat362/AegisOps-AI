import re

_STOPWORDS = {
    "a", "an", "the", "and", "or", "but", "if", "then", "than", "so", "as",
    "of", "to", "in", "on", "at", "by", "for", "with", "within", "from", "into",
    "up", "out", "over", "under", "is", "are", "was", "were", "be", "been",
    "being", "am", "do", "does", "did", "have", "has", "had", "will", "would",
    "shall", "should", "may", "might", "must", "can", "could", "this", "that",
    "these", "those", "it", "its", "they", "them", "their", "he", "she", "his",
    "her", "we", "our", "you", "your", "i", "me", "my", "not", "no", "any",
    "all", "each", "every", "some", "such", "also", "only", "more", "most",
    "very", "just", "about", "after", "before", "between", "during", "while",
    "where", "when", "which", "who", "whom", "whose", "what", "how", "why",
}

_TOKEN_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")


def tokenize_policy_text(text: str) -> list[str]:
    normalized = text.lower()
    normalized = re.sub(r"(?<=\d),(?=\d)", "", normalized)
    tokens: list[str] = []
    for token in _TOKEN_RE.findall(normalized):
        tokens.append(token)
        if "-" in token:
            tokens.extend(part for part in token.split("-") if part)
    return [token for token in tokens if token not in _STOPWORDS]
