-- Their sales app shows a buyer's full CCCD and bank account only to the head of sales, leadership, the dossier clerk,
-- the admin and internal control (PII_ROLES); everyone else sees the last three digits.
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.pii')
WHERE "code" IN ('HOME-SAL-01', 'HOME-BKD-01', 'HOME-BKD-07', 'HOME-BOD-01', 'HOME-IC-01', 'HOME-ADM-04') AND NOT ('sale.pii' = ANY("permissions"));
-- Their «Hồ sơ cấp sổ hồng» is opened by the head of sales as well as the dossier clerk.
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.title')
WHERE "code" = 'HOME-SAL-01' AND NOT ('sale.title' = ANY("permissions"));
