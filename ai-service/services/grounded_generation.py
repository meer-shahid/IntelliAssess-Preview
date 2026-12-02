"""
Grounded, per-question generation engine for Algorithm 2.

Why this design (measured on the target machine, qwen2.5:3b on a 2-core i7-7600U CPU):
  prompt processing ~28 tok/s, generation ~6.5 tok/s.
A single request asking for a whole section (several passages + verbose schema, ~2,600 prompt
tokens, ~1,500 output tokens) needs ~5 minutes and was timing out / truncating. Instead:

  * Questions are generated in batches per question type (MCQ -> Short -> Long), and inside a
    batch ONE question is generated per LLM request from ONE textbook passage
    (~300 prompt tokens, 150-600 output tokens => ~20-90 s per request on CPU).
  * A JSON schema is passed to Ollama (`format`) so output is grammar-constrained, and
    `num_predict` bounds every request.
  * The system prompt is constant and the passage comes first in the user prompt, so the MCQ
    verification request re-uses Ollama's prompt (KV) cache for the shared prefix.
  * Source chapter / topic / page / passage are filled deterministically from the passage the
    code chose — the LLM is never trusted to report page numbers.
  * Every question is validated before acceptance (schema, grounding, chemical-equation balance,
    duplicates, MCQ answer re-derivation). A rejected question is regenerated from the same or a
    reserve passage. No placeholder / template questions are ever inserted.
"""

import logging
import re
import time
from collections import Counter
from typing import Any, Callable, Dict, List, Optional, Tuple

from config.llm_provider import (
    LLMProvider,
    LLMResponseError,
    LLMTimeoutError,
    LLMUnavailableError,
    get_llm_provider,
)
from services.question_generator import (
    compute_text_similarity,
    sanitize_question,
    validate_question,
    validate_question_quality,
)

logger = logging.getLogger(__name__)

QTYPE_LABEL = {"mcq": "Multiple Choice", "short_answer": "Short Answer", "long_answer": "Long Answer"}
REF_PREFIX = {"mcq": "MCQ", "short_answer": "SA", "long_answer": "LA"}

DIFFICULTY_GUIDANCE = {
    "easy": "EASY - tests direct recall of one fact or definition stated in the passage.",
    "medium": "MEDIUM - tests understanding: the student must explain, compare, identify a cause/effect "
              "or apply a concept from the passage. Not a one-word recall question.",
    "hard": "HARD - tests higher-order thinking: reasoning that links two or more ideas in the passage, "
            "multi-step application, or justifying/predicting an outcome.",
}

# Token budgets per request (bounded generation time on CPU: tokens / ~6.5 tok/s).
NUM_PREDICT = {"mcq": 350, "short_answer": 450, "long_answer": 900}
# Minimum share of the model answer's content terms that must occur in the source passage.
MIN_ANSWER_GROUNDING = {"mcq": 0.0, "short_answer": 0.40, "long_answer": 0.40}
MAX_ATTEMPTS_PER_QUESTION = 4      # passage1, passage1 (retry), reserve passage2, reserve passage3
MCQ_KEY_PATTERN = [1, 3, 0, 2]     # correct option lands on B, D, A, C, B, ... (no all-'A' answer keys)
DUPLICATE_THRESHOLD = 0.75


def _s(n: int) -> Dict[str, Any]:
    return {"type": "string", "maxLength": n}


SCHEMAS: Dict[str, Dict[str, Any]] = {
    "mcq": {
        "type": "object",
        "properties": {
            "question": _s(300),
            "option_a": _s(120), "option_b": _s(120), "option_c": _s(120), "option_d": _s(120),
            # explanation is generated BEFORE the key: the small model reasons first, then commits.
            "explanation": _s(400),
            "correct_option": {"type": "string", "enum": ["A", "B", "C", "D"]},
        },
        "required": ["question", "option_a", "option_b", "option_c", "option_d", "explanation", "correct_option"],
    },
    "short_answer": {
        "type": "object",
        "properties": {
            "question": _s(450),
            "model_answer": _s(700),
            "key_points": {"type": "array", "items": _s(200)},
            "explanation": _s(300),
        },
        "required": ["question", "model_answer", "key_points", "explanation"],
    },
    "long_answer": {
        "type": "object",
        "properties": {
            "question": _s(700),
            "model_answer": _s(1800),
            "key_points": {"type": "array", "items": _s(220)},
            "explanation": _s(300),
        },
        "required": ["question", "model_answer", "key_points", "explanation"],
    },
}

VERIFY_SCHEMA = {
    "type": "object",
    "properties": {
        "reasoning": _s(300),     # brief reasoning first improves small-model accuracy
        "answer": {"type": "string", "enum": ["A", "B", "C", "D"]},
    },
    "required": ["reasoning", "answer"],
}


# ════════════════════════════════════════════════════════════════════
# Prompts
# ════════════════════════════════════════════════════════════════════

def build_system_prompt(class_name: str, subject: str) -> str:
    # Kept identical for every request of a run so Ollama can reuse the cached prefix.
    return (
        f"You are an experienced {class_name} {subject} teacher setting a school exam paper. "
        "Every question must be answerable from the TEXTBOOK PASSAGE you are given, and every answer must be "
        "factually and mathematically correct and consistent with that passage. Show any calculation step by step and check it. Never invent facts, numbers, names or "
        "equations that the passage does not support. Write each question as a normal exam question: never "
        "mention 'the passage', 'the text' or 'the paragraph' in the question. Use simple, clear English "
        f"suitable for {class_name} students. Reply with JSON only."
    )


def _passage_block(passage: Dict[str, Any]) -> str:
    topic = passage.get("topic_name") or ""
    topic_part = f" | Topic: {topic}" if topic and topic != "Unidentified Topic" else ""
    return (
        f"TEXTBOOK PASSAGE - {passage.get('unit_name', '')}{topic_part} | Page {passage.get('page_number')}\n"
        f'"""\n{passage.get("text", "").strip()}\n"""\n\n'
    )


