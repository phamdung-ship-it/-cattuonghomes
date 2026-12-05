CREATE INDEX "sale_contract_customer_id_idx" ON "sale_contract"("customer_id");
CREATE INDEX "sale_booking_customer_id_idx" ON "sale_booking"("customer_id");
CREATE INDEX "sale_lead_customer_id_idx" ON "sale_lead"("customer_id");
CREATE INDEX "sale_receipt_installment_id_idx" ON "sale_receipt"("installment_id");
CREATE INDEX "sale_receipt_contract_id_idx" ON "sale_receipt"("contract_id");
