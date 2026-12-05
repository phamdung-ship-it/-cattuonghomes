-- Their sales staff (Chuyên viên kinh doanh) create projects, units, price policies, notices, receipts, agents and
-- pink-book files; their head of sales also writes receipts.
UPDATE "position" SET permissions = permissions || ARRAY(SELECT p FROM unnest(ARRAY['sale.products', 'sale.agents', 'sale.receipts', 'sale.title']) AS p WHERE NOT (p = ANY(permissions)))
  WHERE code = 'HOME-SAL-02';
UPDATE "position" SET permissions = array_append(permissions, 'sale.receipts') WHERE code = 'HOME-SAL-01' AND NOT ('sale.receipts' = ANY(permissions));
