-- The Khối's permission sheet (04/12): the head of sales manages BSC/KPI, as the head of finance does.
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.bsc') WHERE "code" = 'HOME-SAL-01' AND NOT ('ops.bsc' = ANY("permissions"));