def build_question_prompt(
    qtype: str,
    passage: Dict[str, Any],
    difficulty: str,
    marks: float,
    avoid_questions: List[str],
    feedback: Optional[str] = None,
) -> str:
    marks_txt = f"{marks:g}"
    head = (
        f"TASK: Write ONE {QTYPE_LABEL[qtype]} question worth {marks_txt} mark(s) based on the passage above.\n"
        f"Difficulty: {DIFFICULTY_GUIDANCE.get(difficulty, DIFFICULTY_GUIDANCE['medium'])}\n"
        "Rules:\n"
        "- Test an important concept or skill from the passage (not a figure number, activity number or page detail).\n"
        "- Keep the question concise (under 60 words) and end it with a question mark or full stop.\n"
        "- The question must be complete and self-contained. Do NOT begin with 'According to the passage' "
        "or mention the passage at all.\n"
    )
    if qtype == "mcq":
        body = (
            "- Put only the question in 'question'; the four choices go ONLY in option_a..option_d.\n"
            "- option_a..option_d are SHORT answers (a word, phrase, value or formula), not explanations.\n"
            "- Any chemical equation used in an option or the explanation must be correctly balanced.\n"
            "- Exactly ONE option is correct according to the passage; the other three are plausible but definitely wrong.\n"
            "- Do not use 'All of the above', 'None of the above' or 'Both A and B'.\n"
            "- correct_option is the letter of the correct option.\n"
            "- explanation: 1-2 sentences giving the textbook fact that makes the correct option right.\n"
        )
    elif qtype == "short_answer":
        body = (
            "- The question can be answered in 2-4 sentences (about 30-80 words).\n"
            "- model_answer: the complete correct answer a student should write, in full sentences, using the "
            "passage's own subject terms. Show calculation steps where needed.\n"
            f"- key_points: 2-3 short marking points (together worth {marks_txt} marks) contained in the model answer.\n"
            "- explanation: one sentence naming the concept from the textbook that the answer relies on.\n"
        )
    else:
        body = (
            "- A structured question; it may have parts (a) and (b).\n"
            "- model_answer: the complete correct answer (about 100-200 words) covering every part, using correct "
            "subject terms from the passage. Include an equation or formula only if the passage supports it.\n"
            f"- key_points: 4-5 marking points (together worth {marks_txt} marks) contained in the model answer.\n"
            "- explanation: one sentence naming the concepts from the textbook that the answer relies on.\n"
        )
    avoid = ""
    if avoid_questions:
        avoid = "Do NOT repeat or rephrase these questions that are already in the paper:\n" + "".join(
            f"- {q}\n" for q in avoid_questions[-4:]
        )
    fb = f"Your previous attempt was rejected because: {feedback}. Fix this.\n" if feedback else ""
    return _passage_block(passage) + head + body + avoid + fb


def build_verify_prompt(passage: Dict[str, Any], question: Dict[str, Any]) -> str:
    opts = "\n".join(f"{o['key']}) {o['text']}" for o in question.get("options", []))
    return (
        _passage_block(passage)
        + "TASK: Answer this multiple-choice question using the passage above.\n"
        + f"Question: {question.get('question_text')}\n{opts}\n"
        + "First give one or two sentences of reasoning based on the passage, then the letter of the "
          "single correct option."
    )


# ════════════════════════════════════════════════════════════════════
# Deterministic educational validators
# ════════════════════════════════════════════════════════════════════

_GROUNDING_STOPWORDS = {
    "about", "above", "after", "again", "also", "among", "another", "answer", "because", "been", "before",
    "being", "below", "between", "both", "called", "cannot", "could", "does", "done", "during", "each",
    "either", "example", "explain", "following", "from", "further", "given", "have", "having", "here",
    "however", "into", "itself", "just", "known", "like", "made", "main", "make", "makes", "many", "more",
    "most", "much", "must", "only", "other", "otherwise", "over", "part", "process", "same", "show",
    "shows", "since", "some", "such", "than", "that", "their", "them", "then", "there", "therefore",
    "these", "they", "this", "those", "through", "thus", "under", "used", "uses", "using", "very", "what",
    "when", "where", "whereas", "which", "while", "will", "with", "within", "would", "your", "important",
    "role", "help", "helps", "different", "form", "forms", "formed", "occurs", "take", "takes", "place",
    "student", "students", "textbook", "passage", "concept", "concepts", "state", "states", "describe",
    "mark", "marks", "point", "points", "correct", "answer", "question", "first", "second", "result",
    "results", "thing", "things", "certain", "type", "types", "various", "level", "levels", "means",
}

_PASSAGE_REFERENCE_RE = re.compile(
    r"\b(?:the|this|above|given|following)\s+(?:passage|text|paragraph|excerpt|extract)\b(?!\s+of\b)",
    re.IGNORECASE,
)
_ANSWER_LEAK_RE = re.compile(
    r"\b(?:model answer|answer key|correct answer|marking (?:scheme|points?)|key points?|solution)\s*[:\-–]",
    re.IGNORECASE,
)

