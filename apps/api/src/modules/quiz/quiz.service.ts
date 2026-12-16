import type { Level } from "@ai-mentor/shared";
import type { QueryResultRow } from "pg";
import { generate } from "../../ai/client";
import { ensureCatalog, skillIdForKey } from "../../db/catalog";
import { query } from "../../db/pool";
import { badRequest, forbidden, unprocessable } from "../../errors";
import { upsertTopicDone } from "../path/topicDone";

export type QuizMode = "initial" | "retest" | "lesson_check";

interface Question {
  prompt: string;
  options: string[];
  correct_index: number;
}

interface GenerationResult {
  success: boolean;
  data: { questions: Question[] };
}

interface QuizRow extends QueryResultRow {
  quiz_id: string;
  student_id: string;
  skill_id: string;
  score: number;
  verified_level: Level | null;
  quiz_mode: QuizMode;
  quiz_level: Level | null;
  submitted_at: Date | null;
  path_id: string | null;
  topic: string | null;
}

interface KeyRow extends QueryResultRow {
  question_id: string;
  correct_option: number;
  explanation: string | null;
}

const PASS = { initial: 6, retest: 3, lesson_check: 3 } as const;

function checkQuestions(questions: unknown, expected: number): asserts questions is Question[] {
  if (!Array.isArray(questions) || questions.length !== expected) {
    throw unprocessable(`The AI returned the wrong number of questions (expected ${expected})`);
  }
  for (const question of questions) {
    if (!question || typeof question.prompt !== "string" || !question.prompt.trim()) {
      throw unprocessable("The AI returned a question without a prompt");
    }
    if (!Array.isArray(question.options) || question.options.length !== 4 ||
        !question.options.every((option: unknown) => typeof option === "string" && option.trim().length > 0)) {
      throw unprocessable("Every question must have four text options");
    }
    if (!Number.isInteger(question.correct_index) || question.correct_index < 0 || question.correct_index > 3) {
      throw unprocessable("Every question needs one valid correct option");
    }
  }
}

export interface DeliveredQuestion {
  questionId: string;
  prompt: string;
  options: string[];
}

export interface QuizDelivery {
  quizId: string;
  skillKey: string;
  mode: QuizMode;
  level: Level | null;
  questionCount: number;
  questions: DeliveredQuestion[];
}

export async function generateQuiz(
  userId: string,
  skillKey: string,
  level: Level,
  mode: QuizMode = "initial",
  pathId?: string,
  topic?: string,
): Promise<QuizDelivery> {
  await ensureCatalog();
  const skillId = await skillIdForKey(skillKey);
  const task = mode === "lesson_check" ? "lesson_check" : mode === "retest" ? "retest" : "quiz";
  const expected = task === "quiz" ? 10 : 5;
  const result = await generate<GenerationResult>(task, {
    task, skillKey, level, topic, promptVersion: process.env.PROMPT_VERSION ?? "v1",
  });
  checkQuestions(result?.data?.questions, expected);

  const inserted = await query<{ quiz_id: string }>(
    `INSERT INTO quiz_results
       (student_id, skill_id, score, quiz_mode, quiz_level, path_id, topic)
     VALUES ($1, $2, 0, $3, $4, $5, $6) RETURNING quiz_id`,
    [userId, skillId, mode, level, pathId ?? null, topic ?? null],
  );
  const quizId = inserted[0].quiz_id;
  for (const question of result.data.questions) {
    await query(
      `INSERT INTO quiz_questions (quiz_id, kind, prompt, options, correct_option, explanation)
       VALUES ($1, $2, $3, $4, $5, '')`,
      [quizId, task === "lesson_check" ? "lesson_check" : "skill_quiz",
        question.prompt, JSON.stringify(question.options), question.correct_index],
    );
  }
  return deliver(userId, quizId);
}

async function ownedQuiz(userId: string, quizId: string): Promise<QuizRow> {
  const rows = await query<QuizRow>(
    `SELECT quiz_id, student_id, skill_id, score, verified_level, quiz_mode,
            quiz_level, submitted_at, path_id, topic
       FROM quiz_results WHERE quiz_id = $1`,
    [quizId],
  );
  const quiz = rows[0];
  if (!quiz) throw badRequest("That quiz does not exist");
  if (quiz.student_id !== userId) throw forbidden();
  return quiz;
}

