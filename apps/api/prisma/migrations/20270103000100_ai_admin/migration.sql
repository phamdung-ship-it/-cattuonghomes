-- CreateTable
CREATE TABLE "ai_call" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "model" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'OK',
    "refusal" TEXT,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read" INTEGER NOT NULL DEFAULT 0,
    "cache_write" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "cost_vnd" DECIMAL(14,0),
    "user_id" UUID,
    "seat" TEXT,
    "project_code" TEXT,
    "reference_on" DATE,
    "question" TEXT NOT NULL DEFAULT '',
    "answer" TEXT NOT NULL DEFAULT '',
    "sources" JSONB NOT NULL DEFAULT '[]',
    "error" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_call_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_feedback" (
    "id" UUID NOT NULL,
    "call_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_model_price" (
    "id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'OpenAI',
    "model" TEXT NOT NULL,
    "price_in" DECIMAL(10,4) NOT NULL,
    "price_out" DECIMAL(10,4) NOT NULL,
    "price_cache_read" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "price_cache_write" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "vnd_rate" INTEGER NOT NULL DEFAULT 26000,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_model_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_benchmark_set" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "project_code" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "min_correct" INTEGER NOT NULL DEFAULT 90,
    "min_sourced" INTEGER NOT NULL DEFAULT 100,
    "max_expired" INTEGER NOT NULL DEFAULT 0,
    "min_field" INTEGER NOT NULL DEFAULT 95,
    "note" TEXT NOT NULL DEFAULT '',
    "request_id" UUID,
    "created_by_id" UUID,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_benchmark_set_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_benchmark_question" (
    "id" UUID NOT NULL,
    "set_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "question" TEXT NOT NULL,
    "origin" TEXT NOT NULL DEFAULT '',
    "module" TEXT NOT NULL DEFAULT '',
    "expected" TEXT NOT NULL,
    "reference_on" DATE,
    "quick_intent" TEXT NOT NULL DEFAULT '',
    "expected_sources" TEXT NOT NULL DEFAULT '',
    "required_keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "forbidden_keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pass_rule" TEXT NOT NULL DEFAULT '',
    "needs_review" BOOLEAN NOT NULL DEFAULT false,
    "review_unit" TEXT NOT NULL DEFAULT '',
    "counted" BOOLEAN NOT NULL DEFAULT true,
    "not_counted_reason" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ai_benchmark_question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_regression_run" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "set_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "total" INTEGER NOT NULL DEFAULT 0,
    "correct" INTEGER NOT NULL DEFAULT 0,
    "sourced" INTEGER NOT NULL DEFAULT 0,
    "expired" INTEGER NOT NULL DEFAULT 0,
    "passed" BOOLEAN,
    "created_by_id" UUID,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "ai_regression_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_regression_result" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "sourced" BOOLEAN NOT NULL,
    "expired" INTEGER NOT NULL DEFAULT 0,
    "outcome" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "call_id" UUID,

    CONSTRAINT "ai_regression_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_knowledge_source" (
    "id" UUID NOT NULL,
    "ref" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "project_code" TEXT,
    "href" TEXT NOT NULL DEFAULT '',
    "valid_from" DATE,
    "valid_to" DATE,
    "security" TEXT NOT NULL DEFAULT 'INTERNAL',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL DEFAULT '',
    "chunk_count" INTEGER NOT NULL DEFAULT 0,
    "digest" TEXT NOT NULL DEFAULT '',
    "indexed_at" TIMESTAMP(3),
    "search" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ai_knowledge_source_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_knowledge_chunk" (
    "id" UUID NOT NULL,
    "source_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "search" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ai_knowledge_chunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_index_run" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "requested_by_id" UUID,
    "added" INTEGER NOT NULL DEFAULT 0,
    "removed" INTEGER NOT NULL DEFAULT 0,
    "deferred" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "sources" INTEGER NOT NULL DEFAULT 0,
    "chunks" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "ai_index_run_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_call_code_key" ON "ai_call"("code");

-- CreateIndex
CREATE INDEX "ai_call_created_at_idx" ON "ai_call"("created_at");

-- CreateIndex
CREATE INDEX "ai_call_user_id_task_created_at_idx" ON "ai_call"("user_id", "task", "created_at");

-- CreateIndex
CREATE INDEX "ai_feedback_status_created_at_idx" ON "ai_feedback"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_model_price_model_valid_from_key" ON "ai_model_price"("model", "valid_from");

-- CreateIndex
CREATE UNIQUE INDEX "ai_benchmark_set_code_key" ON "ai_benchmark_set"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ai_benchmark_question_set_id_code_key" ON "ai_benchmark_question"("set_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "ai_regression_run_code_key" ON "ai_regression_run"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ai_regression_result_run_id_question_id_key" ON "ai_regression_result"("run_id", "question_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_source_ref_key" ON "ai_knowledge_source"("ref");

-- CreateIndex
CREATE INDEX "ai_knowledge_source_kind_status_idx" ON "ai_knowledge_source"("kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ai_knowledge_chunk_source_id_position_key" ON "ai_knowledge_chunk"("source_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ai_index_run_code_key" ON "ai_index_run"("code");

-- AddForeignKey
ALTER TABLE "ai_feedback" ADD CONSTRAINT "ai_feedback_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "ai_call"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_benchmark_question" ADD CONSTRAINT "ai_benchmark_question_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "ai_benchmark_set"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_regression_run" ADD CONSTRAINT "ai_regression_run_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "ai_benchmark_set"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_regression_result" ADD CONSTRAINT "ai_regression_result_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "ai_regression_run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_regression_result" ADD CONSTRAINT "ai_regression_result_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "ai_benchmark_question"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_knowledge_chunk" ADD CONSTRAINT "ai_knowledge_chunk_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "ai_knowledge_source"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- SCR-AI-02: the Khối's QLCL keeps the benchmark, the project director approves a version (BR-920).
UPDATE "position" SET permissions = array_append(permissions, 'pm.aiBenchmark') WHERE code IN ('HOME-PMO-01', 'HOME-PMO-03') AND NOT ('pm.aiBenchmark' = ANY(permissions));
