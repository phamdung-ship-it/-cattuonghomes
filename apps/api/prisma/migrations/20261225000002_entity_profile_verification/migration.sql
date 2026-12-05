-- CTG One «Hồ sơ đã xác minh» on top of the dated record: who checked it and when; a later version clears it.
ALTER TABLE "legal_entity" ADD COLUMN "profile_verified_at" TIMESTAMP(3), ADD COLUMN "profile_verified_by_id" UUID;