async function deliver(userId: string, quizId: string): Promise<QuizDelivery> {
  const quiz = await ownedQuiz(userId, quizId);
  const skill = await query<{ skill_key: string }>("SELECT skill_key FROM skills WHERE skill_id = $1", [quiz.skill_id]);
  const questions = await query<DeliveredQuestion & QueryResultRow>(
    "SELECT question_id, prompt, options FROM quiz_questions WHERE quiz_id = $1 ORDER BY question_id",
    [quizId],
  );
  return {
    quizId,
    skillKey: skill[0]?.skill_key ?? "",
    mode: quiz.quiz_mode,
    level: quiz.quiz_level,
    questionCount: questions.length,
    questions: questions.map((row) => ({
      questionId: row.question_id,
      prompt: row.prompt,
      options: Array.isArray(row.options) ? row.options : JSON.parse(String(row.options)),
    })),
  };
}

export function getDelivery(userId: string, quizId: string): Promise<QuizDelivery> {
  return deliver(userId, quizId);
}

export interface QuizAnswer { questionId: string; selectedOption: number }

export interface QuizOutcome {
  quizId: string;
  score: number;
  questionCount: number;
  passed: boolean;
  verifiedLevel: Level | null;
  retestLevel: number | null;
  pathId: string | null;
  topic: string | null;
}

/** Scoring happens here: the browser never supplies a score or an answer key (FR-A10, DT-08). */
export async function submitQuiz(userId: string, quizId: string, answers: unknown): Promise<QuizOutcome> {
  const quiz = await ownedQuiz(userId, quizId);
  if (quiz.submitted_at) throw badRequest("This quiz has already been submitted");
  if (!Array.isArray(answers)) throw badRequest("Answers must be a list");

  const key = await query<KeyRow>(
    "SELECT question_id, correct_option, explanation FROM quiz_questions WHERE quiz_id = $1", [quizId],
  );
  if (answers.length !== key.length) throw badRequest("Answer every question exactly once");
  const selected = new Map<string, number>();
  for (const raw of answers) {
    const answer = raw as Partial<QuizAnswer>;
    if (typeof answer?.questionId !== "string" || !key.some((k) => k.question_id === answer.questionId)) {
      throw badRequest("An answer refers to a question outside this quiz");
    }
    if (!Number.isInteger(answer.selectedOption) || answer.selectedOption! < 0 || answer.selectedOption! > 3) {
      throw badRequest("Choose one option from 0 to 3");
    }
    if (selected.has(answer.questionId)) throw badRequest("A question was answered twice");
    selected.set(answer.questionId, answer.selectedOption!);
  }
  if (selected.size !== key.length) throw badRequest("Answer every question exactly once");

  const score = key.reduce((sum, question) => sum + (selected.get(question.question_id) === question.correct_option ? 1 : 0), 0);
  const passed = score >= PASS[quiz.quiz_mode];
  const verifiedLevel = passed && quiz.quiz_level !== null ? quiz.quiz_level : null;

  await query(
    "UPDATE quiz_results SET score = $1, verified_level = $2, submitted_at = now() WHERE quiz_id = $3",
    [score, verifiedLevel, quizId],
  );
  if (passed && quiz.quiz_mode !== "lesson_check") {
    await query(
      `INSERT INTO student_skills (student_id, skill_id, declared_level, verified_level)
       VALUES ($1, $2, 0, $3)
       ON CONFLICT (student_id, skill_id) DO UPDATE SET verified_level = EXCLUDED.verified_level`,
      [userId, quiz.skill_id, verifiedLevel],
    );
  }
  if (passed && quiz.quiz_mode === "lesson_check" && quiz.path_id && quiz.topic) {
    const skill = await query<{ skill_key: string }>("SELECT skill_key FROM skills WHERE skill_id = $1", [quiz.skill_id]);
    await upsertTopicDone(quiz.path_id, skill[0].skill_key, quiz.topic);
  }

  return {
    quizId, score, questionCount: key.length, passed, verifiedLevel,
    retestLevel: passed || quiz.quiz_level === null ? null : Math.max(0, quiz.quiz_level - 1),
    pathId: quiz.path_id,
    topic: quiz.topic,
  };
}

export async function getResult(userId: string, quizId: string) {
  const quiz = await ownedQuiz(userId, quizId);
  if (!quiz.submitted_at) throw badRequest("This quiz has not been submitted yet");
  const key = await query<KeyRow & { prompt: string; options: unknown }>(
    `SELECT q.question_id, q.correct_option, q.explanation, q.prompt, q.options
       FROM quiz_questions q WHERE q.quiz_id = $1 ORDER BY q.question_id`,
    [quizId],
  );
  return {
    quizId,
    score: quiz.score,
    questionCount: key.length,
    passed: quiz.score >= PASS[quiz.quiz_mode],
    verifiedLevel: quiz.verified_level,
    questions: key.map((row) => ({
      questionId: row.question_id,
      prompt: row.prompt,
      options: Array.isArray(row.options) ? row.options : JSON.parse(String(row.options)),
      correctOption: row.correct_option,
      explanation: row.explanation ?? "",
    })),
  };
}
