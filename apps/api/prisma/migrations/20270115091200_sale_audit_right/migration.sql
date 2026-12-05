-- Their head of sales reads the action log of the sales module («Nhật ký thao tác»), not the whole system's.
UPDATE "position" SET permissions = array_append(permissions, 'sale.audit') WHERE code = 'HOME-SAL-01' AND NOT ('sale.audit' = ANY(permissions));
