import hashlib
import re
from pathlib import Path

from pydantic import BaseModel


class PolicyChunk(BaseModel):
    chunk_id: str
    policy_code: str
    category: str
    title: str
    window_hours: int | None
    eligible_actions: list[str]
    content: str


_BLOCK_RE = re.compile(
    r"^---\s*$\n(.*?)\n^---\s*$\n(.*?)(?=^---\s*$|\Z)",
    re.DOTALL | re.MULTILINE,
)


def _parse_meta(meta_text: str) -> dict[str, str]:
    meta: dict[str, str] = {}
    for line in meta_text.splitlines():
        if not line.strip() or ":" not in line:
            continue
        key, value = line.split(":", 1)
        meta[key.strip()] = value.strip()
    return meta


def _parse_window_hours(raw: str | None) -> int | None:
    if raw is None or raw.lower() in {"", "null", "none", "n/a"}:
        return None
    return int(raw)


def load_policy_chunks(policies_dir: Path | str) -> tuple[list[PolicyChunk], str]:
    directory = Path(policies_dir)
    files = sorted(directory.glob("*.md"))
    chunks: list[PolicyChunk] = []
    manifest = hashlib.sha256()

    for file_path in files:
        raw = file_path.read_bytes()
        manifest.update(file_path.name.encode("utf-8"))
        manifest.update(raw)
        text = raw.decode("utf-8").replace("\r\n", "\n")
        for match in _BLOCK_RE.finditer(text):
            meta = _parse_meta(match.group(1))
            content = match.group(2).strip()
            if not meta.get("policy_code"):
                continue
            eligible = [
                action.strip()
                for action in meta.get("eligible_actions", "").split(",")
                if action.strip()
            ]
            chunks.append(
                PolicyChunk(
                    chunk_id=meta["policy_code"],
                    policy_code=meta["policy_code"],
                    category=meta.get("category", "General"),
                    title=meta.get("title", ""),
                    window_hours=_parse_window_hours(meta.get("window_hours")),
                    eligible_actions=eligible,
                    content=content,
                )
            )

    return chunks, manifest.hexdigest()
