ALTER TABLE "sale_contract" ADD COLUMN "noxh_file_id" UUID;
CREATE UNIQUE INDEX "sale_contract_noxh_file_id_key" ON "sale_contract"("noxh_file_id");
