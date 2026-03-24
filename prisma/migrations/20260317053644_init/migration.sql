-- CreateEnum
CREATE TYPE "Difficulty" AS ENUM ('easy', 'medium', 'hard');

-- CreateEnum
CREATE TYPE "QuestionType" AS ENUM ('MCQ', 'MSQ', 'NAT');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('pending', 'in_progress', 'done', 'failed');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('in_progress', 'completed', 'expired', 'abandoned');

-- CreateTable
CREATE TABLE "questions" (
    "id" TEXT NOT NULL,
    "set_number" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "topic" TEXT,
    "subtopic" TEXT,
    "difficulty" "Difficulty" NOT NULL,
    "marks" INTEGER NOT NULL,
    "question_type" "QuestionType" NOT NULL,
    "question_text" TEXT NOT NULL,
    "options" JSONB,
    "correct_answer" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "diagram" JSONB,
    "negative_marks" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "validated" BOOLEAN NOT NULL DEFAULT false,
    "is_staged" BOOLEAN NOT NULL DEFAULT true,
    "generated_by" TEXT,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "used_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mock_sets" (
    "id" TEXT NOT NULL,
    "set_number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "total_questions" INTEGER NOT NULL DEFAULT 65,
    "total_marks" INTEGER NOT NULL DEFAULT 100,
    "is_ready" BOOLEAN NOT NULL DEFAULT false,
    "generated_date" TIMESTAMP(3),
    "subject_breakdown" JSONB,

    CONSTRAINT "mock_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_jobs" (
    "id" TEXT NOT NULL,
    "set_number" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'pending',
    "model_used" TEXT,
    "questions_target" INTEGER NOT NULL,
    "questions_generated" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "error_log" TEXT,

    CONSTRAINT "generation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "browser_attempts" (
    "id" TEXT NOT NULL,
    "browser_id" TEXT NOT NULL,
    "set_number" INTEGER NOT NULL,
    "attempt_date" TEXT NOT NULL,
    "status" "AttemptStatus" NOT NULL DEFAULT 'in_progress',
    "started_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),
    "time_taken_secs" INTEGER,
    "score" DOUBLE PRECISION,
    "correct_count" INTEGER,
    "wrong_count" INTEGER,
    "skipped_count" INTEGER,
    "answers" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "browser_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mock_sets_set_number_key" ON "mock_sets"("set_number");

-- CreateIndex
CREATE UNIQUE INDEX "browser_attempts_browser_id_set_number_attempt_date_key" ON "browser_attempts"("browser_id", "set_number", "attempt_date");
