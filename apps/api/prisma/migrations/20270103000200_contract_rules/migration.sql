-- AlterTable
ALTER TABLE "contract_bond" ADD COLUMN     "history" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "proposal" JSONB,
ADD COLUMN     "request_id" UUID,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "payment_claim" ADD COLUMN     "content_hash" TEXT;

-- BR-338 «Đã chi» was not in force in the Khối's app when its rules were loaded; its evaluator (b) now runs here.
INSERT INTO "alert_rule" ("code", "name", "module", "level", "watched", "condition", "schedule", "enabled", "message", "params", "seats")
VALUES ('BR-338', 'Đã chi', 'T3', 'YELLOW', 'ENT-T3-10', $q$Đã chi. Σ dòng chứng từ chi gắn một tạm ứng/đề nghị ≤ số được duyệt của nó → vượt: chặn. Đề nghị thanh toán, tạm ứng đã duyệt chưa chi đủ khi quá hạn thanh toán (ngày nhận đủ hồ sơ + thời hạn theo HĐ; HĐ không ghi thì tham số "Thời hạn thanh toán kể từ ngày nhận đủ hồ sơ hợp lệ, khi HĐ không ghi thời hạn", ngày làm việc) → Vàng. Quá tham số chu kỳ đối soát không có lô mới được duyệt → Thông tin | Xử lý: Chặn; Vàng; Thông tin | Vàng quá hạn thanh toán; Thông tin quá chu kỳ đối soát$q$, 'CA_HAI', true, 'quá hạn thanh toán', ARRAY['TS-T3-THANHTOAN-HAN-NGAY-LV'], ARRAY['HOME-FIN-02'])
ON CONFLICT ("code") DO NOTHING;
