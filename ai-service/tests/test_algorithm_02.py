"""
Automated Test Suite for Algorithm 2: Curriculum Grounding, Quality Validation,
Source Attribution, Exact Count Enforcement, and Honest LLM Failure Reporting.
"""

import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

_ROOT = str(Path(__file__).resolve().parent.parent)
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from algorithms.algorithm_02_generation import (
    load_extracted_content,
    _select_representative_segments,
    run_generation_pipeline,
)
from config.llm_provider import OpenAIProvider, LLMUnavailableError, LLMResponseError
from services.question_generator import (
    _build_generation_prompt,
    generate_questions,
    validate_question,
    validate_question_quality,
    validate_response,
    find_duplicates,
)


SCIENCE_JSON = str(Path(_ROOT) / "outputs" / "extracted_content_20261121_001528.json")


class TestAlgorithm02CriticalFix(unittest.IsolatedAsyncioTestCase):

    @classmethod
    def setUpClass(cls):
        if os.path.exists(SCIENCE_JSON):
            cls.raw_data, cls.segments, cls.chapters_meta = load_extracted_content(SCIENCE_JSON)
            cls.active_units = [c["unit_name"] for c in cls.chapters_meta]
            cls.selected_segments = _select_representative_segments(cls.segments, cls.active_units, max_per_unit=3)
        else:
            cls.raw_data, cls.segments, cls.chapters_meta = {}, [], []
            cls.active_units, cls.selected_segments = [], []

    def test_01_curriculum_identification_class10_science(self):
        """Verify all 8 chapters & topics are extracted from Class 10 Science JSON, excluding front/back matter."""
        if not os.path.exists(SCIENCE_JSON):
            self.skipTest("extracted_content_20261121_001528.json not present")

        self.assertEqual(len(self.chapters_meta), 8)
        expected_titles = [
            "Chemical Reactions and Equations",
            "Acids, Bases and Salts",
            "Metals and Non-metals",
            "Life Processes",
            "Control and Coordination",
            "Electricity",
            "Magnetic Effects of Electric Current",
            "Our Environment",
        ]
        extracted_titles = [c["title"] for c in self.chapters_meta]
        self.assertEqual(extracted_titles, expected_titles)

        # Ensure front-matter pages (1-9) and back-matter (155-156) are excluded
        seg_pages = {s["page_number"] for s in self.segments}
        for fm_page in range(1, 10):
            self.assertNotIn(fm_page, seg_pages, f"Front-matter page {fm_page} should not be in segments")
        self.assertNotIn(155, seg_pages)
        self.assertNotIn(156, seg_pages)
        self.assertFalse(any(s["unit_name"] == "General Curriculum" for s in self.segments))

    def test_02_actual_textbook_content_in_prompt(self):
        """Verify all 8 chapters' actual textbook paragraphs and [Page X] tags appear in the LLM prompt."""
        if not os.path.exists(SCIENCE_JSON):
            self.skipTest("extracted_content_20261121_001528.json not present")

        prompt = _build_generation_prompt(
            class_name="Class 10",
            subject="Science",
            difficulty="medium",
            difficulty_distribution=None,
            sections=[
                {"question_type": "mcq", "count": 10, "marks_per_question": 1.0},
                {"question_type": "short_answer", "count": 5, "marks_per_question": 2.0},
                {"question_type": "long_answer", "count": 3, "marks_per_question": 5.0},
            ],
            units=[{"unit_name": u} for u in self.active_units],
            topics=[],
            content_segments=self.selected_segments,
        )

        # Every single one of the 8 chapters must be present in the prompt (none truncated)
        for u in self.active_units:
            self.assertIn(u, prompt, f"Chapter '{u}' was truncated from prompt!")

        # Real scientific content from the selected chapters must appear
        self.assertIn("chemical", prompt.lower())
        self.assertIn("food chain", prompt.lower())
        self.assertIn("[Page ", prompt)

    def test_03_reject_generic_templates_and_chapter_placeholders(self):
        """Quality validator must reject generic template questions and chapter-name placeholders."""
        bad_mcq_generic = {
            "question_ref": "MCQ_1",
            "question_text": "Which of the following statements is scientifically and conceptually accurate regarding General Curriculum in General Curriculum?",
            "question_type": "mcq",
            "unit_name": "General Curriculum",
            "difficulty": "medium",
            "marks": 1.0,
            "options": [
                {"key": "A", "text": "It represents the fundamental principles."},
                {"key": "B", "text": "It is an obsolete concept with no practical application."},
                {"key": "C", "text": "It contradicts standard empirical observations."},
                {"key": "D", "text": "Unverified theoretical hypothesis."},
            ],
            "correct_answer": "A",
            "explanation": "According to the curriculum...",
            "source_page_number": 1,
        }
        err = validate_question_quality(bad_mcq_generic, 1, self.selected_segments)
        self.assertIsNotNone(err)
        self.assertIn("generic template", err.lower())

        bad_chapter_repeat = {
            "question_ref": "MCQ_2",
            "question_text": "Explain the concept of Chemical Reactions and Equations.",
            "question_type": "mcq",
            "unit_name": "Chapter 1: Chemical Reactions and Equations",
            "difficulty": "medium",
            "marks": 1.0,
            "options": [
                {"key": "A", "text": "Opt 1"}, {"key": "B", "text": "Opt 2"},
                {"key": "C", "text": "Opt 3"}, {"key": "D", "text": "Opt 4"},
            ],
            "correct_answer": "A",
            "explanation": "Explanation",
            "source_page_number": 12,
        }
        err2 = validate_question_quality(bad_chapter_repeat, 2, self.selected_segments)
        self.assertIsNotNone(err2)
        self.assertIn("repeats chapter/unit name", err2.lower())

    def test_04_reject_placeholder_short_and_long_answers(self):
        """Reject short/long answers that only give generic rubric instructions instead of real model answers."""
        bad_sa = {
            "question_ref": "SA_1",
            "question_text": "What happens when magnesium ribbon burns in air?",
            "question_type": "short_answer",
            "unit_name": "Chapter 1: Chemical Reactions and Equations",
            "difficulty": "medium",
            "marks": 2.0,
            "answer_guidance": "Expected Answer Breakdown: 1. Accurate definition and conceptual explanation (1 mark).",
            "source_page_number": 12,
        }
        err = validate_question_quality(bad_sa, 1, self.selected_segments)
        self.assertIsNotNone(err)

    def test_05_source_page_attribution_validation(self):
        """Reject fabricated/cover page numbers or pages lacking concept overlap."""
        seg_sample = [
            {
                "text": "Magnesium ribbon burns with a dazzling white flame and changes into a white powder called magnesium oxide.",
                "unit_name": "Chapter 1: Chemical Reactions and Equations",
                "topic_name": "Chemical Equations",
                "page_number": 12,
            },
            {
                "text": "Acids are sour in taste and change the colour of blue litmus to red, whereas bases are bitter and turn red litmus blue.",
                "unit_name": "Chapter 2: Acids, Bases and Salts",
                "topic_name": "Acids and Bases",
                "page_number": 26,
            },
        ]
        # Page 1 is invalid (not in seg_sample)
        q_bad_page = {
            "question_ref": "MCQ_1",
            "question_text": "What colour powder is formed when magnesium ribbon burns in air?",
            "question_type": "mcq",
            "unit_name": "Chapter 1: Chemical Reactions and Equations",
            "difficulty": "easy",
            "marks": 1.0,
            "options": [
                {"key": "A", "text": "White powder (magnesium oxide)"},
                {"key": "B", "text": "Black powder"},
                {"key": "C", "text": "Blue crystals"},
                {"key": "D", "text": "Green precipitate"},
            ],
            "correct_answer": "A",
            "explanation": "Magnesium reacts with oxygen to form white magnesium oxide.",
            "source_page_number": 1,
        }
        err = validate_question_quality(q_bad_page, 1, seg_sample)
        self.assertIsNotNone(err)
        self.assertIn("invalid or unverified source_page_number", err.lower())

        # Wrong page (page 26 is Acids/Bases, not Magnesium)
        q_wrong_page = dict(q_bad_page, source_page_number=26)
        err_wrong = validate_question_quality(q_wrong_page, 1, seg_sample)
        self.assertIsNotNone(err_wrong)
        self.assertIn("does not match content on source_page_number 26", err_wrong.lower())

        # Correct page 12 passes!
        q_good = dict(q_bad_page, source_page_number=12)
        self.assertIsNone(validate_question_quality(q_good, 1, seg_sample))

    def test_06_duplicate_and_stem_repetition_detection(self):
        """Detect identical questions and superficial stem repetition."""
        q1 = {"question_ref": "Q1", "question_text": "What happens when magnesium ribbon burns in oxygen?", "question_type": "short_answer", "difficulty": "easy", "marks": 2.0, "answer_guidance": "Magnesium ribbon burns with a dazzling white flame to form white magnesium oxide powder."}
        q2 = {"question_ref": "Q2", "question_text": "What happens when magnesium ribbon burns in oxygen?", "question_type": "short_answer", "difficulty": "easy", "marks": 2.0, "answer_guidance": "Magnesium ribbon burns with a dazzling white flame to form white magnesium oxide powder."}
        dups = find_duplicates([q1, q2], threshold=0.80)
        self.assertEqual(len(dups), 1)

    async def test_07_llm_unavailable_raises_honest_error(self):
        """When OPENAI_API_KEY is missing/placeholder, provider must raise LLMUnavailableError (no silent fallback)."""
        provider = OpenAIProvider()
        provider.api_key = "sk-your-openai-key-here"
        with self.assertRaises(LLMUnavailableError) as ctx:
            await provider.generate_structured("sys", "usr")
        self.assertFalse(ctx.exception.metadata.get("api_request_made"))
        self.assertFalse(ctx.exception.metadata.get("fallback_invoked"))

    async def test_08_pipeline_with_grounded_llm_response(self):
        """Verify full generation, quality validation, and source attribution when LLM returns grounded Science questions."""
        seg_sample = [
            {
                "text": "Magnesium ribbon burns with a dazzling white flame and changes into a white powder called magnesium oxide (2Mg + O2 -> 2MgO).",
                "unit_name": "Chapter 1: Chemical Reactions and Equations",
                "topic_name": "Writing a Chemical Equation",
                "source_document": "Class 10- Science.pdf",
                "page_number": 12,
            },
            {
                "text": "Acids are sour in taste and change the colour of blue litmus to red, whereas bases are bitter and change red litmus to blue.",
                "unit_name": "Chapter 2: Acids, Bases and Salts",
                "topic_name": "Acids and Bases in the Laboratory",
                "source_document": "Class 10- Science.pdf",
                "page_number": 26,
            },
            {
                "text": "Ohm's law states that the potential difference V across the ends of a metallic wire is directly proportional to the current I flowing through it (V = IR). The SI unit of resistance is ohm.",
                "unit_name": "Chapter 12: Electricity",
                "topic_name": "Ohm's Law",
                "source_document": "Class 10- Science.pdf",
                "page_number": 109,
            },
        ]

        mock_llm_output = {
            "questions": [
                {
                    "question_ref": "MCQ_1",
                    "question_text": "What white powder is formed when a magnesium ribbon burns in air?",
                    "question_type": "mcq",
                    "unit_name": "Chapter 1: Chemical Reactions and Equations",
                    "topic_name": "Writing a Chemical Equation",
                    "learning_objective": "Identify products of magnesium combustion",
                    "difficulty": "medium",
                    "marks": 1.0,
                    "options": [
                        {"key": "A", "text": "Magnesium oxide"},
                        {"key": "B", "text": "Magnesium chloride"},
                        {"key": "C", "text": "Magnesium sulphate"},
                        {"key": "D", "text": "Magnesium carbonate"},
                    ],
                    "correct_answer": "A",
                    "explanation": "Magnesium reacts with oxygen in air to form white magnesium oxide (2Mg + O2 -> 2MgO).",
                    "source_document": "Class 10- Science.pdf",
                    "source_page_number": 12,
                },
                {
                    "question_ref": "SA_1",
                    "question_text": "How do acids and bases differ in their effect on litmus paper?",
                    "question_type": "short_answer",
                    "unit_name": "Chapter 2: Acids, Bases and Salts",
                    "topic_name": "Acids and Bases in the Laboratory",
                    "learning_objective": "Distinguish acids and bases using litmus",
                    "difficulty": "medium",
                    "marks": 2.0,
                    "options": [],
                    "correct_answer": None,
                    "answer_guidance": "Acids are sour in taste and turn blue litmus paper red (1 mark). Bases are bitter in taste and turn red litmus paper blue (1 mark).",
                    "source_document": "Class 10- Science.pdf",
                    "source_page_number": 26,
                },
                {
                    "question_ref": "LA_1",
                    "question_text": "State Ohm's law, write its mathematical expression, and define the SI unit of resistance.",
                    "question_type": "long_answer",
                    "unit_name": "Chapter 12: Electricity",
                    "topic_name": "Ohm's Law",
                    "learning_objective": "State and apply Ohm's law",
                    "difficulty": "medium",
                    "marks": 5.0,
                    "options": [],
                    "correct_answer": None,
                    "answer_guidance": "Ohm's law states that the potential difference V across the ends of a metallic conductor in an electric circuit is directly proportional to the current I flowing through it, provided its temperature remains constant (2 marks). Mathematically, V = I * R, where R is the resistance of the conductor (1.5 marks). The SI unit of resistance is the ohm, represented by the Greek letter omega (1.5 marks).",
                    "source_document": "Class 10- Science.pdf",
                    "source_page_number": 109,
                },
            ],
            "_llm_metadata": {
                "provider": "openai",
                "model": "gpt-4o-mini",
                "api_request_made": True,
                "api_request_succeeded": True,
                "fallback_invoked": False,
                "fallback_reason": None,
                "token_usage": {"prompt_tokens": 500, "completion_tokens": 350, "total_tokens": 850},
                "request_duration_seconds": 1.2,
            },
        }

        with patch("services.question_generator.get_llm_provider") as mock_get_prov:
            mock_prov = AsyncMock()
            mock_prov.generate_structured.return_value = mock_llm_output
            mock_get_prov.return_value = mock_prov

            res = await generate_questions(
                gen_request_id="test_grounded",
                class_name="Class 10",
                subject="Science",
                difficulty="medium",
                difficulty_distribution=None,
                sections=[
                    {"question_type": "mcq", "count": 1, "marks_per_question": 1.0},
                    {"question_type": "short_answer", "count": 1, "marks_per_question": 2.0},
                    {"question_type": "long_answer", "count": 1, "marks_per_question": 5.0},
                ],
                units=[{"unit_name": s["unit_name"]} for s in seg_sample],
                topics=[],
                content_segments=seg_sample,
            )

        self.assertEqual(len(res["questions"]), 3)
        self.assertTrue(res["_llm_metadata"]["api_request_succeeded"])
        self.assertFalse(res["_llm_metadata"]["fallback_invoked"])


if __name__ == "__main__":
    unittest.main()
