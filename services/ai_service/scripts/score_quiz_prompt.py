"""Score the quiz prompt against the golden set (Phase 1 stand-in for fine-tuning).

Run from services/ai_service:
    python scripts/score_quiz_prompt.py            # mock provider, free, checks the contract
    python scripts/score_quiz_prompt.py --live     # uses AI_PROVIDER_MODE (gemini or groq) + key

For each golden skill it builds the real prompt, gets a quiz, runs quality checks and
reports how closely the questions match the golden topics. The mock provider ignores the
prompt, so only --live shows whether a prompt change is actually better.
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

GOLDEN_PATH = ROOT / "tests" / "golden" / "quiz_golden.json"
BANNED = ("all of the above", "none of the above")


def load_golden(path: Path = GOLDEN_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _tokens(text: str) -> set[str]:
    return set(re.findall(r"[a-z0-9_]+", text.lower()))


def _similarity(a: str, b: str) -> float:
    ta, tb = _tokens(a), _tokens(b)
    return len(ta & tb) / len(ta | tb) if ta | tb else 0.0


def check_quiz(questions, expected: int = 10) -> list[str]:
    """Return a list of problems. An empty list means every check passed."""
    problems: list[str] = []
    if not isinstance(questions, list) or len(questions) != expected:
        return [f"expected exactly {expected} questions"]

    prompts = []
    positions = []
    for number, q in enumerate(questions, start=1):
        if not isinstance(q, dict):
            problems.append(f"Q{number}: not an object")
            continue
        text = q.get("prompt")
        if not isinstance(text, str) or not text.strip():
            problems.append(f"Q{number}: empty prompt")
        else:
            prompts.append(text.strip().lower())

        options = q.get("options")
        if not isinstance(options, list) or len(options) != 4:
            problems.append(f"Q{number}: needs exactly 4 options")
        else:
            if not all(isinstance(o, str) and o.strip() for o in options):
                problems.append(f"Q{number}: empty or non-text option")
            else:
                lowered = [o.strip().lower() for o in options]
                if len(set(lowered)) != 4:
                    problems.append(f"Q{number}: duplicate options")
                if any(b in o for o in lowered for b in BANNED):
                    problems.append(f"Q{number}: uses an 'all/none of the above' option")

        index = q.get("correct_index")
        if isinstance(index, bool) or not isinstance(index, int) or not 0 <= index <= 3:
            problems.append(f"Q{number}: correct_index must be an integer from 0 to 3")
        else:
            positions.append(index)

    if len(set(prompts)) != len(prompts):
        problems.append("duplicate question prompts")
    if expected >= 10 and positions and max(positions.count(p) for p in range(4)) > expected * 0.6:
        problems.append("correct answers are bunched in one position")
    return problems


def golden_overlap(questions, golden_questions) -> float:
    """Average best word-overlap (0 to 1) of each generated question with the golden set."""
    if not isinstance(questions, list) or not questions:
        return 0.0
    best = []
    for q in questions:
        text = q.get("prompt", "") if isinstance(q, dict) else ""
        best.append(max(_similarity(text, g["prompt"]) for g in golden_questions))
    return sum(best) / len(best)


def score_skill(skill_key: str, level: int, golden_questions, live: bool) -> dict:
    from app.prompts import build_prompt
    from app.providers import get_primary
    from app.providers.mock import MockProvider
    from app.schemas import GenerationRequest

    request = GenerationRequest(task="quiz", skillKey=skill_key, level=level, promptVersion="v1")
    prompt = build_prompt(request)
    provider = get_primary() if live else MockProvider()
    try:
        payload = provider.generate(prompt, "quiz", timeout=60)
        questions = payload.get("questions") if isinstance(payload, dict) else None
    except Exception as exc:  # noqa: BLE001
        return {"skill": skill_key, "provider": provider.name, "score": 0.0,
                "problems": [f"generation failed: {exc}"], "overlap": 0.0}

    problems = check_quiz(questions, 10)
    checks_total = 10
    score = max(0.0, 100.0 * (checks_total - len(problems)) / checks_total)
    return {
        "skill": skill_key,
        "provider": provider.name,
        "score": score,
        "problems": problems,
        "overlap": golden_overlap(questions, golden_questions),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--live", action="store_true", help="use the real provider from AI_PROVIDER_MODE")
    parser.add_argument("--min-score", type=float, default=80.0)
    args = parser.parse_args()

    golden = load_golden()
    failed = False
    for skill_key, entry in golden["skills"].items():
        result = score_skill(skill_key, entry["level"], entry["questions"], args.live)
        print(f"{skill_key}: score {result['score']:.0f}/100 "
              f"(provider {result['provider']}, golden overlap {result['overlap']:.2f})")
        for problem in result["problems"]:
            print(f"  - {problem}")
        if result["score"] < args.min_score:
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())