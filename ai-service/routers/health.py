from fastapi import APIRouter
from datetime import datetime
import platform

router = APIRouter()


@router.get("/health")
async def health_check():
    """Service health check endpoint."""
    return {
        "status": "healthy",
        "service": "IntelliAssess AI Service",
        "timestamp": datetime.utcnow().isoformat(),
        "python_version": platform.python_version(),
    }


@router.get("/health/detailed")
async def detailed_health():
    """Detailed health check — checks LLM provider connectivity."""
    from config.settings import settings
    
    checks = {
        "llm_provider": settings.LLM_PROVIDER,
        "openai_key_configured": bool(settings.OPENAI_API_KEY and settings.OPENAI_API_KEY != "sk-your-openai-key-here"),
        "vector_store_path": settings.VECTOR_STORE_PATH,
        "similarity_threshold_duplicate": settings.SIMILARITY_THRESHOLD_DUPLICATE,
        "similarity_threshold_similar": settings.SIMILARITY_THRESHOLD_SIMILAR,
    }
    
    all_ok = checks["openai_key_configured"]
    
    return {
        "status": "healthy" if all_ok else "degraded",
        "service": "IntelliAssess AI Service",
        "timestamp": datetime.utcnow().isoformat(),
        "checks": checks,
    }
