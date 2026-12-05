-- SL-02: the conditions the law sets cannot be dropped or renamed; only lines a user added can.
ALTER TABLE "sale_launch_check" ADD COLUMN "required" BOOLEAN NOT NULL DEFAULT false;
UPDATE "sale_launch_check" SET "required" = true WHERE "basis" LIKE 'Luật KDBĐS 2023%';
