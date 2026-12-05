ALTER TABLE "site_log"
  ADD COLUMN "engineers" INTEGER,
  ADD COLUMN "workers" INTEGER,
  ADD COLUMN "equipment" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "progress" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "accepted_work" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "samples" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "materials_accepted" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "stage_accepted" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "ratings" JSONB NOT NULL DEFAULT '{}';

-- The old single head count was the workers on site; engineers were never counted.
UPDATE "site_log" SET "workers" = "labour" WHERE "labour" IS NOT NULL;

CREATE TABLE "site_machine" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'chiếc',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "site_machine_pkey" PRIMARY KEY ("code")
);

INSERT INTO "site_machine" ("code", "name", "unit", "sort_order", "updated_at") VALUES
  ('MX', 'Máy xúc', 'chiếc', 1, CURRENT_TIMESTAMP),
  ('MU', 'Máy ủi', 'chiếc', 2, CURRENT_TIMESTAMP),
  ('LU', 'Lu rung', 'chiếc', 3, CURRENT_TIMESTAMP),
  ('XB', 'Xe ben', 'chiếc', 4, CURRENT_TIMESTAMP),
  ('CTT', 'Cần trục tháp', 'chiếc', 5, CURRENT_TIMESTAMP),
  ('CBL', 'Cẩu bánh lốp', 'chiếc', 6, CURRENT_TIMESTAMP),
  ('VT', 'Vận thăng', 'chiếc', 7, CURRENT_TIMESTAMP),
  ('MTB', 'Máy trộn bê tông', 'chiếc', 8, CURRENT_TIMESTAMP),
  ('XTB', 'Xe trộn bê tông', 'chiếc', 9, CURRENT_TIMESTAMP),
  ('MBB', 'Máy bơm bê tông', 'chiếc', 10, CURRENT_TIMESTAMP),
  ('MEC', 'Máy ép cọc', 'chiếc', 11, CURRENT_TIMESTAMP),
  ('MKC', 'Máy khoan cọc nhồi', 'chiếc', 12, CURRENT_TIMESTAMP),
  ('MDD', 'Máy đầm dùi', 'chiếc', 13, CURRENT_TIMESTAMP),
  ('MDB', 'Máy đầm bàn', 'chiếc', 14, CURRENT_TIMESTAMP),
  ('MDC', 'Máy đầm cóc', 'chiếc', 15, CURRENT_TIMESTAMP),
  ('MH', 'Máy hàn', 'chiếc', 16, CURRENT_TIMESTAMP),
  ('MCS', 'Máy cắt, uốn sắt', 'chiếc', 17, CURRENT_TIMESTAMP),
  ('MPD', 'Máy phát điện', 'chiếc', 18, CURRENT_TIMESTAMP),
  ('MBN', 'Máy bơm nước', 'chiếc', 19, CURRENT_TIMESTAMP),
  ('GG', 'Giàn giáo', 'bộ', 20, CURRENT_TIMESTAMP);

UPDATE "position" SET "permissions" = array_append("permissions", 'catalog.machines') WHERE "code" IN ('HOME-PMO-01', 'HOME-ADM-04') AND NOT ('catalog.machines' = ANY("permissions"));
