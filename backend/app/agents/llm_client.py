import json
import time
from typing import Any, Generic, Protocol, TypeVar

from groq import AsyncGroq
from pydantic import BaseModel

from app.config import Settings, get_settings


class LLMCallMetrics(BaseModel):
    tokens_used: int
    cost_usd: float
    latency_ms: float


T = TypeVar("T", bound=BaseModel)


class LLMCallResult(BaseModel, Generic[T]):
    parsed: T
    metrics: LLMCallMetrics


class LLMOutputError(Exception):
    pass


class LLMClient(Protocol):
    async def complete_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
    ) -> LLMCallResult[T]: ...


class GroqLLMClient:
    MAX_ATTEMPTS = 3

    def __init__(self, settings: Settings | None = None, client: Any | None = None) -> None:
        self.settings = settings or get_settings()
        self._client = client

    def _get_client(self) -> Any:
        if self._client is None:
            if not self.settings.groq_api_key:
                raise LLMOutputError("GROQ_API_KEY is not configured")
            self._client = AsyncGroq(api_key=self.settings.groq_api_key)
        return self._client

    async def complete_json(
        self,
        system_prompt: str,
        user_prompt: str,
        response_model: type[T],
    ) -> LLMCallResult[T]:
        client = self._get_client()
        last_error: Exception | None = None
        total_latency_ms = 0.0

        for _attempt in range(self.MAX_ATTEMPTS):
            start = time.perf_counter()
            try:
                response = await client.chat.completions.create(
                    model=self.settings.groq_model,
                    response_format={"type": "json_object"},
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                )
                total_latency_ms += (time.perf_counter() - start) * 1000.0
                content = response.choices[0].message.content
                parsed = response_model.model_validate(json.loads(content))
                usage = response.usage
                prompt_tokens = int(getattr(usage, "prompt_tokens", 0) or 0)
                completion_tokens = int(getattr(usage, "completion_tokens", 0) or 0)
                tokens_used = prompt_tokens + completion_tokens
                cost_usd = (
                    prompt_tokens * self.settings.groq_input_cost_per_1m
                    + completion_tokens * self.settings.groq_output_cost_per_1m
                ) / 1_000_000
                metrics = LLMCallMetrics(
                    tokens_used=tokens_used,
                    cost_usd=cost_usd,
                    latency_ms=total_latency_ms,
                )
                return LLMCallResult(parsed=parsed, metrics=metrics)
            except Exception as exc:
                total_latency_ms += (time.perf_counter() - start) * 1000.0
                last_error = exc

        raise LLMOutputError(
            f"Failed to obtain valid JSON after {self.MAX_ATTEMPTS} attempts: {last_error}"
        ) from last_error
