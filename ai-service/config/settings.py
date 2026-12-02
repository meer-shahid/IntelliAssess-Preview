"""
Application configuration for IntelliAssess AI service.
Environment variables are read with defaults, enabling easy overrides.
"""

from pydantic_settings import BaseSettings
from typing import List
import os

class Settings(BaseSettings):
    # Server
    AI_SERVICE_PORT: int = int(os.getenv("AI_SERVICE_PORT", "8000"))

    # LLM Provider (read from environment for dynamic overrides)
    LLM_PROVIDER: str = os.getenv("LLM_PROVIDER", "ollama")

    # Ollama configuration (optional, read from environment)
    OLLAMA_BASE_URL: str = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434")
    OLLAMA_MODEL: str = os.getenv("OLLAMA_MODEL", "")
    # Context window is kept constant across calls: changing num_ctx forces Ollama to reload the model.
    OLLAMA_NUM_CTX: int = int(os.getenv("OLLAMA_NUM_CTX", "4096"))
    # Keep the model resident between per-question calls (avoids ~7s reload per request).
    OLLAMA_KEEP_ALIVE: str = os.getenv("OLLAMA_KEEP_ALIVE", "30m")
    # Streaming inactivity timeout: no token for this long => request is considered stalled.
    OLLAMA_IDLE_TIMEOUT: float = float(os.getenv("OLLAMA_IDLE_TIMEOUT", "180"))
    # Hard wall-clock cap for a single request (each request is small; this only catches runaways).
    OLLAMA_REQUEST_TIMEOUT: float = float(os.getenv("OLLAMA_REQUEST_TIMEOUT", "420"))

    # OpenAI configuration
    OPENAI_API_KEY: str = os.getenv("OPENAI_API_KEY", "")
    OPENAI_BASE_URL: str = os.getenv("OPENAI_BASE_URL", "")
    OPENAI_MODEL: str = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
    OPENAI_EMBEDDING_MODEL: str = os.getenv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small")

    # Embeddings
    EMBEDDING_DIMENSION: int = int(os.getenv("EMBEDDING_DIMENSION", "1536"))

    # Similarity thresholds
    SIMILARITY_THRESHOLD_DUPLICATE: float = float(os.getenv("SIMILARITY_THRESHOLD_DUPLICATE", "0.90"))
    SIMILARITY_THRESHOLD_SIMILAR: float = float(os.getenv("SIMILARITY_THRESHOLD_SIMILAR", "0.75"))

    # Vector store
    VECTOR_STORE_PATH: str = os.getenv("VECTOR_STORE_PATH", "./data/vector_store")

    # Backend URL
    BACKEND_URL: str = os.getenv("BACKEND_URL", "http://localhost:5000")

    # MongoDB (same DB as backend — for persistent job status)
    MONGODB_URI: str = os.getenv("MONGODB_URI", "")

    # Document processing — Algorithm 1
    MAX_FILE_SIZE_MB: int = int(os.getenv("MAX_FILE_SIZE_MB", "100"))
    CHUNK_SIZE: int = int(os.getenv("CHUNK_SIZE", "800"))          # words per chunk
    CHUNK_OVERLAP: int = int(os.getenv("CHUNK_OVERLAP", "100"))   # overlapping words between chunks
    OCR_ENABLED: bool = os.getenv("OCR_ENABLED", "True").lower() == "true"
    OCR_LANGUAGE: str = os.getenv("OCR_LANGUAGE", "eng")
    TESSERACT_CMD: str = os.getenv("TESSERACT_CMD", "")        # path to tesseract binary; if empty, defaults to standard paths or PATH

    # Question generation — Algorithm 2
    MAX_GENERATION_RETRIES: int = int(os.getenv("MAX_GENERATION_RETRIES", "3"))
    GENERATION_TEMPERATURE: float = float(os.getenv("GENERATION_TEMPERATURE", "0.7"))
    GENERATION_MAX_TOKENS: int = int(os.getenv("GENERATION_MAX_TOKENS", "4000"))

    # CORS
    CORS_ORIGINS: str = os.getenv(
        "CORS_ORIGINS",
        '["http://localhost:5173","http://localhost:5000"]',
    )

    class Config:
        import pathlib, os
        # Resolve .env located at the ai-service directory (one level up from config)
        env_file = str(pathlib.Path(__file__).resolve().parents[1] / ".env")
        extra = "ignore"

    def get_cors_origins(self) -> List[str]:
        import json
        try:
            return json.loads(self.CORS_ORIGINS)
        except Exception:
            return ["http://localhost:5173", "http://localhost:5000"]

settings = Settings()

# Ensure vector store directory exists
os.makedirs(settings.VECTOR_STORE_PATH, exist_ok=True)
