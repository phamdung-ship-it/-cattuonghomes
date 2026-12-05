-- As in HTQT, spend requests pass the internal-control (KSNB) check right before the deciding approver.
-- Only tiers not yet carrying the step change, so an edit made in Ma trận duyệt is kept; requests already submitted keep their steps.
UPDATE "approval_tier"
SET "steps" = "steps"[1:array_length("steps", 1) - 1] || ARRAY['CHECK:HOME-IC-01'] || "steps"[array_length("steps", 1):array_length("steps", 1)]
WHERE "rule_code" IN ('ADVANCE', 'ADMIN_EXPENSE', 'MARKETING') AND NOT ('CHECK:HOME-IC-01' = ANY("steps"));

UPDATE "position" SET "approval_role" = 'CHECK_ONLY' WHERE "code" = 'HOME-IC-01' AND "approval_role" = 'NEVER';
