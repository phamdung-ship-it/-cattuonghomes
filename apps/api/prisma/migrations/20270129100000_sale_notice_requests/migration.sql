-- Waiting on the old seat check, which the approval centre never saw: back to draft, to be sent again through it.
UPDATE "sale_notice" SET "status" = 'DRAFT' WHERE "status" = 'PENDING' AND "approval_request_id" IS NULL;
