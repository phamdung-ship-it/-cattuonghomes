-- AlterTable
ALTER TABLE "legal_entity" ADD COLUMN     "search" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "last_login_at" TIMESTAMP(3),
ADD COLUMN     "search" TEXT NOT NULL DEFAULT '';
