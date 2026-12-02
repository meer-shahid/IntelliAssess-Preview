"""
LLM Provider abstraction layer for IntelliAssess.
Allows swapping between OpenAI and Ollama via environment configuration.
"""

from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional
import logging

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Base abstract provider
# ---------------------------------------------------------------------------
class LLMProvider(ABC):
    """Abstract base for all LLM providers."""

    @abstractmethod
    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        response_schema: Optional[Dict] = None,
        temperature: float = 0.7,
        max_tokens: int = 2000,
    ) -> Dict[str, Any]:
        """Generate structured JSON output from the LLM."""
        raise NotImplementedError

    @abstractmethod
    async def get_embedding(self, text: str) -> List[float]:
        """Return an embedding vector for the given text."""
        raise NotImplementedError

# ---------------------------------------------------------------------------
# Error classes
# ---------------------------------------------------------------------------
class LLMUnavailableError(RuntimeError):
    """Raised when the configured LLM provider is unavailable or mis‑configured."""
    def __init__(self, message: str, metadata: Optional[Dict[str, Any]] = None):
        super().__init__(message)
        self.metadata = metadata or {}

class LLMResponseError(ValueError):
    """Raised when the LLM returns malformed or unusable output."""
    def __init__(self, message: str, metadata: Optional[Dict[str, Any]] = None):
        super().__init__(message)
        self.metadata = metadata or {}


class LLMTimeoutError(LLMResponseError):
    """A single request stalled or exceeded its time cap. Retryable (the server is reachable)."""


def _extract_json_object(content: str) -> Any:
    """Parse JSON from model output, tolerating ```json fences or leading/trailing prose."""
    import json
    text = (content or "").strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
        text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            return json.loads(text[start:end + 1])
        raise

