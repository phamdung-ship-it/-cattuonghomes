ALTER TABLE "schedule_task" ADD COLUMN "remaining" INTEGER, ADD COLUMN "remaining_from" DATE;
ALTER TABLE "progress_update" ADD COLUMN "remaining" INTEGER;