# Statements that contradict the textbook's own definitions (checked sentence by sentence).
# Deliberately small and high-precision: each pattern can only be wrong, never a valid phrasing.
_OX = r"oxidi[sz](?:ed|es|ing)|oxidation"
_RED = r"reduc(?:ed|es|ing|tion)"
# Same-clause gap: up to 3 words that do not start a new clause, then an optional "and" that must
# be followed directly by the verb ("gains oxygen and is reduced" = same subject; "gains oxygen
# while copper oxide is reduced" / "and copper oxide is reduced" = different subject -> no match).
_CLAUSE_BREAK = r"(?:while|whereas|but|which|that|who|so|hence|thus|and|or|because|since|when|where)"
_GAP = rf"(?:[\s,]+(?!{_CLAUSE_BREAK}\b)[\w()'-]+){{0,3}}(?:\s+and)?\s+"
_GAP_NO_AND = rf"(?:[\s,]+(?!{_CLAUSE_BREAK}\b)[\w()'-]+){{0,3}}\s+"
_BE = r"(?:is|are|was|were|gets|got|being|undergoes|said\s+to\s+be|is\s+said\s+to\s+be)"
_CONTRADICTION_RULES = [
    (rf"\bgain(?:s|ed|ing)?\s+(?:of\s+)?oxygen\b{_GAP}{_BE}\s+(?:{_RED})\b",
     "says a substance that GAINS oxygen is reduced (gain of oxygen is oxidation)"),
    (rf"\blos(?:es|t|ing|s)\s+(?:of\s+)?oxygen\b{_GAP}{_BE}\s+(?:{_OX})\b",
     "says a substance that LOSES oxygen is oxidised (loss of oxygen is reduction)"),
    (rf"\bgain(?:s|ed|ing)?\s+(?:of\s+)?hydrogen\b{_GAP}{_BE}\s+(?:{_OX})\b",
     "says a substance that GAINS hydrogen is oxidised (gain of hydrogen is reduction)"),
    (r"\boxidi[sz]ing agent\s+because\s+it\s+gains\s+oxygen\b",
     "calls the substance that gains oxygen the oxidising agent (it is the reducing agent)"),
    (r"\bp\s?H\s+(?:value\s+)?(?:of\s+)?(?:less|lower|below)\s+(?:than\s+)?7\b"
     rf"{_GAP_NO_AND}(?:indicates?\s+|means?\s+|shows?\s+)?(?:an?\s+|the\s+solution\s+is\s+)?(?:basic|alkaline)\b",
     "says pH below 7 is basic/alkaline (it is acidic)"),
    (r"\b(?:with\s+)?p\s?H\s+(?:less|lower|below)\s+(?:than\s+)?7\s+(?:is|are)\s+(?:basic|alkaline)\b",
     "says pH below 7 is basic/alkaline (it is acidic)"),
    (r"\bp\s?H\s+(?:value\s+)?(?:of\s+)?(?:more|greater|higher|above)\s+(?:than\s+)?7\b"
     rf"{_GAP_NO_AND}(?:indicates?\s+|means?\s+|shows?\s+)?(?:an?\s+|the\s+solution\s+is\s+)?acidic\b",
     "says pH above 7 is acidic (it is basic)"),
    (r"\bacids?\s+(?:also\s+)?turns?\s+red\s+litmus\s+(?:paper\s+)?blue\b", "says acids turn red litmus blue"),
    (r"\bbases?\s+(?:also\s+)?turns?\s+blue\s+litmus\s+(?:paper\s+)?red\b", "says bases turn blue litmus red"),
]


def check_science_consistency(text: str) -> List[str]:
    issues = []
    for sentence in re.split(r"(?<=[.!?])\s+", text or ""):
        for pattern, message in _CONTRADICTION_RULES:
            if re.search(pattern, sentence, re.IGNORECASE):
                issues.append(f"{message}: \"{sentence.strip()[:140]}\"")
    return issues


_DANGLING_WORDS = {"a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "by", "from", "as",
                   "is", "are", "that", "which", "its", "their", "your", "between", "than", "include", "including"}
_BANNED_OPTION_RE =re.compile(r"\b(?:all|none) of the above\b|\bboth [a-d] and [a-d]\b", re.IGNORECASE)


def _stems(text: str) -> set:
    toks = re.findall(r"[a-z][a-z0-9]+", (text or "").lower())
    return {t[:6] for t in toks if len(t) >= 4 and t not in _GROUNDING_STOPWORDS}


def grounding_score(text: str, passage_text: str) -> float:
    """Fraction of the content terms in `text` that also occur in the passage (prefix-stemmed)."""
    a = _stems(text)
    if not a:
        return 0.0
    return round(len(a & _stems(passage_text)) / len(a), 3)


_ELEMENTS = set(
    "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr "
    "Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pt Au Hg Tl Pb Bi Po Rn Ra U W".split()
)
_SUB = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")
_TERM = r"\d*\s?[A-Z(][A-Za-z0-9()₀-₉·.]*(?:\s?\((?:s|l|g|aq)\))?"
_SIDE = rf"{_TERM}(?:\s*\+\s*{_TERM})*"
_EQUATION_RE = re.compile(rf"({_SIDE})\s*(?:→|->|-->|⟶|=>)\s*({_SIDE})")


def _parse_formula(formula: str) -> Optional[Counter]:
    """Parse a chemical formula such as Ca(OH)2 or CuSO4.5H2O into atom counts; None if not a formula."""
    formula = formula.translate(_SUB).strip()
    if not formula:
        return None
    total: Counter = Counter()
    formula = formula.rstrip(".,;:")          # sentence punctuation after the last term
    for part in re.split(r"[·.]", formula):
        m = re.match(r"^(\d*)(.*)$", part)
        mult = int(m.group(1)) if m.group(1) else 1
        body = m.group(2)
        if not body:
            return None
        stack: List[Counter] = [Counter()]
        i = 0
        while i < len(body):
            ch = body[i]
            if ch == "(":
                stack.append(Counter()); i += 1
            elif ch == ")":
                if len(stack) < 2:
                    return None
                i += 1
                n = re.match(r"\d*", body[i:]).group(0)
                i += len(n)
                grp = stack.pop()
                for k, v in grp.items():
                    stack[-1][k] += v * (int(n) if n else 1)
            else:
                m2 = re.match(r"([A-Z][a-z]?)(\d*)", body[i:])
                if not m2 or m2.group(1) not in _ELEMENTS:
                    return None
                stack[-1][m2.group(1)] += int(m2.group(2)) if m2.group(2) else 1
                i += len(m2.group(0))
        if len(stack) != 1:
            return None
        for k, v in stack[0].items():
            total[k] += v * mult
    return total


