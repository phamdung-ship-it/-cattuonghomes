-- Matrix «cài đặt ủy quyền»: per rule, a seat that may decide another seat's steps next to it.
CREATE TABLE "approval_stand_in" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "rule_code" TEXT NOT NULL,
    "position_code" TEXT NOT NULL,
    "stand_in_code" TEXT NOT NULL,
    CONSTRAINT "approval_stand_in_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "approval_stand_in_rule_code_position_code_stand_in_code_key" ON "approval_stand_in"("rule_code", "position_code", "stand_in_code");
CREATE INDEX "approval_stand_in_stand_in_code_idx" ON "approval_stand_in"("stand_in_code");
ALTER TABLE "approval_stand_in" ADD CONSTRAINT "approval_stand_in_rule_code_fkey" FOREIGN KEY ("rule_code") REFERENCES "approval_rule"("code") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approval_stand_in" ADD CONSTRAINT "approval_stand_in_position_code_fkey" FOREIGN KEY ("position_code") REFERENCES "position"("code") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_stand_in" ADD CONSTRAINT "approval_stand_in_stand_in_code_fkey" FOREIGN KEY ("stand_in_code") REFERENCES "position"("code") ON DELETE RESTRICT ON UPDATE CASCADE;
