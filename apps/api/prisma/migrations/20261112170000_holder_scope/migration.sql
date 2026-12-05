ALTER TABLE "position_holder" ADD COLUMN "project_code" TEXT, ADD COLUMN "lot_code" TEXT;
ALTER TABLE "position_holder" ADD CONSTRAINT "position_holder_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;
