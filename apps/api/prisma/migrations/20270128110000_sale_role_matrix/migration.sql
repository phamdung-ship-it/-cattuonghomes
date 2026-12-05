-- The Khối's role matrix (đặc tả KD §2.3–2.5): the sales staff seat (CV) sees neither the dashboard nor the reports and
-- only its own customers, consultation logs and bookings; the project rules are the head of sales'. Every other seat
-- that reads sales keeps what it saw, through the three new rights.
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.reports')
WHERE 'sale.view' = ANY ("permissions") AND "code" <> 'HOME-SAL-02' AND NOT ('sale.reports' = ANY ("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.team')
WHERE 'sale.view' = ANY ("permissions") AND "code" <> 'HOME-SAL-02' AND NOT ('sale.team' = ANY ("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.rules')
WHERE 'sale.products' = ANY ("permissions") AND "code" <> 'HOME-SAL-02' AND NOT ('sale.rules' = ANY ("permissions"));
-- CV records consultations and edits its customers.
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.crm')
WHERE "code" = 'HOME-SAL-02' AND NOT ('sale.crm' = ANY ("permissions"));
