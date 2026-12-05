CREATE TABLE "sale_import_ref" (
    "id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "record_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_import_ref_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_import_ref_source_entity_ref_key" ON "sale_import_ref"("source", "entity", "ref");
CREATE INDEX "sale_import_ref_entity_record_id_idx" ON "sale_import_ref"("entity", "record_id");

-- Move the loaders' marker «Nạp từ app Kinh doanh của Khối (...)» out of the notes users read and into sale_import_ref.
-- The marker was always the last line (or the whole text); what follows it on its line is their ref.
INSERT INTO "sale_import_ref" ("id", "source", "entity", "ref", "record_id")
SELECT gen_random_uuid(), 'kd-app', x.entity, x.ref, x.record_id FROM (
  SELECT 'price-list' AS entity, substring(note from 'bảng giá dự án ([^)]+)\)') AS ref, id AS record_id FROM sale_price_list WHERE note LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'lease-price', substring(note from 'bảng giá thuê dự án ([^)]+)\)'), id FROM sale_lease_price WHERE note LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'policy', l.project_code || '/' || substring(p.condition from 'Nạp từ app Kinh doanh của Khối \(([^)]+)\)'), p.id
    FROM sale_policy p JOIN sale_price_list l ON l.id = p.price_list_id WHERE p.condition LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'booking', substring(note from 'Nạp từ app Kinh doanh của Khối \(([^)]+)\)'), id FROM sale_booking WHERE note LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'noxh', substring(note from 'Nạp từ app Kinh doanh của Khối #([0-9a-f-]{36})'), id FROM sale_noxh_file WHERE note LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'finish-contract', contract_no, id FROM sale_finish_contract WHERE note LIKE '%Nạp từ app Kinh doanh%' AND contract_no <> ''
  UNION ALL SELECT 'receipt', substring(note from 'Nạp từ app Kinh doanh của Khối \(([^)]+)\)'), id FROM sale_receipt WHERE note LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'handover', c.contract_no, h.contract_id FROM sale_handover h JOIN sale_contract c ON c.id = h.contract_id WHERE h.note LIKE '%Nạp từ app Kinh doanh%' AND c.contract_no IS NOT NULL
  UNION ALL SELECT 'handover-notice', substring(note from 'Nạp từ app Kinh doanh của Khối \(([^)]+)\)'), id FROM sale_handover_notice WHERE note LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'notice', substring(note from 'Nạp từ app Kinh doanh của Khối \(([^)]+)\)'), id FROM sale_notice WHERE note LIKE '%Nạp từ app Kinh doanh%'
  UNION ALL SELECT 'customer', id::text, id FROM sale_customer WHERE note LIKE 'Nạp từ app Kinh doanh%'
) x WHERE x.ref IS NOT NULL
ON CONFLICT ("source", "entity", "ref") DO NOTHING;

-- Where our price list stands for exactly one of their policies, it carries that policy's code.
UPDATE sale_price_list l SET code = one.code FROM (
  SELECT p.price_list_id AS id, min(split_part(p.name, ' ', 1)) AS code FROM sale_policy p
  JOIN sale_import_ref r ON r.entity = 'policy' AND r.record_id = p.id GROUP BY p.price_list_id HAVING count(*) = 1
) one
WHERE l.id = one.id AND EXISTS (SELECT 1 FROM sale_import_ref r WHERE r.entity = 'price-list' AND r.record_id = l.id)
  AND one.code <> '' AND NOT EXISTS (SELECT 1 FROM sale_price_list o WHERE o.code = one.code);

UPDATE sale_price_list SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_lease_price SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_policy SET condition = btrim(regexp_replace(condition, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE condition LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_booking SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_noxh_file SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_finish_contract SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_receipt SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_handover SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_handover_notice SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_notice SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
UPDATE sale_customer SET note = btrim(regexp_replace(note, E'\\n?Nạp từ app Kinh doanh của Khối[^\\n]*', '', 'g'), E'\n') WHERE note LIKE '%Nạp từ app Kinh doanh%';
