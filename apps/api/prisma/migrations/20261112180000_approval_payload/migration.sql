ALTER TABLE "approval_request" ADD COLUMN "payload" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "contract_bond" ADD COLUMN "reminded_days" INTEGER;
