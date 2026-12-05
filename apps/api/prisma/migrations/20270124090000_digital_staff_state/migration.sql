CREATE TABLE "digital_staff_state" (
    "code" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "autonomy" TEXT NOT NULL,
    "paused_by" TEXT,
    "paused_at" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "digital_staff_state_pkey" PRIMARY KEY ("code")
);

-- Phụ lục I replaces the seven NSS codes with the thirteen HOME-AI staff; plan lines keep «code name».
UPDATE "schedule_task" SET "ai_staff" = CASE split_part("ai_staff", ' ', 1)
    WHEN 'NSS-01' THEN 'HOME-AI-08 Trợ lý kế hoạch – chi phí số'
    WHEN 'NSS-02' THEN 'HOME-AI-06 Thư ký hiện trường số'
    WHEN 'NSS-03' THEN 'HOME-AI-04 Chuyên viên pháp chế số'
    WHEN 'NSS-04' THEN 'HOME-AI-05 Kế toán số'
    WHEN 'NSS-05' THEN 'HOME-AI-06 Thư ký hiện trường số'
    WHEN 'NSS-06' THEN 'HOME-AI-07 Chuyên viên pháp lý dự án số'
    WHEN 'NSS-07' THEN 'HOME-AI-02 Thẩm tra viên thiết kế số'
END
WHERE split_part("ai_staff", ' ', 1) IN ('NSS-01', 'NSS-02', 'NSS-03', 'NSS-04', 'NSS-05', 'NSS-06', 'NSS-07');