# ---------------------------------------------------------------------------
# Ollama provider
# ---------------------------------------------------------------------------
class OllamaProvider(LLMProvider):
    """Provider that talks to a local Ollama server via its REST API."""

    def __init__(self):
        from config.settings import settings
        self.provider_name = "ollama"
        # Settings already provide defaults; we trust them.
        self.base_url = (settings.OLLAMA_BASE_URL or "http://localhost:11434").rstrip('/')
        self.model = (settings.OLLAMA_MODEL or "").strip()
        if not self.model:
            raise LLMUnavailableError(
                "Ollama model not configured via OLLAMA_MODEL env variable.",
                metadata={
                    "provider": self.provider_name,
                    "model": self.model,
                    "api_request_made": False,
                    "api_request_succeeded": False,
                    "fallback_invoked": False,
                    "fallback_reason": "Missing OLLAMA_MODEL configuration.",
                    "token_usage": None,
                    "request_duration_seconds": 0.0,
                },
            )
        self.num_ctx = int(getattr(settings, "OLLAMA_NUM_CTX", 4096))
        self.keep_alive = getattr(settings, "OLLAMA_KEEP_ALIVE", "30m")
        self.idle_timeout = float(getattr(settings, "OLLAMA_IDLE_TIMEOUT", 180.0))
        self.request_timeout = float(getattr(settings, "OLLAMA_REQUEST_TIMEOUT", 420.0))
        import httpx
        # `read` is an *inactivity* timeout because responses are streamed: a slow-but-progressing
        # CPU generation never trips it, while a stalled server does.
        self.client = httpx.AsyncClient(
            timeout=httpx.Timeout(connect=10.0, read=self.idle_timeout, write=30.0, pool=10.0)
        )

    def is_configured(self) -> bool:
        return bool(self.base_url and self.model)

    def _meta(self, **overrides) -> Dict[str, Any]:
        meta = {
            "provider": self.provider_name,
            "model": self.model,
            "api_request_made": True,
            "api_request_succeeded": False,
            "fallback_invoked": False,
            "fallback_reason": None,
            "token_usage": None,
            "request_duration_seconds": 0.0,
        }
        meta.update(overrides)
        return meta

    async def check_health(self) -> Dict[str, Any]:
        """Verify the Ollama server is reachable and the configured model is installed."""
        import time
        t0 = time.time()
        try:
            resp = await self.client.get(f"{self.base_url}/api/tags", timeout=10.0)
            resp.raise_for_status()
            names = [m.get("name", "") for m in resp.json().get("models", [])]
        except Exception as e:
            raise LLMUnavailableError(
                f"Ollama server not reachable at {self.base_url}: {e}. Start it with 'ollama serve' "
                f"(an 'address already in use' error from that command means it is already running).",
                metadata=self._meta(api_request_made=False, fallback_reason=f"Server unreachable: {e}"),
            )
        wanted = self.model if ":" in self.model else f"{self.model}:latest"
        if wanted not in names and self.model not in names:
            raise LLMUnavailableError(
                f"Ollama model '{self.model}' is not installed (installed: {names}). Run: ollama pull {self.model}",
                metadata=self._meta(api_request_made=False, fallback_reason="Model not installed."),
            )
        return {"reachable": True, "model_installed": True, "installed_models": names,
                "latency_seconds": round(time.time() - t0, 3)}

    async def aclose(self) -> None:
        try:
            await self.client.aclose()
        except Exception:
            pass

    async def get_embedding(self, text: str) -> List[float]:
        """Ollama does not provide embeddings – return a zero vector matching the configured dimension."""
        from config.settings import settings
        dim = getattr(settings, "EMBEDDING_DIMENSION", 1536)
        return [0.0] * dim

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        response_schema: Optional[Dict] = None,
        temperature: float = 0.7,
        max_tokens: int = 2000,
    ) -> Dict[str, Any]:
        """
        Streamed /api/chat call.
        - temperature / max_tokens are sent inside `options` (Ollama ignores them at top level);
          max_tokens maps to `num_predict`, which bounds generation time.
        - A full JSON schema (one with "properties") is passed as `format` so the grammar
          constrains output; otherwise plain JSON mode is used.
        - Raises LLMTimeoutError (retryable) on stall/time-cap, LLMResponseError on truncated or
          malformed output, LLMUnavailableError when the server cannot be reached.
        """
        import json, time
        import httpx
        if not self.is_configured():
            raise LLMUnavailableError(
                "Ollama provider is not properly configured.",
                metadata=self._meta(api_request_made=False, fallback_reason="Provider not properly configured."),
            )

        fmt: Any = "json"
        if isinstance(response_schema, dict) and response_schema.get("properties"):
            fmt = response_schema

        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "stream": True,
            "format": fmt,
            "keep_alive": self.keep_alive,
            "options": {
                "num_ctx": self.num_ctx,
                "num_predict": int(max_tokens),
                "temperature": float(temperature),
            },
        }

        t0 = time.time()
        parts: List[str] = []
        final: Dict[str, Any] = {}
        try:
            async with self.client.stream("POST", f"{self.base_url}/api/chat", json=payload) as response:
                if response.status_code != 200:
                    body = (await response.aread()).decode("utf-8", "replace")[:500]
                    raise LLMUnavailableError(
                        f"Ollama API request failed with status {response.status_code}: {body}",
                        metadata=self._meta(request_duration_seconds=round(time.time() - t0, 3)),
                    )
                async for line in response.aiter_lines():
                    if not line.strip():
                        continue
                    chunk = json.loads(line)
                    if chunk.get("error"):
                        raise LLMResponseError(f"Ollama error: {chunk['error']}", metadata=self._meta())
                    parts.append(chunk.get("message", {}).get("content", ""))
                    if chunk.get("done"):
                        final = chunk
                        break
                    if time.time() - t0 > self.request_timeout:
                        raise LLMTimeoutError(
                            f"Ollama request exceeded the {self.request_timeout:.0f}s cap "
                            f"({len(parts)} chunks received) — output is likely runaway.",
                            metadata=self._meta(request_duration_seconds=round(time.time() - t0, 3)),
                        )
        except (LLMUnavailableError, LLMResponseError):
            raise
        except (httpx.ReadTimeout, httpx.WriteTimeout, httpx.PoolTimeout) as e:
            duration = round(time.time() - t0, 3)
            raise LLMTimeoutError(
                f"Ollama stalled: no output for {self.idle_timeout:.0f}s ({self.provider_name}/{self.model}, "
                f"after {duration}s): {type(e).__name__}",
                metadata=self._meta(request_duration_seconds=duration, fallback_reason="Stalled request"),
            )
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.RemoteProtocolError) as e:
            duration = round(time.time() - t0, 3)
            logger.error(f"Ollama connection failed after {duration}s: {e}")
            raise LLMUnavailableError(
                f"Ollama API request failed ({self.provider_name}/{self.model}) after {duration}s: "
                f"{type(e).__name__}: {e}",
                metadata=self._meta(request_duration_seconds=duration, fallback_reason=f"Connection failed: {e}"),
            )
        except Exception as e:
            duration = round(time.time() - t0, 3)
            logger.error(f"Ollama API call failed after {duration}s: {type(e).__name__}: {e}")
            raise LLMUnavailableError(
                f"Ollama API request failed ({self.provider_name}/{self.model}) after {duration}s: "
                f"{type(e).__name__}: {e}",
                metadata=self._meta(request_duration_seconds=duration, fallback_reason=f"API request failed: {e}"),
            )

        duration = round(time.time() - t0, 3)
        prompt_tokens = final.get("prompt_eval_count")
        completion_tokens = final.get("eval_count")
        eval_ns = final.get("eval_duration") or 0
        meta = self._meta(
            api_request_succeeded=True,
            request_duration_seconds=duration,
            token_usage={
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": (prompt_tokens or 0) + (completion_tokens or 0),
                "generation_tokens_per_second": round(completion_tokens / (eval_ns / 1e9), 2)
                if completion_tokens and eval_ns else None,
            },
            done_reason=final.get("done_reason"),
        )
        content = "".join(parts)
        if not content.strip():
            meta["api_request_succeeded"] = False
            raise LLMResponseError("Ollama returned empty content.", metadata=meta)
        if final.get("done_reason") == "length":
            meta["api_request_succeeded"] = False
            raise LLMResponseError(
                f"Ollama output truncated at num_predict={max_tokens} tokens (model did not finish).",
                metadata=meta,
            )
        try:
            parsed = _extract_json_object(content)
        except json.JSONDecodeError as e:
            logger.error(f"Failed to parse Ollama JSON response: {e}\nContent: {content[:500]}")
            meta["api_request_succeeded"] = False
            raise LLMResponseError(f"Ollama returned invalid JSON: {e}", metadata=meta)
        if isinstance(parsed, dict):
            parsed["_llm_metadata"] = meta
        return parsed

