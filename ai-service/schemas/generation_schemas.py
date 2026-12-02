"""
Pydantic schemas for question generation API.
"""

from pydantic import BaseModel, Field, field_validator
from typing import List, Optional, Dict, Any


class SectionConfig(BaseModel):
    question_type: str  # 'mcq', 'short_answer', 'long_answer'
    count: int = Field(ge=1)
    marks_per_question: float = Field(ge=0.5)

    @field_validator("question_type")
    @classmethod
    def validate_question_type(cls, v: str) -> str:
        valid = {"mcq", "short_answer", "long_answer"}
        if v not in valid:
            raise ValueError(f"question_type must be one of {valid}")
        return v


class UnitRef(BaseModel):
    unit_id: str
    unit_name: str
    learning_objectives: List[str] = []


class TopicRef(BaseModel):
    topic_id: str
    topic_name: str
    unit_id: str
    learning_objectives: List[str] = []


class ContentSegmentRef(BaseModel):
    text: str
    unit_name: Optional[str] = None
    topic_name: Optional[str] = None
    subtopic_name: Optional[str] = None
    learning_objective: Optional[str] = None
    source_document: Optional[str] = None
    page_number: Optional[int] = None


class GenerationRequest(BaseModel):
    gen_request_id: str
    class_name: str = Field(alias="class")
    subject: str
    difficulty: str
    difficulty_distribution: Optional[Dict[str, float]] = None
    sections: List[SectionConfig]
    units: List[UnitRef]
    topics: List[TopicRef] = []
    content_segments: List[ContentSegmentRef]

    model_config = {"populate_by_name": True}

    @field_validator("difficulty")
    @classmethod
    def validate_difficulty(cls, v: str) -> str:
        valid = {"easy", "medium", "hard", "mixed"}
        if v not in valid:
            raise ValueError(f"difficulty must be one of {valid}")
        return v


class MCQOption(BaseModel):
    key: str
    text: str


class GeneratedQuestion(BaseModel):
    question_ref: str
    question_text: str
    question_type: str
    unit_name: Optional[str] = None
    topic_name: Optional[str] = None
    learning_objective: Optional[str] = None
    difficulty: str
    marks: float
    options: List[MCQOption] = []
    correct_answer: Optional[str] = None
    answer_guidance: Optional[str] = None
    explanation: Optional[str] = None
    source_document: Optional[str] = None
    source_page_number: Optional[int] = None


class GenerationResponse(BaseModel):
    gen_request_id: str
    questions: List[GeneratedQuestion]
    total_generated: int
    generation_notes: Optional[str] = None
    warnings: List[str] = []


class RegenerateQuestionRequest(BaseModel):
    question_type: str
    class_name: str = Field(alias="class")
    subject: str
    unit_name: Optional[str] = None
    topic_name: Optional[str] = None
    difficulty: str
    marks: float
    content_segments: List[ContentSegmentRef]
    existing_question_text: Optional[str] = None

    model_config = {"populate_by_name": True}


class RegenerateQuestionResponse(BaseModel):
    question: GeneratedQuestion
