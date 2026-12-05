-- Khối handover B4/B5 (dac-ta KD BR-KD-95/96): the appointment time on the day, and who marked the unit ready after the debt check.
ALTER TABLE "sale_handover" ADD COLUMN "planned_time" TEXT NOT NULL DEFAULT '';
ALTER TABLE "sale_handover" ADD COLUMN "ready_at" TIMESTAMP(3);
ALTER TABLE "sale_handover" ADD COLUMN "ready_by_id" UUID;