def _parse_side(side: str) -> Optional[Tuple[Counter, int]]:
    atoms: Counter = Counter()
    max_atoms_in_term = 0
    for term in side.split("+"):
        term = term.strip().rstrip(".,;:")
        term = re.sub(r"\((?:s|l|g|aq)\)\s*$", "", term).strip()
        m = re.match(r"^(\d+)\s?(.+)$", term)
        coeff, formula = (int(m.group(1)), m.group(2)) if m else (1, term)
        parsed = _parse_formula(formula.replace(" ", ""))
        if parsed is None:
            return None
        max_atoms_in_term = max(max_atoms_in_term, sum(parsed.values()))
        for k, v in parsed.items():
            atoms[k] += v * coeff
    return atoms, max_atoms_in_term


def check_chemical_equations(text: str, passage_text: str = "") -> Tuple[List[str], List[str]]:
    """
    Find chemical equations written with formulas (e.g. '2Mg + O2 → 2MgO') and check atom balance.
    Returns (balanced_equations, unbalanced_equations). Word equations and anything that does not
    parse as formulas are ignored (not checkable). Skeletal equations explicitly labelled as such,
    or copied verbatim from the textbook passage, are not flagged.
    """
    balanced, unbalanced = [], []
    norm_passage = re.sub(r"\s+", "", (passage_text or "").translate(_SUB))
    for m in _EQUATION_RE.finditer(text or ""):
        lhs, rhs = _parse_side(m.group(1)), _parse_side(m.group(2))
        if not lhs or not rhs:
            continue
        if max(lhs[1], rhs[1]) < 2:      # e.g. 'V -> 2V' in physics text — not a chemical equation
            continue
        eq = m.group(0).strip()
        if lhs[0] == rhs[0]:
            balanced.append(eq)
            continue
        ctx = (text[max(0, m.start() - 80): m.end() + 40]).lower()
        if "skeletal" in ctx or "unbalanced" in ctx or "not balanced" in ctx:
            continue
        if re.sub(r"\s+", "", eq.translate(_SUB)) in norm_passage:
            continue
        unbalanced.append(eq)
    return balanced, unbalanced


# ── Arithmetic / numeric verification (small LLMs make calculation and place-value errors) ──

_NUM = r"\d[\d,]*(?:\.\d+)?"
_OP = r"[-+×x*÷/−–]"
_ARITH_RE = re.compile(
    rf"((?:\(?\s*{_NUM}\s*\)?\s*{_OP}\s*)+\(?\s*{_NUM}\s*\)?)\s*=\s*({_NUM})"
)
_COMMON_NUMBERS = {0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 90, 100, 180, 360, 1000}


def _to_number(s: str) -> Optional[float]:
    s = s.strip().rstrip(",.").replace(",", "")
    try:
        return float(s)
    except ValueError:
        return None


def _safe_eval(expr: str) -> Optional[float]:
    import ast
    import operator as op
    e = expr.replace(",", "").replace("×", "*").replace("÷", "/").replace("−", "-").replace("–", "-")
    e = re.sub(r"(?<=[\d)\s])x(?=[\s\d(])", "*", e)
    if e.count("(") != e.count(")"):
        return None
    ops = {ast.Add: op.add, ast.Sub: op.sub, ast.Mult: op.mul, ast.Div: op.truediv, ast.USub: op.neg}

    def ev(n):
        if isinstance(n, ast.Expression):
            return ev(n.body)
        if isinstance(n, ast.Constant) and isinstance(n.value, (int, float)):
            return float(n.value)
        if isinstance(n, ast.BinOp) and type(n.op) in ops:
            return ops[type(n.op)](ev(n.left), ev(n.right))
        if isinstance(n, ast.UnaryOp) and type(n.op) in ops:
            return ops[type(n.op)](ev(n.operand))
        raise ValueError("unsupported")
    try:
        return ev(ast.parse(e.strip(), mode="eval"))
    except Exception:
        return None


def _numbers_in(text: str) -> List[float]:
    out = []
    for m in re.finditer(_NUM, text or ""):
        v = _to_number(m.group(0))
        if v is not None:
            out.append(v)
    return out


def check_arithmetic(text: str) -> Tuple[List[str], List[str], set]:
    """
    Verify every written calculation 'a op b ... = c'. Returns (correct, wrong, derived_numbers);
    derived_numbers are operands/results of correct calculations (they count as justified numbers).
    """
    correct, wrong, derived = [], [], set()
    for m in _ARITH_RE.finditer(text or ""):
        lhs, rhs = m.group(1), _to_number(m.group(2))
        if rhs is None:
            continue
        val = _safe_eval(lhs)
        if val is None:
            continue
        decimals = len(m.group(2).rstrip(",.").split(".")[1]) if "." in m.group(2).rstrip(",.") else 0
        tol = max(1e-6 * max(1.0, abs(rhs)), 0.5 * 10 ** (-decimals) if decimals else 1e-6)
        expr = " ".join(m.group(0).split())
        if abs(val - rhs) <= tol:
            correct.append(expr)
            derived.update(_numbers_in(m.group(0)))
        else:
            wrong.append(f"{expr} (correct value {round(val, 4):g})")
    return correct, wrong, derived


def _option_number(option_text: str) -> Optional[float]:
    """Numeric value of an option such as '15,341', '2.5 A', '₹ 700' (None if the option is not numeric)."""
    m = re.fullmatch(rf"\s*[₹$]?\s*({_NUM})\s*[A-Za-z%°Ωμ/²³\s.]{{0,14}}", option_text or "")
    return _to_number(m.group(1)) if m else None


