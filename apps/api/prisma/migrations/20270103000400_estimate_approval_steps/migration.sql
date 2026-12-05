-- AlterTable
ALTER TABLE "estimate" ADD COLUMN     "request_id" UUID;

-- AlterTable
ALTER TABLE "mapping_rule_set" ADD COLUMN     "request_id" UUID;

-- AlterTable
ALTER TABLE "price_book" ADD COLUMN     "request_id" UUID;


-- T3_DUTOAN_GOI of the Khối: QLCL and Pháp chế check before the project director; added only to a line nobody has edited since it was seeded.
UPDATE "approval_tier" SET "steps" = ARRAY['CHECK:HOME-PMO-03', 'CHECK:HOME-ADM-02', 'CHECK:HOME-PMO-01', 'HOME-BOD-01']
 WHERE "rule_code" = 'PACKAGE_ESTIMATE' AND "steps" = ARRAY['CHECK:HOME-PMO-01', 'HOME-BOD-01'];
UPDATE "approval_tier" SET "steps" = ARRAY['CHECK:HOME-PMO-03', 'CHECK:HOME-ADM-02', 'CHECK:HOME-PMO-01', 'HOME-BOD-01', 'GROUP_CEO']
 WHERE "rule_code" = 'PACKAGE_ESTIMATE' AND "steps" = ARRAY['CHECK:HOME-PMO-01', 'HOME-BOD-01', 'GROUP_CEO'];

-- The Khối's flows T3_BO_GIA, T3_QUY_TAC_GHEP and T3_DUTOAN_CT now run on lines of the matrix.
UPDATE "record_flow" SET "rule_code" = 'PRICE_BOOK' WHERE "code" = 'T3_BO_GIA' AND "rule_code" IS NULL;
UPDATE "record_flow" SET "rule_code" = 'MAPPING_RULE_SET' WHERE "code" = 'T3_QUY_TAC_GHEP' AND "rule_code" IS NULL;
UPDATE "record_flow" SET "rule_code" = 'DETAIL_ESTIMATE' WHERE "code" = 'T3_DUTOAN_CT' AND "rule_code" IS NULL;
