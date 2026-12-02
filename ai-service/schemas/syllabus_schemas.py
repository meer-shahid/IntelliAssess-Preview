"""
Pydantic schemas for syllabus extraction API.
"""

from pydantic import BaseModel, Field
from typing import List, Optional, Any
from enum import Enum


class ExtractionProgress(BaseModel):
    total_pages: int = 0
    processed_pages: int = 0
    segments_created: int = 0
    current_step: str = "queued"
    percent_complete: float = 0.0


class QualityReport(BaseModel):
    total_pages: int = 0
    processed_pages: int = 0
    failed_pages: int = 0
    ocr_used: bool = False
    ocr_pages: int = 0
    warnings: List[str] = []
    errors: List[str] = []


class SubtopicSchema(BaseModel):
    name: str
    description: Optional[str] = None


class TopicSchema(BaseModel):
    name: str
    description: Optional[str] = None
    learning_objectives: List[str] = []
    subtopics: List[SubtopicSchema] = []


class UnitSchema(BaseModel):
    name: str
    description: Optional[str] = None
    learning_objectives: List[str] = []
    topics: List[TopicSchema] = []


class ExtractedStructure(BaseModel):
    units: List[UnitSchema] = []
    mapping_failed: bool = False
    error: Optional[str] = None


class ExtractionResponse(BaseModel):
    job_id: str
    syllabus_id: str
    status: str
    progress: ExtractionProgress
    quality_report: Optional[QualityReport] = None
    extracted_structure: Optional[ExtractedStructure] = None
    message: str = ""


class JobStatusResponse(BaseModel):
    job_id: str
    status: str
    progress: ExtractionProgress
    quality_report: Optional[QualityReport] = None
    extracted_structure: Optional[Any] = None
    error_message: Optional[str] = None
    started_at: Optional[str] = None
    completed_at: Optional[str] = None