def check_numeric_grounding(text: str, allowed_sources: str, derived: set) -> List[float]:
    """Numbers used in an answer must come from the passage/question or a verified calculation."""
    allowed = set(_numbers_in(allowed_sources)) | derived | {float(n) for n in _COMMON_NUMBERS}
    ungrounded = []
    for v in _numbers_in(text):
        if v in allowed or (v.is_integer() and 1900 <= v <= 2100):
            continue
        ungrounded.append(v)
    return sorted(set(ungrounded))


# ════════════════════════════════════════════════════════════════════
# Assembly & validation of one question
# ════════════════════════════════════════════════════════════════════

_LEAD_REF_RE = re.compile(
    r"^(?:according to|based on|as (?:stated|mentioned|described|given) in|referring to|from|in)\s+"
    r"(?:the|this)\s+(?:given\s+|above\s+)?(?:passage|text|paragraph|excerpt)(?!\s+of\b)\s*,?\s*",
    re.IGNORECASE,
)
_INNER_REF_RE = re.compile(
    r",?\s*(?:as\s+)?(?:stated|mentioned|described|given|discussed|explained)?\s*(?:in|according to)\s+"
    r"(?:the|this)\s+(?:given\s+|above\s+)?(?:passage|text|paragraph|excerpt)\b(?!\s+of\b),?",
    re.IGNORECASE,
)
_INLINE_OPTIONS_RE = re.compile(r"\(?\b[Aa][\).]\s+.+\(?\b[Bb][\).]\s+", re.DOTALL)


def repair_passage_reference(question: str) -> str:
    """
    Remove 'According to the passage, ...' style framing (a wording problem, not a content one).
    The meaning of the question is unchanged; anything that still mentions the passage afterwards
    is rejected by validation.
    """
    q = _LEAD_REF_RE.sub("", question.strip())
    q = _INNER_REF_RE.sub(" ", q)
    q = re.sub(r"\s+([?.,])", r"\1", " ".join(q.split()))
    return q[:1].upper() + q[1:] if q else q


def place_correct_option(q: Dict[str, Any], target_index: int) -> Dict[str, Any]:
    """Move the correct option to a chosen position (spreads keys across A-D); others keep their order."""
    opts = [o["text"] for o in q.get("options", [])]
    keys = ["A", "B", "C", "D"]
    if len(opts) != 4 or q.get("correct_answer") not in keys:
        return q
    correct = opts.pop(keys.index(q["correct_answer"]))
    opts.insert(target_index % 4, correct)
    q["options"] = [{"key": k, "text": t} for k, t in zip(keys, opts)]
    q["correct_answer"] = keys[target_index % 4]
    return q


def _clean_option(text: str) -> str:
    t = str(text or "").strip()
    t = re.sub(r"^\(?[A-Da-d][\).:\-]\s+", "", t)
    return t.strip().rstrip(".").strip() if len(t) < 60 else t.strip()


def _clean_explanation(text: str) -> str:
    t = str(text or "").strip()
    t = re.sub(r"\b[Tt]he (?:given )?passage\b", "the textbook", t)
    return t[:1].upper() + t[1:] if t else t


def assemble_question(
    raw: Dict[str, Any],
    qtype: str,
    passage: Dict[str, Any],
    difficulty: str,
    marks: float,
    ref: str,
) -> Dict[str, Any]:
    """Convert the compact LLM output into the Algorithm 2 question record (deterministic sources)."""
    q: Dict[str, Any] = {
        "question_ref": ref,
        "question_text": repair_passage_reference(str(raw.get("question", ""))),
        "question_type": qtype,
        "difficulty": difficulty,
        "marks": float(marks),
        "unit_name": passage.get("unit_name"),
        "topic_name": passage.get("topic_name"),
        "learning_objective": passage.get("learning_objective") or "",
        "source_chapter": passage.get("unit_name"),
        "source_topic": passage.get("topic_name"),
        "source_document": passage.get("source_document"),
        "source_page_number": passage.get("page_number"),
        "source_passage": passage.get("text"),
        "explanation": _clean_explanation(raw.get("explanation", "")),
    }
    if qtype == "mcq":
        q["options"] = [
            {"key": k, "text": _clean_option(raw.get(f"option_{k.lower()}", ""))} for k in ("A", "B", "C", "D")
        ]
        q["correct_answer"] = str(raw.get("correct_option", "")).strip().upper()[:1]
        q["answer_guidance"] = None
    else:
        points = [str(p).strip() for p in (raw.get("key_points") or []) if str(p).strip()]
        q["options"] = []
        q["correct_answer"] = None
        q["answer_guidance"] = str(raw.get("model_answer", "")).strip()
        q["marking_points"] = points
    return q


