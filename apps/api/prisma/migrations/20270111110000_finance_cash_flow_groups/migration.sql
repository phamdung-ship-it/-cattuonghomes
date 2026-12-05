-- CreateTable
CREATE TABLE "cash_flow_group" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "direction" "CashDirection" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_flow_group_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cash_flow_group_code_key" ON "cash_flow_group"("code");

-- CreateIndex
CREATE UNIQUE INDEX "cash_flow_group_direction_name_key" ON "cash_flow_group"("direction", "name");

-- The groups the app had as a fixed list, so every line already written stays in a group of the catalogue.
INSERT INTO "cash_flow_group" ("id", "code", "name", "direction", "sort_order", "search", "updated_at") VALUES
  (gen_random_uuid(), 'CI-01', 'Thu bán hàng', 'IN', 1, 'ci-01 thu ban hang', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CI-02', 'Thu tiền đặt cọc', 'IN', 2, 'ci-02 thu tien dat coc', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CI-03', 'Giải ngân vay', 'IN', 3, 'ci-03 giai ngan vay', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CI-04', 'Vốn Tập đoàn', 'IN', 4, 'ci-04 von tap doan', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CI-05', 'Thu khác', 'IN', 5, 'ci-05 thu khac', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CO-01', 'Chi thanh toán hợp đồng', 'OUT', 1, 'co-01 chi thanh toan hop dong', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CO-02', 'Chi tạm ứng', 'OUT', 2, 'co-02 chi tam ung', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CO-03', 'Chi phí hoạt động', 'OUT', 3, 'co-03 chi phi hoat dong', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CO-04', 'Trả nợ vay', 'OUT', 4, 'co-04 tra no vay', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CO-05', 'Thuế', 'OUT', 5, 'co-05 thue', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CO-06', 'Chi khác', 'OUT', 6, 'co-06 chi khac', CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
