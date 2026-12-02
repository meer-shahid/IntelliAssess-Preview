"""
IntelliAssess AI Service
Python + FastAPI

This service handles:
  - AI question generation (LLM)
  - Semantic similarity checking (embeddings + FAISS)
  - Question validation
  - Answer evaluation (descriptive)
  - Difficulty estimation
  - Adaptive question selection
"""

import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from config.settings import settings
from routers import health, syllabus, generation

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application startup and shutdown lifecycle."""
    logger.info("=" * 50)
    logger.info("  IntelliAssess AI Service Starting")
    logger.info(f"  LLM Provider : {settings.LLM_PROVIDER}")
    logger.info(f"  Port         : {settings.AI_SERVICE_PORT}")
    logger.info(f"  Vector Store : {settings.VECTOR_STORE_PATH}")
    logger.info("=" * 50)
    
    # Algorithm 1: Recover interrupted extraction jobs if service was restarted
    try:
        recovered = await syllabus.recover_interrupted_jobs()
        if recovered:
            logger.info(f"Recovered {recovered} extraction jobs from previous run.")
    except Exception as e:
        logger.warning(f"Could not check interrupted extraction jobs: {e}")
    
    yield
    
    logger.info("AI Service shutting down...")


app = FastAPI(
    title="IntelliAssess AI Service",
    description="AI-powered question generation, evaluation, and adaptive learning service for IntelliAssess.",
    version="1.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.get_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Routers
app.include_router(health.router, tags=["Health"])
app.include_router(syllabus.router, prefix="/syllabus", tags=["Algorithm 1 - Syllabus Extraction"])
app.include_router(generation.router, prefix="/generate", tags=["Algorithm 2 - Question Generation"])


@app.get("/", include_in_schema=False)
async def root():
    return {
        "service": "IntelliAssess AI Service",
        "version": "1.0.0",
        "docs": "/docs",
        "health": "/health",
    }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=settings.AI_SERVICE_PORT,
        reload=True,
        log_level="info",
    )
