import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import score_quiz_prompt as scorer  # noqa: E402

from app.prompts import build_prompt  # noqa: E402
from app.schemas import GenerationRequest  # noqa: E402


def _request(task: str, level: int = 1) -> GenerationRequest:
    return GenerationRequest(task=task, skillKey="sql", level=level, promptVersion="v1")


def test_quiz_prompt_has_required_rules():
    text = build_prompt(_request("quiz"))
    assert "exactly 10" in text
    assert "exactly 4 options" in text
    assert "correct_index" in text
    assert "Beginner" in text
    assert "no markdown" in text


def test_retest_prompt_asks_for_five():
    assert "exactly 5" in build_prompt(_request("retest", 1))


def test_prompt_carries_no_personal_fields():
    text = build_prompt(_request("quiz"))
    assert "email" not in text.lower()


def test_golden_set_is_valid():
    golden = scorer.load_golden()
    assert len(golden["skills"]) == 2
    for entry in golden["skills"].values():
        assert scorer.check_quiz(entry["questions"], 10) == []


def test_scorer_passes_mock_quiz():
    golden = scorer.load_golden()
    entry = golden["skills"]["sql"]
    result = scorer.score_skill("sql", entry["level"], entry["questions"], live=False)
    assert result["score"] == 100.0


def test_scorer_catches_bad_quizzes():
    good = scorer.load_golden()["skills"]["sql"]["questions"]
    assert scorer.check_quiz(good[:9], 10)
    duplicate = [dict(q) for q in good]
    duplicate[0]["options"] = ["A", "A", "B", "C"]
    assert any("duplicate options" in p for p in scorer.check_quiz(duplicate, 10))
    bad_index = [dict(q) for q in good]
    bad_index[0]["correct_index"] = True
    assert any("correct_index" in p for p in scorer.check_quiz(bad_index, 10))