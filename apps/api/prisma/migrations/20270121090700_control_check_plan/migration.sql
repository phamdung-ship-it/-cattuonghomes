-- AlterTable
ALTER TABLE "control_check" ADD COLUMN     "purpose" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "basis" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "method" TEXT NOT NULL DEFAULT 'ONSITE',
ADD COLUMN     "data_from" DATE,
ADD COLUMN     "data_to" DATE,
ADD COLUMN     "leader_id" UUID,
ADD COLUMN     "member_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "related_seats" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "requested_docs" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "risk_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "note" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "plan_text" TEXT NOT NULL DEFAULT '';
