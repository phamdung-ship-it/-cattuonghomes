-- CreateEnum
CREATE TYPE "EntityFactKind" AS ENUM ('PROFILE', 'OFFICER', 'MEMBER');

-- CreateEnum
CREATE TYPE "EntityChangeStatus" AS ENUM ('DRAFT', 'FILED', 'NEEDS_INFO', 'RESULT', 'CONFIRMING', 'APPLIED', 'CANCELLED');

-- CreateTable
CREATE TABLE "legal_entity_version" (
    "id" UUID NOT NULL,
    "entity_code" TEXT NOT NULL,
    "kind" "EntityFactKind" NOT NULL,
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "ended" BOOLEAN NOT NULL DEFAULT false,
    "valid_from" DATE NOT NULL,
    "change_id" UUID,
    "proof_source" TEXT,
    "proof_file_id" UUID,
    "proof_note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_entity_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_entity_change" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "entity_code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "types" TEXT[],
    "filing" BOOLEAN NOT NULL DEFAULT true,
    "status" "EntityChangeStatus" NOT NULL DEFAULT 'DRAFT',
    "filed_on" DATE,
    "receipt_no" TEXT NOT NULL DEFAULT '',
    "authority" TEXT NOT NULL DEFAULT '',
    "result_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "effective_on" DATE,
    "approval_id" UUID,
    "return_note" TEXT NOT NULL DEFAULT '',
    "applied_at" TIMESTAMP(3),
    "log" JSONB NOT NULL DEFAULT '[]',
    "created_by_id" UUID NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_entity_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_entity_change_line" (
    "id" UUID NOT NULL,
    "change_id" UUID NOT NULL,
    "kind" "EntityFactKind" NOT NULL,
    "key" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "field" TEXT,
    "before" JSONB,
    "after" JSONB,
    "proof_source" TEXT NOT NULL,
    "proof_file_id" UUID,
    "proof_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_entity_change_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signing_authority" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "entity_code" TEXT NOT NULL,
    "grantor" TEXT NOT NULL,
    "grantee_id" UUID,
    "grantee_name" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "amount_limit" BIGINT,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "revoked_on" DATE,
    "revoke_reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signing_authority_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "legal_entity_version_entity_code_kind_valid_from_idx" ON "legal_entity_version"("entity_code", "kind", "valid_from");

-- CreateIndex
CREATE UNIQUE INDEX "legal_entity_change_code_key" ON "legal_entity_change"("code");

-- CreateIndex
CREATE INDEX "legal_entity_change_entity_code_idx" ON "legal_entity_change"("entity_code");

-- CreateIndex
CREATE INDEX "legal_entity_change_status_idx" ON "legal_entity_change"("status");

-- CreateIndex
CREATE INDEX "legal_entity_change_line_change_id_idx" ON "legal_entity_change_line"("change_id");

-- CreateIndex
CREATE UNIQUE INDEX "signing_authority_code_key" ON "signing_authority"("code");

-- CreateIndex
CREATE INDEX "signing_authority_entity_code_idx" ON "signing_authority"("entity_code");

-- CreateIndex
CREATE INDEX "signing_authority_grantee_id_idx" ON "signing_authority"("grantee_id");

-- CreateIndex
CREATE INDEX "signing_authority_valid_to_idx" ON "signing_authority"("valid_to");

-- AddForeignKey
ALTER TABLE "legal_entity_version" ADD CONSTRAINT "legal_entity_version_entity_code_fkey" FOREIGN KEY ("entity_code") REFERENCES "legal_entity"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_entity_version" ADD CONSTRAINT "legal_entity_version_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "legal_entity_change"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_entity_change" ADD CONSTRAINT "legal_entity_change_entity_code_fkey" FOREIGN KEY ("entity_code") REFERENCES "legal_entity"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_entity_change_line" ADD CONSTRAINT "legal_entity_change_line_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "legal_entity_change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "signing_authority" ADD CONSTRAINT "signing_authority_entity_code_fkey" FOREIGN KEY ("entity_code") REFERENCES "legal_entity"("code") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Spec v3 §5.5: the past is never overwritten. A correction is a new version, so no path may edit or remove one.
CREATE FUNCTION legal_entity_version_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'legal_entity_version rows are append-only';
END;
$$;
CREATE TRIGGER legal_entity_version_frozen BEFORE UPDATE OR DELETE ON "legal_entity_version" FOR EACH ROW EXECUTE FUNCTION legal_entity_version_frozen();

-- Pháp chế keeps the entity record and the signing authorities; shareholders and ID numbers stay with Pháp chế and the director.
UPDATE "position" SET "permissions" = array_append("permissions", 'legal.entities') WHERE "code" IN ('HOME-ADM-01', 'HOME-ADM-02') AND NOT ('legal.entities' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'legal.owners') WHERE "code" IN ('HOME-ADM-01', 'HOME-ADM-02', 'HOME-BOD-01') AND NOT ('legal.owners' = ANY("permissions"));
