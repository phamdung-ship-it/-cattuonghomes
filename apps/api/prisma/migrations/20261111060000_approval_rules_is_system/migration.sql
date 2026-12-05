-- The matrix lives under «Quản trị hệ thống», so it is a system right and a system admin holds it.
UPDATE "position" SET "permissions" = array_replace("permissions", 'approval.rules', 'system.approvalRules');
