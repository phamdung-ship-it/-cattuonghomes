-- «Lập phiên bản mới» and «Chuyển lịch» of the Khối's collection plan.
ALTER TABLE "sale_collect_plan" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "previous_id" UUID;
ALTER TABLE "sale_collect_plan_line" ADD COLUMN "moved_from" DATE, ADD COLUMN "move_reason" TEXT NOT NULL DEFAULT '';
