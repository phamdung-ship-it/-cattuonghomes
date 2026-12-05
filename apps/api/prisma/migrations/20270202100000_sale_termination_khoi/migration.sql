ALTER TABLE "sale_termination" ADD COLUMN "request_kind" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "money_plan" TEXT NOT NULL DEFAULT 'REFUND',
  ADD COLUMN "money_note" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "handler_dept" TEXT NOT NULL DEFAULT 'Phòng Kế toán',
  ADD COLUMN "papers" TEXT NOT NULL DEFAULT 'Đơn đề nghị của khách hàng; bản gốc hợp đồng / phiếu đăng ký; phiếu thu đã nộp',
  ADD COLUMN "note" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "wait_days" INTEGER NOT NULL DEFAULT 30;
