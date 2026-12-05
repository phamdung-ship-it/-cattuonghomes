-- HCNS sets the meal price on the canteen screen; it is 25.000 đ today (customer bug log 03/12/2026), not the 35.000 đ
-- the code assumed.
INSERT INTO "parameter" ("code", "name", "module", "value_type", "value", "unit", "updated_at")
VALUES ('TS-SUAT-AN-DON-GIA', 'Đơn giá một suất ăn', 'HT', 'SO_TIEN', '25000', 'đồng', now())
ON CONFLICT ("code") DO NOTHING;

-- Unpaid staff meals from this month on are charged at that price, unless the kitchen priced the day itself.
UPDATE "meal_registration" r
SET "amount" = COALESCE((
  SELECT SUM(COALESCE(d."unit_price", 25000))
  FROM unnest(r."days") AS x(dd)
  LEFT JOIN "meal_day" d ON d."day" = to_date(r."month" || '-' || lpad(x.dd::text, 2, '0'), 'YYYY-MM-DD')
), 0)
WHERE r."paid_at" IS NULL AND r."kind" = 'STAFF' AND r."month" >= '2026-12';
