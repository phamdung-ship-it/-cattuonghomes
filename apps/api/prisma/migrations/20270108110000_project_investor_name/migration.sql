ALTER TABLE "project" ADD COLUMN "investor_name" TEXT;
-- From the Khối's own project register (core.project.investor_entity_id).
UPDATE "project" SET "investor_name" = 'Liên danh Đại Hưng Phát – Thành Đông' WHERE "code" = '08';
