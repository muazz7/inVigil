-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'TEACHER', 'INVIGILATOR', 'STUDENT');

-- CreateEnum
CREATE TYPE "ExamState" AS ENUM ('DRAFT', 'PUBLISHED', 'RUNNING', 'CLOSED');

-- CreateEnum
CREATE TYPE "ResultVisibility" AS ENUM ('HIDDEN', 'SCORE_ONLY', 'SAMPLE_CASES', 'FULL');

-- CreateEnum
CREATE TYPE "Language" AS ENUM ('c', 'cpp', 'python', 'java');

-- CreateEnum
CREATE TYPE "Difficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateEnum
CREATE TYPE "SessionState" AS ENUM ('CREATED', 'PREFLIGHT_PASSED', 'ACTIVE', 'FROZEN', 'SUBMITTED', 'EXPIRED', 'REVOKED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "roll_number" TEXT,
    "password_hash" TEXT NOT NULL,
    "disabled" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "family" UUID NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_agent" TEXT,
    "ip" TEXT,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "term" TEXT NOT NULL,
    "owner_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enrolments" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrolments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exams" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "state" "ExamState" NOT NULL DEFAULT 'DRAFT',
    "opens_at" TIMESTAMPTZ(3) NOT NULL,
    "closes_at" TIMESTAMPTZ(3) NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "allowed_languages" "Language"[],
    "result_visibility" "ResultVisibility" NOT NULL DEFAULT 'HIDDEN',
    "lockdown_policy" JSONB NOT NULL,
    "published_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "problems" (
    "id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "statement_markdown" TEXT NOT NULL,
    "difficulty" "Difficulty" NOT NULL DEFAULT 'MEDIUM',
    "max_score" DECIMAL(10,2) NOT NULL DEFAULT 100,
    "comparison" TEXT NOT NULL DEFAULT 'trim_trailing',
    "epsilon" DOUBLE PRECISION NOT NULL DEFAULT 0.000001,
    "limits" JSONB NOT NULL,
    "starter_code" JSONB NOT NULL,
    "testset_version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "problems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reference_solutions" (
    "id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "source" TEXT NOT NULL,
    "last_verdict" TEXT,
    "last_verified" TIMESTAMPTZ(3),

    CONSTRAINT "reference_solutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "test_cases" (
    "id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "is_sample" BOOLEAN NOT NULL DEFAULT false,
    "points" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "input_key" TEXT NOT NULL,
    "expected_output_key" TEXT NOT NULL,
    "input_bytes" INTEGER NOT NULL,
    "expected_output_bytes" INTEGER NOT NULL,
    "input_sha256" TEXT NOT NULL,

    CONSTRAINT "test_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "exam_sessions" (
    "id" UUID NOT NULL,
    "exam_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "state" "SessionState" NOT NULL DEFAULT 'CREATED',
    "started_at" TIMESTAMPTZ(3),
    "ends_at" TIMESTAMPTZ(3),
    "submitted_at" TIMESTAMPTZ(3),
    "extension_minutes" INTEGER NOT NULL DEFAULT 0,
    "current_problem_id" UUID,
    "warnings_issued" INTEGER NOT NULL DEFAULT 0,
    "capabilities" JSONB,
    "preflight_checks" JSONB,
    "consent_version" TEXT,
    "head_hash" TEXT,
    "head_signature" TEXT,
    "chain_verified" BOOLEAN,
    "blob_key" TEXT,
    "last_batch_seq" INTEGER,
    "integrity_report" JSONB,
    "integrity_index" INTEGER,
    "analysis_version" INTEGER,
    "analysed_at" TIMESTAMPTZ(3),
    "total_score" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "exam_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drafts" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "source" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submissions" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "problem_id" UUID NOT NULL,
    "language" "Language" NOT NULL,
    "source" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "verdict" TEXT,
    "score" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "max_score" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "cases_passed" INTEGER NOT NULL DEFAULT 0,
    "cases_total" INTEGER NOT NULL DEFAULT 0,
    "is_final" BOOLEAN NOT NULL DEFAULT false,
    "result_json" JSONB,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "graded_at" TIMESTAMPTZ(3),
    "override_score" DECIMAL(10,2),
    "override_reason" TEXT,
    "override_by_id" UUID,

    CONSTRAINT "submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "executions" (
    "id" UUID NOT NULL,
    "session_id" UUID,
    "problem_id" UUID,
    "mode" TEXT NOT NULL,
    "language" "Language" NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "verdict" TEXT,
    "cases_passed" INTEGER NOT NULL DEFAULT 0,
    "cases_total" INTEGER NOT NULL DEFAULT 0,
    "queued_ms" INTEGER,
    "compile_ms" INTEGER,
    "total_wall_ms" INTEGER,
    "cached" BOOLEAN NOT NULL DEFAULT false,
    "runner_name" TEXT,
    "result_json" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "event_batches" (
    "session_id" UUID NOT NULL,
    "batch_seq" INTEGER NOT NULL,
    "prev_hash" TEXT,
    "hash" TEXT NOT NULL,
    "event_count" INTEGER NOT NULL,
    "delta_count" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "object_key" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_batches_pkey" PRIMARY KEY ("session_id","batch_seq")
);

-- CreateTable
-- P0-04: `session_events` is RANGE-partitioned by month on `ts`. Prisma cannot
-- express this, so the PARTITION BY clause and the partition-management
-- function below are maintained by hand. Retention (PROVENANCE_RETENTION_DAYS)
-- then drops a whole partition instead of running a DELETE over hundreds of
-- millions of rows.
--
-- The partition key must be part of the primary key, which is why the key is
-- (session_id, seq, ts) rather than (session_id, seq).
CREATE TABLE "session_events" (
    "session_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "ts" TIMESTAMPTZ(3) NOT NULL,
    "t_ms" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "class" TEXT NOT NULL,
    "batch_seq" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,

    CONSTRAINT "session_events_pkey" PRIMARY KEY ("session_id","seq","ts")
) PARTITION BY RANGE ("ts");

-- Creates the monthly partition covering `at`, if it does not already exist.
-- Called by the API at boot and by a scheduled job; safe to call repeatedly.
CREATE OR REPLACE FUNCTION ensure_session_events_partition(at TIMESTAMPTZ)
RETURNS TEXT AS $$
DECLARE
    start_ts TIMESTAMPTZ := date_trunc('month', at);
    end_ts   TIMESTAMPTZ := date_trunc('month', at) + INTERVAL '1 month';
    part     TEXT := 'session_events_' || to_char(date_trunc('month', at), 'YYYY_MM');
BEGIN
    IF to_regclass(part) IS NULL THEN
        EXECUTE format(
            'CREATE TABLE %I PARTITION OF session_events FOR VALUES FROM (%L) TO (%L)',
            part, start_ts, end_ts
        );
    END IF;
    RETURN part;
END;
$$ LANGUAGE plpgsql;

-- Anything outside a declared month lands here rather than erroring an INSERT
-- mid-exam. A non-empty default partition is an alert, not a normal state.
CREATE TABLE "session_events_default" PARTITION OF "session_events" DEFAULT;

-- Current month, plus the next two, so a fresh install can record immediately.
SELECT ensure_session_events_partition(now());
SELECT ensure_session_events_partition(now() + INTERVAL '1 month');
SELECT ensure_session_events_partition(now() + INTERVAL '2 months');

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "reason" TEXT,
    "meta" JSONB,
    "ip" TEXT,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_idx" ON "users"("role");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_idx" ON "refresh_tokens"("family");

-- CreateIndex
CREATE UNIQUE INDEX "courses_code_term_key" ON "courses"("code", "term");

-- CreateIndex
CREATE INDEX "enrolments_user_id_idx" ON "enrolments"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "enrolments_course_id_user_id_key" ON "enrolments"("course_id", "user_id");

-- CreateIndex
CREATE INDEX "exams_course_id_state_idx" ON "exams"("course_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "problems_exam_id_index_key" ON "problems"("exam_id", "index");

-- CreateIndex
CREATE UNIQUE INDEX "reference_solutions_problem_id_language_key" ON "reference_solutions"("problem_id", "language");

-- CreateIndex
CREATE INDEX "test_cases_problem_id_is_sample_idx" ON "test_cases"("problem_id", "is_sample");

-- CreateIndex
CREATE UNIQUE INDEX "test_cases_problem_id_index_key" ON "test_cases"("problem_id", "index");

-- CreateIndex
CREATE INDEX "exam_sessions_exam_id_state_idx" ON "exam_sessions"("exam_id", "state");

-- CreateIndex
CREATE INDEX "exam_sessions_state_ends_at_idx" ON "exam_sessions"("state", "ends_at");

-- CreateIndex
CREATE UNIQUE INDEX "exam_sessions_exam_id_student_id_key" ON "exam_sessions"("exam_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "drafts_session_id_problem_id_key" ON "drafts"("session_id", "problem_id");

-- CreateIndex
CREATE INDEX "submissions_session_id_problem_id_idx" ON "submissions"("session_id", "problem_id");

-- CreateIndex
CREATE INDEX "submissions_problem_id_is_final_idx" ON "submissions"("problem_id", "is_final");

-- CreateIndex
CREATE INDEX "executions_session_id_created_at_idx" ON "executions"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "executions_source_sha256_idx" ON "executions"("source_sha256");

-- CreateIndex
CREATE INDEX "session_events_session_id_ts_idx" ON "session_events"("session_id", "ts");

-- CreateIndex
CREATE INDEX "session_events_type_ts_idx" ON "session_events"("type", "ts");

-- CreateIndex
CREATE INDEX "audit_log_target_type_target_id_idx" ON "audit_log"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "audit_log_actor_id_at_idx" ON "audit_log"("actor_id", "at");

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "courses" ADD CONSTRAINT "courses_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exams" ADD CONSTRAINT "exams_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "problems" ADD CONSTRAINT "problems_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reference_solutions" ADD CONSTRAINT "reference_solutions_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_cases" ADD CONSTRAINT "test_cases_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_exam_id_fkey" FOREIGN KEY ("exam_id") REFERENCES "exams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "exam_sessions" ADD CONSTRAINT "exam_sessions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "exam_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "exam_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "executions" ADD CONSTRAINT "executions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "exam_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "executions" ADD CONSTRAINT "executions_problem_id_fkey" FOREIGN KEY ("problem_id") REFERENCES "problems"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "event_batches" ADD CONSTRAINT "event_batches_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "exam_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
