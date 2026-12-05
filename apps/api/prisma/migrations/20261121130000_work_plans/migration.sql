-- CreateEnum
CREATE TYPE "WorkPlanState" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REVIEW', 'CLOSED');

-- CreateEnum
CREATE TYPE "WorkItemState" AS ENUM ('TODO', 'DOING', 'REVIEW', 'DONE', 'CANCELLED', 'MOVED');

-- CreateTable
CREATE TABLE "work_plan" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "position_code" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "state" "WorkPlanState" NOT NULL DEFAULT 'DRAFT',
    "goals" JSONB NOT NULL DEFAULT '[]',
    "ai_uses" JSONB NOT NULL DEFAULT '[]',
    "risks" JSONB NOT NULL DEFAULT '[]',
    "request_id" UUID,
    "submitted_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "self_score" INTEGER,
    "self_note" TEXT NOT NULL DEFAULT '',
    "score" INTEGER,
    "head_note" TEXT NOT NULL DEFAULT '',
    "confirmed_by" UUID,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_item" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "result" TEXT NOT NULL DEFAULT '',
    "due_on" DATE NOT NULL,
    "week" INTEGER NOT NULL,
    "state" "WorkItemState" NOT NULL DEFAULT 'TODO',
    "goal" INTEGER,
    "collaborator_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "assigned_by" UUID NOT NULL,
    "meeting_action_id" UUID,
    "from_id" UUID,
    "done_note" TEXT NOT NULL DEFAULT '',
    "done_at" TIMESTAMP(3),
    "accepted_by" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_comment" (
    "id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_comment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "work_plan_position_code_month_idx" ON "work_plan"("position_code", "month");

-- CreateIndex
CREATE UNIQUE INDEX "work_plan_user_id_month_key" ON "work_plan"("user_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "work_item_meeting_action_id_key" ON "work_item"("meeting_action_id");

-- CreateIndex
CREATE UNIQUE INDEX "work_item_from_id_key" ON "work_item"("from_id");

-- CreateIndex
CREATE INDEX "work_item_plan_id_idx" ON "work_item"("plan_id");

-- CreateIndex
CREATE INDEX "work_item_collaborator_ids_idx" ON "work_item" USING GIN ("collaborator_ids");

-- CreateIndex
CREATE INDEX "work_comment_item_id_created_at_idx" ON "work_comment"("item_id", "created_at");

-- AddForeignKey
ALTER TABLE "work_item" ADD CONSTRAINT "work_item_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "work_plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_comment" ADD CONSTRAINT "work_comment_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "work_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

