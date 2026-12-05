-- Phụ lục H IC-01: internal control reads every subsystem, so it needs the contract read right on running servers too.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.contracts.view') WHERE "code" = 'HOME-IC-01' AND NOT ('pm.contracts.view' = ANY("permissions"));