def validate_generated_question(
    q: Dict[str, Any],
    passage: Dict[str, Any],
    accepted: List[Dict[str, Any]],
) -> Tuple[Optional[str], Dict[str, Any]]:
    """Run all deterministic checks on one question. Returns (error_or_None, validation_details)."""
    details: Dict[str, Any] = {}
    qtype = q["question_type"]

    err = validate_question(q, 1)
    if err:
        return err.replace("Question 1: ", ""), details
    err = validate_question_quality(q, 1, content_segments=[passage])
    if err:
        return err.replace("Question 1: ", ""), details

    if _PASSAGE_REFERENCE_RE.search(q["question_text"]):
        return "question refers to 'the passage/text' instead of being a self-contained exam question", details
    if _ANSWER_LEAK_RE.search(q["question_text"]):
        return "the answer was leaked into the question text (contains 'Model answer:' / 'Answer:')", details
    if len(q["question_text"].split()) < 5:
        return "question text is too short to be a meaningful exam question", details
    if not re.search(r"[?.!:)\"'”’]\s*$", q["question_text"]):
        limit = SCHEMAS[qtype]["properties"]["question"]["maxLength"]
        last = q["question_text"].split()[-1].lower()
        if len(q["question_text"]) >= limit - 5 or last in _DANGLING_WORDS:
            return "question text is incomplete (cut off mid-sentence)", details
        q["question_text"] = q["question_text"].rstrip() + "."     # complete sentence, missing full stop

    ptext = passage.get("text", "")
    if qtype == "mcq":
        if _INLINE_OPTIONS_RE.search(q["question_text"]):
            return "answer choices were written inside the question stem", details
        if any(_BANNED_OPTION_RE.search(o["text"]) for o in q["options"]):
            return "uses 'all/none of the above' style options", details
        if any(len(o["text"]) > 160 for o in q["options"]):
            return "an option is an explanation rather than a short answer", details
        correct = next(o["text"] for o in q["options"] if o["key"] == q["correct_answer"])
        is_numeric = bool(re.search(r"\d", correct))
        support = grounding_score(f"{correct}", ptext)
        details["correct_option_grounding"] = support
        if not is_numeric and _stems(correct) and support == 0.0:
            return f"correct option '{correct}' is not supported by the source passage", details
        checked_text = f"{correct}. {q.get('explanation', '')}"
    else:
        answer = q.get("answer_guidance") or ""
        min_words = 25 if qtype == "short_answer" else 70
        if len(answer.split()) < min_words:
            return f"model answer too brief for {q['marks']:g} marks ({len(answer.split())} words, need >= {min_words})", details
        if not q.get("explanation"):
            return "missing explanation", details
        score = grounding_score(answer, ptext)
        details["answer_grounding"] = score
        if score < MIN_ANSWER_GROUNDING[qtype]:
            return (f"model answer not sufficiently supported by the source passage "
                    f"(grounding {score:.2f} < {MIN_ANSWER_GROUNDING[qtype]:.2f})"), details
        checked_text = f"{answer}. {q.get('explanation', '')}"

    # Statements that contradict textbook definitions (redox, pH, indicators).
    contradictions = check_science_consistency(f"{checked_text} {q['question_text']}")
    if contradictions:
        return f"contradicts a textbook definition: {contradictions[0]}", details

    # Arithmetic: every written calculation must be correct.
    ok_calc, bad_calc, derived = check_arithmetic(checked_text)
    details["calculations_verified"] = ok_calc
    if bad_calc:
        return f"arithmetic error(s): {bad_calc}", details
    if qtype == "mcq":
        key_value = _option_number(correct)
        results = [_to_number(m.group(2)) for m in _ARITH_RE.finditer(q.get("explanation") or "")]
        results = [r for r in results if r is not None]
        if key_value is not None and results and abs(results[-1] - key_value) > 1e-6 * max(1.0, abs(key_value)):
            return (f"explanation computes {results[-1]:g} but the answer key option is {correct!r} "
                    f"(answer key contradicts its own working)"), details
    # Numbers in the answer must come from the passage/question or a verified calculation.
    sources = f"{ptext} {q['question_text']}"
    ungrounded = check_numeric_grounding(checked_text, sources, derived)
    details["ungrounded_numbers"] = ungrounded
    if ungrounded:
        return (f"answer uses numbers not found in the source passage or question and not derived by a "
                f"verified calculation: {[f'{v:g}' for v in ungrounded][:5]}"), details

    balanced, unbalanced = check_chemical_equations(checked_text, ptext)
    details["chemical_equations_balanced"] = balanced
    if unbalanced:
        return f"unbalanced chemical equation(s): {unbalanced}", details

    for prev in accepted:
        sim = compute_text_similarity(q["question_text"], prev["question_text"])
        if sim >= DUPLICATE_THRESHOLD:
            return f"near-duplicate of {prev['question_ref']} ({int(sim * 100)}% similar)", details

    return None, details


# ════════════════════════════════════════════════════════════════════
# Passage planning
# ════════════════════════════════════════════════════════════════════

def _difficulty_plan(total: int, difficulty: str, distribution: Optional[Dict[str, float]]) -> List[str]:
    if difficulty != "mixed" or not distribution:
        return [difficulty] * total
    levels = ["easy", "medium", "hard"]
    weights = [float(distribution.get(l, 0)) for l in levels]
    s = sum(weights) or 1.0
    raw = [w / s * total for w in weights]
    counts = [int(r) for r in raw]
    for i in sorted(range(3), key=lambda i: raw[i] - counts[i], reverse=True)[: total - sum(counts)]:
        counts[i] += 1
    pool = [l for l, c in zip(levels, counts) for _ in range(c)]
    # interleave so every section gets a spread
    return [pool[(i * 7) % len(pool)] for i in range(total)] if len(set(pool)) > 1 else pool


def _extend_for_long_answer(passage: Dict[str, Any], all_segments: List[Dict[str, Any]], limit: int = 1500) -> Dict[str, Any]:
    """Long answers need more material: append the following chunk(s) from the same page."""
    same_page = [s for s in all_segments
                 if s.get("page_number") == passage.get("page_number") and s.get("unit_name") == passage.get("unit_name")]
    try:
        idx = next(i for i, s in enumerate(same_page) if s.get("text") == passage.get("text"))
    except StopIteration:
        return passage
    text = passage.get("text", "")
    for nxt in same_page[idx + 1:] + list(reversed(same_page[:idx])):
        t = nxt.get("text", "")
        if len(text) + len(t) + 1 > limit:
            break
        text = f"{text} {t}" if nxt in same_page[idx + 1:] else f"{t} {text}"
    out = dict(passage)
    out["text"] = text
    return out


