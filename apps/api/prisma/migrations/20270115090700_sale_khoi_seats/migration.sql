-- The three roles of the Khối's sales app that nobody holds yet (công nợ, hồ sơ, CSKH), as Phòng Kinh doanh seats with
-- that app's rights; left unassigned.
INSERT INTO "position" ("code", "title", "department", "level", "reports_to", "sort_order", "permissions") VALUES
  ('HOME-SAL-04', 'Nhân viên công nợ', 'SAL', 'L3', 'HOME-SAL-01', 25, ARRAY['sale.view', 'sale.crm', 'sale.care', 'sale.receipts']),
  ('HOME-SAL-05', 'Nhân viên hồ sơ', 'SAL', 'L3', 'HOME-SAL-01', 26, ARRAY['sale.view', 'sale.crm', 'sale.deal', 'sale.care', 'sale.receipts', 'sale.title', 'sale.pii']),
  ('HOME-SAL-06', 'Nhân viên chăm sóc khách hàng', 'SAL', 'L3', 'HOME-SAL-01', 27, ARRAY['sale.view', 'sale.crm', 'sale.care'])
ON CONFLICT ("code") DO NOTHING;
