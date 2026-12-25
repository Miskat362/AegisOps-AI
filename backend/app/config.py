from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        validate_by_name=True,
    )

    db_path: Path = Field(default=Path("data/aegis_ops.db"), validation_alias="AEGIS_DB_PATH")
    qdrant_path: Path = Field(default=Path("data/qdrant_db"), validation_alias="AEGIS_QDRANT_PATH")
    policies_dir: Path = Field(default=Path("data/policies"), validation_alias="AEGIS_POLICIES_DIR")
    groq_api_key: str = Field(default="", validation_alias="GROQ_API_KEY")
    groq_model: str = Field(default="openai/gpt-oss-120b", validation_alias="GROQ_MODEL")
    groq_input_cost_per_1m: float = Field(default=0.15, validation_alias="GROQ_INPUT_COST_PER_1M")
    groq_output_cost_per_1m: float = Field(default=0.60, validation_alias="GROQ_OUTPUT_COST_PER_1M")
    auto_refund_limit_bdt: float = 5000.0
    fraud_escalation_threshold: int = 60
    rrf_k: int = 60
    rrf_dense_weight: float = 0.45
    rrf_sparse_weight: float = 0.55


def get_settings() -> Settings:
    return Settings()