class PassagePlanner:
    """Assigns a distinct passage to each question slot, rotating across chapters; supplies reserves."""

    def __init__(self, primary: List[Dict[str, Any]], reserve: List[Dict[str, Any]], all_segments: List[Dict[str, Any]]):
        self.all_segments = all_segments
        self.units: List[str] = list(dict.fromkeys(p.get("unit_name") for p in primary))
        self.primary_by_unit: Dict[str, List[Dict]] = {u: [] for u in self.units}
        for p in primary:
            self.primary_by_unit[p["unit_name"]].append(p)
        self.reserve_by_unit: Dict[str, List[Dict]] = {u: [] for u in self.units}
        for r in reserve:
            if r.get("unit_name") in self.reserve_by_unit:
                self.reserve_by_unit[r["unit_name"]].append(r)
        self.used_keys: set = set()
        self.unit_load: Counter = Counter()
        self._rr = 0

    @staticmethod
    def _key(p: Dict[str, Any]) -> Tuple:
        return (p.get("page_number"), (p.get("text") or "")[:80])

    def _take(self, pool: List[Dict], prefer_long: bool) -> Optional[Dict]:
        cands = [p for p in pool if self._key(p) not in self.used_keys]
        if not cands:
            return None
        if prefer_long:
            cands = sorted(cands, key=lambda p: len(p.get("text", "")), reverse=True)
        choice = cands[0]
        self.used_keys.add(self._key(choice))
        return choice

    def next_primary(self, qtype: str) -> Optional[Dict[str, Any]]:
        """Pick the chapter with the fewest questions so far (round-robin tie-break)."""
        order = self.units[self._rr:] + self.units[: self._rr]
        self._rr = (self._rr + 1) % max(1, len(self.units))
        for unit in sorted(order, key=lambda u: self.unit_load[u]):
            p = self._take(self.primary_by_unit[unit], prefer_long=(qtype == "long_answer"))
            if p:
                self.unit_load[unit] += 1
                return self._prepare(p, qtype)
        return self.reserve(None, qtype)

    def reserve(self, unit: Optional[str], qtype: str) -> Optional[Dict[str, Any]]:
        """Another unused passage: same chapter first, then the least-used chapter."""
        units = ([unit] if unit else []) + sorted(self.units, key=lambda u: self.unit_load[u])
        for u in units:
            p = self._take(self.reserve_by_unit.get(u, []) + self.primary_by_unit.get(u, []),
                           prefer_long=(qtype == "long_answer"))
            if p:
                if u != unit:
                    self.unit_load[u] += 1
                return self._prepare(p, qtype)
        return None

    def _prepare(self, p: Dict[str, Any], qtype: str) -> Dict[str, Any]:
        return _extend_for_long_answer(p, self.all_segments) if qtype == "long_answer" else dict(p)


# ════════════════════════════════════════════════════════════════════
# LLM calls
# ════════════════════════════════════════════════════════════════════

class _Usage:
    def __init__(self):
        self.calls = 0
        self.prompt_tokens = 0
        self.completion_tokens = 0
        self.seconds = 0.0

    def add(self, meta: Dict[str, Any]):
        self.calls += 1
        tu = (meta or {}).get("token_usage") or {}
        self.prompt_tokens += tu.get("prompt_tokens") or 0
        self.completion_tokens += tu.get("completion_tokens") or 0
        self.seconds += (meta or {}).get("request_duration_seconds") or 0.0

    def as_dict(self) -> Dict[str, Any]:
        return {
            "llm_calls": self.calls,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "total_tokens": self.prompt_tokens + self.completion_tokens,
            "llm_seconds": round(self.seconds, 2),
        }


async def _call(provider: LLMProvider, usage: _Usage, system: str, user: str, schema: Dict, temperature: float,
                max_tokens: int) -> Dict[str, Any]:
    try:
        resp = await provider.generate_structured(
            system_prompt=system, user_prompt=user, response_schema=schema,
            temperature=temperature, max_tokens=max_tokens,
        )
    except LLMResponseError as e:
        usage.add(getattr(e, "metadata", {}))
        raise
    usage.add(resp.get("_llm_metadata", {}))
    return resp


async def verify_mcq_answer(provider, usage, system, passage, q) -> Dict[str, Any]:
    """Ask the model to answer the finished MCQ blind (answer key hidden) at temperature 0."""
    # 300-char reasoning (~75 tokens) + JSON wrapper + letter: 140 tokens is a safe upper bound.
    resp = await _call(provider, usage, system, build_verify_prompt(passage, q), VERIFY_SCHEMA, 0.0, 140)
    derived = str(resp.get("answer", "")).strip().upper()[:1]
    return {"method": "independent_llm_rederivation", "derived_answer": derived,
            "answer_key": q["correct_answer"], "agrees": derived == q["correct_answer"]}


# ════════════════════════════════════════════════════════════════════
# Public entry point
# ════════════════════════════════════════════════════════════════════

