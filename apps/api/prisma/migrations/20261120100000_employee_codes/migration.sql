-- Staff accounts made before codes were issued get NV0001… in the order they were created.
WITH base AS (
  SELECT coalesce(max(substring(employee_code from 3)::int), 0) AS n FROM "user" WHERE employee_code ~ '^NV[0-9]+$'
), todo AS (
  SELECT u.id, row_number() OVER (ORDER BY u.created_at, u.username) AS k
  FROM "user" u
  WHERE u.employee_code IS NULL AND EXISTS (SELECT 1 FROM position_holder h WHERE h.user_id = u.id)
)
UPDATE "user" u SET employee_code = 'NV' || lpad((base.n + todo.k)::text, 4, '0'),
  search = trim(u.search || ' ' || lower('NV' || lpad((base.n + todo.k)::text, 4, '0')))
FROM todo, base WHERE u.id = todo.id;