# ---------------------------------------------------------------------------
# OpenAI provider
# ---------------------------------------------------------------------------
class OpenAIProvider(LLMProvider):
    """Provider using the official OpenAI SDK (or compatible API)."""

    def __init__(self):
        # Lazy import of OpenAI SDK; avoid ImportError if the package is not installed and Ollama is used.
        try:
            from openai import AsyncOpenAI  # type: ignore
        except Exception as e:
            # OpenAI SDK not available; defer error until actually needed.
            raise ImportError("OpenAIProvider requires the 'openai' package, which is not installed.")
        from config.settings import settings
        self.provider_name = "openai"
        self.api_key = (settings.OPENAI_API_KEY or "").strip()
        self.base_url = (settings.OPENAI_BASE_URL or "").strip() or None
        client_kwargs: Dict[str, Any] = {
            "api_key": self.api_key if self.api_key else "sk-placeholder-key",
            "timeout": 90.0,
        }
        if self.base_url:
            client_kwargs["base_url"] = self.base_url
        self.client = AsyncOpenAI(**client_kwargs)
        self.model = settings.OPENAI_MODEL
        self.embedding_model = settings.OPENAI_EMBEDDING_MODEL


    def is_configured(self) -> bool:
        if not self.api_key:
            return False
        lower = self.api_key.lower()
        if lower.startswith("sk-your-openai") or "placeholder" in lower or lower == "none":
            return False
        return True

    async def get_embedding(self, text: str) -> List[float]:
        if self.api_key and not self.api_key.lower().startswith("sk-your-openai"):
            try:
                response = await self.client.embeddings.create(model=self.embedding_model, input=text)
                return response.data[0].embedding
            except Exception as e:
                logger.warning(f"OpenAI embedding call failed: {e}. Returning zero vector.")
        # Fallback zero vector
        from config.settings import settings
        dim = getattr(settings, "EMBEDDING_DIMENSION", 1536)
        return [0.0] * dim

    async def generate_structured(
        self,
        system_prompt: str,
        user_prompt: str,
        response_schema: Optional[Dict] = None,
        temperature: float = 0.7,
        max_tokens: int = 2000,
    ) -> Dict[str, Any]:
        import json, time
        if not self.is_configured():
            meta = {
                "provider": self.provider_name,
                "model": self.model,
                "api_request_made": False,
                "api_request_succeeded": False,
                "fallback_invoked": False,
                "fallback_reason": "OPENAI_API_KEY is not configured (empty or placeholder key).",
                "token_usage": None,
                "request_duration_seconds": 0.0,
            }
            raise LLMUnavailableError(
                f"LLM API request not made: OPENAI_API_KEY missing (provider={self.provider_name}, model={self.model}).",
                metadata=meta,
            )
        t0 = time.time()
        try:
            messages = [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ]
            kwargs: Dict[str, Any] = {
                "model": self.model,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
            }
            if response_schema:
                kwargs["response_format"] = {"type": "json_object"}
            response = await self.client.chat.completions.create(**kwargs)
            duration = round(time.time() - t0, 3)
            content = response.choices[0].message.content if response.choices else None
            usage_dict = None
            if getattr(response, "usage", None):
                usage_dict = {
                    "prompt_tokens": getattr(response.usage, "prompt_tokens", None),
                    "completion_tokens": getattr(response.usage, "completion_tokens", None),
                    "total_tokens": getattr(response.usage, "total_tokens", None),
                }
            meta = {
                "provider": self.provider_name,
                "model": self.model,
                "api_request_made": True,
                "api_request_succeeded": True,
                "fallback_invoked": False,
                "fallback_reason": None,
                "token_usage": usage_dict,
                "request_duration_seconds": duration,
            }
            if not content:
                meta["api_request_succeeded"] = False
                raise LLMResponseError("LLM returned empty response content.", metadata=meta)
            try:
                parsed = json.loads(content)
            except json.JSONDecodeError as e:
                logger.error(f"Failed to parse LLM JSON response: {e}\nContent: {content[:500]}")
                meta["api_request_succeeded"] = False
                raise LLMResponseError(f"LLM returned invalid JSON: {e}", metadata=meta)
            if isinstance(parsed, dict):
                parsed["_llm_metadata"] = meta
            return parsed
        except (LLMUnavailableError, LLMResponseError):
            raise
        except Exception as e:
            duration = round(time.time() - t0, 3)
            logger.error(f"OpenAI API call failed after {duration}s: {e}")
            meta = {
                "provider": self.provider_name,
                "model": self.model,
                "api_request_made": True,
                "api_request_succeeded": False,
                "fallback_invoked": False,
                "fallback_reason": f"API request failed: {e}",
                "token_usage": None,
                "request_duration_seconds": duration,
            }
            raise LLMUnavailableError(
                f"LLM API request failed ({self.provider_name}/{self.model}) after {duration}s: {e}",
                metadata=meta,
            )

# ---------------------------------------------------------------------------
# Factory
# ---------------------------------------------------------------------------
def get_llm_provider() -> LLMProvider:
    """Return an instantiated provider based on the LLM_PROVIDER setting."""
    from config.settings import settings
    provider_map = {
        "ollama": OllamaProvider,
        "openai": OpenAIProvider,
    }
    provider_class = provider_map.get(settings.LLM_PROVIDER.lower())
    if not provider_class:
        raise ValueError(
            f"Unknown LLM provider: '{settings.LLM_PROVIDER}'. Supported: {list(provider_map.keys())}"
        )
    logger.info(f"Using LLM provider: {settings.LLM_PROVIDER}")
    return provider_class()
