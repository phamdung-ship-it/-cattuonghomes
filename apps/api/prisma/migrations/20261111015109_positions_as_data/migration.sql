-- CreateEnum
CREATE TYPE "ApprovalRole" AS ENUM ('APPROVE', 'CHECK_ONLY', 'NEVER');

-- AlterTable
ALTER TABLE "position" ADD COLUMN     "approval_role" "ApprovalRole" NOT NULL DEFAULT 'APPROVE',
ADD COLUMN     "permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "search" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "department" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "search" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "department_pkey" PRIMARY KEY ("code")
);

-- The six departments of the Đề án, until now a map in the web app. Search text is filled by the seed.
INSERT INTO "department" ("code", "name", "sort_order") VALUES
  ('BOD', 'Ban Giám đốc Khối', 0),
  ('PMO', 'Quản lý dự án', 1),
  ('FIN', 'Kế toán – Tài chính', 2),
  ('ADM', 'Hành chính – Tổng hợp', 3),
  ('SAL', 'Kinh doanh – Marketing', 4),
  ('IC', 'Kiểm soát nội bộ', 5)
ON CONFLICT DO NOTHING;
INSERT INTO "department" ("code", "name", "sort_order")
  SELECT DISTINCT "department", "department", 99 FROM "position" ON CONFLICT DO NOTHING;

-- Rights per seat, until now POSITION_PERMISSIONS in access/permissions.ts.
UPDATE "position" SET "permissions" = ARRAY['system.accounts','system.positions','system.entities','system.delegations','system.audit','catalog.projects','catalog.items','catalog.costGroups','approval.rules'] WHERE "code" = 'HOME-ADM-04';
UPDATE "position" SET "permissions" = ARRAY['catalog.projects','catalog.packages'] WHERE "code" = 'HOME-PMO-01';
UPDATE "position" SET "permissions" = ARRAY['catalog.items','catalog.packages'] WHERE "code" = 'HOME-PMO-04';
UPDATE "position" SET "permissions" = ARRAY['catalog.costGroups','approval.viewAll'] WHERE "code" = 'HOME-FIN-01';
UPDATE "position" SET "permissions" = ARRAY['system.positions','system.delegations','system.audit'] WHERE "code" = 'HOME-ADM-01';
UPDATE "position" SET "permissions" = ARRAY['system.audit','approval.viewAll'] WHERE "code" IN ('HOME-BOD-01', 'HOME-IC-01');
UPDATE "position" SET "approval_role" = 'CHECK_ONLY' WHERE "code" = 'HOME-FIN-02';
UPDATE "position" SET "approval_role" = 'NEVER' WHERE "code" = 'HOME-IC-01';

-- AddForeignKey
ALTER TABLE "position" ADD CONSTRAINT "position_department_fkey" FOREIGN KEY ("department") REFERENCES "department"("code") ON DELETE RESTRICT ON UPDATE CASCADE;
