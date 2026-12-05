-- Postgres sorts an enum by declaration order, so re-creating it puts IN_PROGRESS first.
ALTER TYPE "ProjectStage" RENAME TO "ProjectStage_old";
CREATE TYPE "ProjectStage" AS ENUM ('IN_PROGRESS', 'PREPARING', 'COMPLETED');
ALTER TABLE "project" ALTER COLUMN "stage" DROP DEFAULT;
ALTER TABLE "project" ALTER COLUMN "stage" TYPE "ProjectStage" USING "stage"::text::"ProjectStage";
ALTER TABLE "project" ALTER COLUMN "stage" SET DEFAULT 'PREPARING';
DROP TYPE "ProjectStage_old";

ALTER TABLE "project" ADD COLUMN "display_name" TEXT;
