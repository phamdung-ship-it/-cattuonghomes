-- Legal spec v3 SCR-P05-08 and SCR-P05-09: personal data, software and AI register; links of legal risk cards.
CREATE TABLE "data_activity" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "system_name" TEXT NOT NULL DEFAULT '',
    "entity_code" TEXT,
    "owner_seat" TEXT,
    "purpose" TEXT NOT NULL,
    "data_categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sensitive" BOOLEAN NOT NULL DEFAULT false,
    "legal_basis" TEXT NOT NULL DEFAULT '',
    "processor" TEXT NOT NULL DEFAULT '',
    "retention" TEXT NOT NULL DEFAULT '',
    "licence_until" DATE,
    "obligations" TEXT NOT NULL DEFAULT '',
    "retired_at" TIMESTAMP(3),
    "verified_at" TIMESTAMP(3),
    "verified_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "data_activity_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "data_assessment" (
    "id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "submitted_on" DATE,
    "findings" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "data_assessment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "data_incident" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "activity_id" UUID,
    "entity_code" TEXT,
    "occurred_at" TIMESTAMP(3),
    "detected_at" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "affected" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "agency_notified_at" TIMESTAMP(3),
    "subjects_notified_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "data_incident_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "legal_risk_link" (
    "id" UUID NOT NULL,
    "risk_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "ref_id" UUID NOT NULL,
    CONSTRAINT "legal_risk_link_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "data_activity_code_key" ON "data_activity"("code");
CREATE INDEX "data_assessment_activity_id_idx" ON "data_assessment"("activity_id");
CREATE UNIQUE INDEX "data_incident_code_key" ON "data_incident"("code");
CREATE INDEX "data_incident_status_idx" ON "data_incident"("status");
CREATE UNIQUE INDEX "legal_risk_link_risk_id_kind_ref_id_key" ON "legal_risk_link"("risk_id", "kind", "ref_id");
CREATE INDEX "legal_risk_link_kind_ref_id_idx" ON "legal_risk_link"("kind", "ref_id");

ALTER TABLE "data_assessment" ADD CONSTRAINT "data_assessment_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "data_activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "data_incident" ADD CONSTRAINT "data_incident_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "data_activity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "legal_risk_link" ADD CONSTRAINT "legal_risk_link_risk_id_fkey" FOREIGN KEY ("risk_id") REFERENCES "risk"("id") ON DELETE CASCADE ON UPDATE CASCADE;
