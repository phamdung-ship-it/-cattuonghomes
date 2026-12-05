-- Rights changes apply at once while the Khối is still setting seats up (03/12/2026); turning this on later sends each
-- change to the Khối director again (IC-04).
INSERT INTO "parameter" ("code", "name", "module", "value_type", "value", "updated_at")
VALUES ('TS-QUYEN-CAN-DUYET', 'Thay đổi quyền của vị trí phải chờ Giám đốc Khối duyệt', 'HT', 'CO_KHONG', 'false', now())
ON CONFLICT ("code") DO NOTHING;

-- The changes already waiting take effect now, as they would have under the switch off. A seat with a waiting change
-- cannot be changed again, so the list asked for is still the seat's list plus that change.
UPDATE "position" p
SET "permissions" = ARRAY(SELECT jsonb_array_elements_text(a."after" -> 'permissions')),
    "approval_role" = COALESCE((a."after" ->> 'approvalRole')::"ApprovalRole", p."approval_role")
FROM "access_change" a
WHERE a."status" = 'PENDING' AND a."position_code" = p."code" AND jsonb_typeof(a."after" -> 'permissions') = 'array';

UPDATE "approval_request" r
SET "status" = 'CANCELLED', "decided_at" = now()
FROM "access_change" a
WHERE a."status" = 'PENDING' AND a."approval_id" = r."id" AND r."status" = 'PENDING';

UPDATE "access_change" SET "status" = 'APPLIED', "applied_at" = now() WHERE "status" = 'PENDING';
