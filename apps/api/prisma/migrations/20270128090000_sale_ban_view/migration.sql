-- The Ban Dự án Kinh doanh screens leave the Khối sales menu for a group of their own, shown to the Ban's seats only.
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.ban.view')
WHERE "code" LIKE 'HOME-BKD-%' AND NOT ('sale.ban.view' = ANY ("permissions"));
