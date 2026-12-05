-- Row-house blocks were typed both «OTM.4» and «OTM4» (projects 06 and 07); the dotted form is the one every block has.
UPDATE "sale_unit" SET "block" = regexp_replace("block", '^OTM(\d+)$', 'OTM.\1') WHERE "block" ~ '^OTM\d+$';
