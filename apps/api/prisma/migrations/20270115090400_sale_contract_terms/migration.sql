-- Contract record fields of the Khối's «Hợp đồng căn hộ / nhà liền kề».
ALTER TABLE "sale_contract" ADD COLUMN "terms" JSONB NOT NULL DEFAULT '{}';
