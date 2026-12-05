-- AlterTable
ALTER TABLE "compliance_task" ADD COLUMN     "approved_at" TIMESTAMP(3),
ADD COLUMN     "approved_by_id" UUID,
ADD COLUMN     "entity_code" TEXT;

-- AlterTable
ALTER TABLE "legal_setting" ADD COLUMN     "reminder_body" TEXT NOT NULL DEFAULT 'Kính gửi {phu_trach},

Nghĩa vụ «{nghia_vu}» kỳ {ky} đến hạn ngày {han}, nộp tại {noi_nop}. Căn cứ: {can_cu}.

Đề nghị bộ phận thực hiện, nộp và tải biên nhận lên hệ thống trước hạn.

Phòng Pháp chế',
ADD COLUMN     "reminder_days" INTEGER[] DEFAULT ARRAY[30, 14, 7, 3, -1]::INTEGER[],
ADD COLUMN     "reminder_subject" TEXT NOT NULL DEFAULT 'Nhắc hạn nghĩa vụ: {nghia_vu} – kỳ {ky}';

-- CreateTable
CREATE TABLE "compliance_period" (
    "id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "period_key" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "submitted_on" DATE,
    "receipt_no" TEXT NOT NULL DEFAULT '',
    "received_by" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "submitted_by_id" UUID,
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "compliance_period_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "compliance_period_status_due_on_idx" ON "compliance_period"("status", "due_on");

-- CreateIndex
CREATE UNIQUE INDEX "compliance_period_task_id_period_key_key" ON "compliance_period"("task_id", "period_key");

-- AddForeignKey
ALTER TABLE "compliance_period" ADD CONSTRAINT "compliance_period_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "compliance_task"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Duties already on the calendar were set up by Pháp chế before approval existed; they keep running.
UPDATE "compliance_task" SET "approved_at" = "created_at" WHERE "approved_at" IS NULL;
