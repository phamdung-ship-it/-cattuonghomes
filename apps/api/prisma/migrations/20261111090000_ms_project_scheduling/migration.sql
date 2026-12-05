ALTER TABLE "project" ADD COLUMN "work_week" INTEGER[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[];

CREATE TABLE "holiday" (
    "day" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "holiday_pkey" PRIMARY KEY ("day")
);

ALTER TABLE "schedule_task"
    ADD COLUMN "duration" INTEGER,
    ADD COLUMN "constraint_on" DATE,
    ADD COLUMN "links" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "actual_start" DATE,
    ADD COLUMN "actual_finish" DATE;

-- Existing lines keep their dates: the old finish-to-start ids become FS links, the span becomes
-- a Monday-to-Saturday duration, and a line that waited on nothing starts no earlier than before.
UPDATE "schedule_task" SET
    "links" = (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p, 'type', 'FS', 'lag', 0)), '[]'::jsonb) FROM unnest("predecessors") AS p),
    "duration" = CASE
        WHEN "milestone" THEN 0
        WHEN "starts_on" IS NULL OR "ends_on" IS NULL THEN NULL
        ELSE GREATEST(1, (SELECT count(*) FROM generate_series("starts_on", "ends_on", interval '1 day') AS d WHERE extract(isodow FROM d) < 7))
    END,
    "constraint_on" = CASE WHEN cardinality("predecessors") = 0 THEN "starts_on" END;

ALTER TABLE "schedule_task" DROP COLUMN "predecessors";

UPDATE "position" SET "permissions" = array_append("permissions", 'catalog.holidays')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-04') AND NOT ('catalog.holidays' = ANY("permissions"));
