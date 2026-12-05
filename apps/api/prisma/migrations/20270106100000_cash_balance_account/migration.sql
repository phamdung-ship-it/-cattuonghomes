-- FIN-24 «Báo cáo số dư ngân hàng»: a balance points at the registered bank account, which gives its legal entity and bank.
ALTER TABLE "cash_balance" ADD COLUMN "account_id" UUID;
CREATE INDEX "cash_balance_account_id_idx" ON "cash_balance"("account_id");
ALTER TABLE "cash_balance" ADD CONSTRAINT "cash_balance_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "project_account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Balances typed as free text: link the ones whose digits contain a registered account number (6 digits or more).
UPDATE "cash_balance" cb SET "account_id" = (
  SELECT pa."id" FROM "project_account" pa
  WHERE length(regexp_replace(pa."number", '\D', '', 'g')) >= 6
    AND position(regexp_replace(pa."number", '\D', '', 'g') IN regexp_replace(cb."account", '\D', '', 'g')) > 0
  ORDER BY length(pa."number") DESC LIMIT 1
);