async def generate_questions_batched(
    gen_request_id: str,
    class_name: str,
    subject: str,
    difficulty: str,
    difficulty_distribution: Optional[Dict],
    sections: List[Dict],
    units: List[Dict],
    topics: List[Dict],
    content_segments: List[Dict],
    on_batch_progress: Optional[Callable[[str, str], None]] = None,
    provider: Optional[LLMProvider] = None,
    reserve_segments: Optional[List[Dict]] = None,
    all_segments: Optional[List[Dict]] = None,
    verify_mcq: bool = True,
) -> Dict[str, Any]:
    """
    Generate each section as its own batch (MCQ, then Short Answer, then Long Answer), one grounded
    question per LLM request. Returns:
        {"questions": [...], "complete": bool, "batch_reports": [...],
         "used_passages": [...], "_llm_metadata": {...}}
    Never pads missing questions; `complete` is False if any section is short.
    Raises LLMUnavailableError if the server becomes unreachable.
    """
    if not content_segments:
        raise ValueError("No content segments provided. Cannot generate syllabus-grounded questions.")

    provider = provider or get_llm_provider()
    progress = on_batch_progress or (lambda label, msg: None)
    system = build_system_prompt(class_name, subject)
    planner = PassagePlanner(content_segments, reserve_segments or [], all_segments or content_segments)
    usage = _Usage()
    t_start = time.time()

    total = sum(s["count"] for s in sections)
    diff_plan = _difficulty_plan(total, difficulty, difficulty_distribution)
    slot_idx = 0

    accepted: List[Dict[str, Any]] = []
    used_passages: List[Dict[str, Any]] = []
    batch_reports: List[Dict[str, Any]] = []

    for b_idx, section in enumerate(sections):
        qtype, count, marks = section["question_type"], section["count"], float(section["marks_per_question"])
        label = QTYPE_LABEL[qtype]
        b_t0 = time.time()
        b_usage_before = usage.as_dict()
        batch_qs: List[Dict[str, Any]] = []
        rejections: List[Dict[str, Any]] = []
        progress(f"Batch {b_idx + 1}/{len(sections)}", f"Generating {label} Questions ({count} x {marks:g} marks)...")

        for n in range(1, count + 1):
            q_diff = diff_plan[slot_idx] if slot_idx < len(diff_plan) else difficulty
            slot_idx += 1
            ref = f"{REF_PREFIX[qtype]}_{n}"
            passage = planner.next_primary(qtype)
            feedback = None
            success = False
            attempts = 0
            q_t0 = time.time()

            while passage is not None and attempts < MAX_ATTEMPTS_PER_QUESTION:
                attempts += 1
                temperature = 0.4 if attempts == 1 else 0.6
                same_chapter = [a["question_text"] for a in accepted + batch_qs
                                if a.get("unit_name") == passage.get("unit_name")]
                prompt = build_question_prompt(qtype, passage, q_diff, marks, same_chapter, feedback)
                reason = None
                q = None
                try:
                    raw = await _call(provider, usage, system, prompt, SCHEMAS[qtype], temperature, NUM_PREDICT[qtype])
                    q = assemble_question(raw, qtype, passage, q_diff, marks, ref)
                    if qtype == "mcq":
                        q = sanitize_question(q, class_name, idx=0)          # text sanitation only
                        q = place_correct_option(q, MCQ_KEY_PATTERN[(n - 1) % len(MCQ_KEY_PATTERN)])
                    reason, details = validate_generated_question(q, passage, accepted + batch_qs)
                    if reason is None and qtype == "mcq" and verify_mcq:
                        ver = await verify_mcq_answer(provider, usage, system, passage, q)
                        details["answer_verification"] = ver
                        if not ver["agrees"]:
                            reason = (f"answer key {ver['answer_key']} not confirmed: independent re-derivation chose "
                                      f"{ver['derived_answer']} (ambiguous question or wrong key)")
                    if reason is None:
                        q["validation"] = {"status": "passed", **details}
                        q["generation"] = {
                            "attempts": attempts,
                            "seconds": round(time.time() - q_t0, 1),
                            "passage_reselected": attempts > 2,
                        }
                        batch_qs.append(q)
                        used_passages.append(passage)
                        success = True
                        progress(f"  {ref}", f"OK  [{passage.get('unit_name', '')[:38]} | p.{passage.get('page_number')}] "
                                             f"{round(time.time() - q_t0, 1)}s, attempt {attempts}")
                        break
                except LLMTimeoutError as e:
                    reason = f"LLM request timed out: {e}"
                except LLMUnavailableError:
                    raise
                except (LLMResponseError, ValueError, KeyError, TypeError, StopIteration) as e:
                    reason = f"unusable LLM output: {type(e).__name__}: {e}"

                rejections.append({"question_ref": ref, "attempt": attempts, "page": passage.get("page_number"),
                                   "chapter": passage.get("unit_name"), "reason": reason,
                                   "rejected_question": (q or {}).get("question_text"),
                                   "rejected_answer": ((q or {}).get("answer_guidance") or (q or {}).get("explanation"))})
                progress(f"  {ref}", f"rejected (attempt {attempts}): {reason[:140]}")
                feedback = reason
                if attempts >= 2:       # passage may simply be unsuitable — move to a reserve passage
                    passage = planner.reserve(passage.get("unit_name"), qtype)
                    feedback = None

            if not success:
                progress(f"  {ref}", f"FAILED after {attempts} attempt(s) — no valid question produced")

        b_usage_after = usage.as_dict()
        batch_reports.append({
            "batch": b_idx + 1,
            "question_type": qtype,
            "requested": count,
            "generated": len(batch_qs),
            "marks_per_question": marks,
            "status": "success" if len(batch_qs) == count else "failed",
            "duration_seconds": round(time.time() - b_t0, 2),
            "llm_calls": b_usage_after["llm_calls"] - b_usage_before["llm_calls"],
            "completion_tokens": b_usage_after["completion_tokens"] - b_usage_before["completion_tokens"],
            "rejected_attempts": rejections,
        })
        progress(f"Batch {b_idx + 1}/{len(sections)}", f"{len(batch_qs)}/{count} generated "
                                                       f"in {round(time.time() - b_t0, 1)}s")
        accepted.extend(batch_qs)

    complete = all(br["status"] == "success" for br in batch_reports)
    u = usage.as_dict()
    meta = {
        "provider": getattr(provider, "provider_name", "unknown"),
        "model": getattr(provider, "model", "unknown"),
        "api_request_made": u["llm_calls"] > 0,
        "api_request_succeeded": u["llm_calls"] > 0,
        "fallback_invoked": False,
        "fallback_reason": None,
        "token_usage": {k: u[k] for k in ("prompt_tokens", "completion_tokens", "total_tokens")},
        "llm_calls": u["llm_calls"],
        "request_duration_seconds": u["llm_seconds"],
        "wall_clock_seconds": round(time.time() - t_start, 2),
        "generation_strategy": "per-type batches, one grounded question per request, validated before acceptance",
        "batch_count": len(sections),
        "retries": sum(len(b["rejected_attempts"]) for b in batch_reports),
    }
    return {
        "questions": accepted,
        "complete": complete,
        "batch_reports": batch_reports,
        "used_passages": used_passages,
        "_llm_metadata": meta,
    }
