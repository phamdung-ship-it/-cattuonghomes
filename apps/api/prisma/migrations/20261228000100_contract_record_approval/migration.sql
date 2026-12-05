-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "contract_acceptance" ADD COLUMN     "approved_at" TIMESTAMP(3),
ADD COLUMN     "request_id" UUID,
ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "contract_advance" ADD COLUMN     "approved_at" TIMESTAMP(3),
ADD COLUMN     "request_id" UUID,
ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT';

-- AlterTable
ALTER TABLE "contract_invoice" ADD COLUMN     "approved_at" TIMESTAMP(3),
ADD COLUMN     "request_id" UUID,
ADD COLUMN     "status" "RecordStatus" NOT NULL DEFAULT 'DRAFT';


-- Records loaded from the Khối's app were approved there.
UPDATE "contract_advance" SET status = 'APPROVED' WHERE source_key IS NOT NULL;
UPDATE "contract_invoice" SET status = 'APPROVED' WHERE source_key IS NOT NULL;
UPDATE "contract_acceptance" SET status = 'APPROVED' WHERE source_key IS NOT NULL;
