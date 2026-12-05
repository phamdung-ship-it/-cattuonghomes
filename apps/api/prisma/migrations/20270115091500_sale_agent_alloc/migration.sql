-- «Giỏ hàng phân phối» of the Khối's app.
CREATE TABLE "sale_agent_alloc" (
  "id" UUID NOT NULL,
  "agent_id" UUID NOT NULL,
  "project_code" TEXT NOT NULL,
  "unit_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "scope" TEXT NOT NULL DEFAULT '',
  "quantity" INTEGER,
  "from_on" DATE,
  "to_on" DATE,
  "scheme_id" UUID,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_agent_alloc_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_agent_alloc_agent_id_idx" ON "sale_agent_alloc"("agent_id");
