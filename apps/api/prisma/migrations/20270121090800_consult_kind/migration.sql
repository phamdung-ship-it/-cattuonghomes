CREATE TYPE "ConsultKind" AS ENUM ('QUY_HOACH', 'KS_DIA_HINH', 'KS_DIA_CHAT', 'NCKT_TKCS', 'DTM', 'THAM_TRA_TKCS', 'THAM_DINH_TKCS', 'TK_BVTC', 'THAM_TRA_BVTC', 'THAM_DINH_BVTC', 'THAM_TRA_DU_TOAN', 'GIAM_SAT', 'QLDA', 'KHAC');
ALTER TABLE "proc_package" ADD COLUMN "consult_kind" "ConsultKind";

-- Files the consultancy packages already in by their name; the first heading that matches wins, so review and
-- appraisal come before the design they check. Anyone can correct a package on its form afterwards.
UPDATE "proc_package" SET "consult_kind" = (CASE
  WHEN "name" ~* 'thẩm tra.*(tkcs|TKCS|thiết kế cơ sở|bcnckt|BCNCKT|nghiên cứu khả thi)' THEN 'THAM_TRA_TKCS'
  WHEN "name" ~* 'thẩm tra.*(dự toán|tmđt|TMĐT)' THEN 'THAM_TRA_DU_TOAN'
  WHEN "name" ~* 'thẩm tra.*(bvtc|BVTC|bản vẽ thi công)' THEN 'THAM_TRA_BVTC'
  WHEN "name" ~* 'thẩm định.*(bvtc|BVTC|bản vẽ thi công)' THEN 'THAM_DINH_BVTC'
  WHEN "name" ~* 'thẩm định.*(tkcs|TKCS|thiết kế cơ sở|bcnckt|BCNCKT|nghiên cứu khả thi)' THEN 'THAM_DINH_TKCS'
  WHEN "name" ~* '(đtm|ĐTM|tác động môi trường)' THEN 'DTM'
  WHEN "name" ~* 'địa chất' THEN 'KS_DIA_CHAT'
  WHEN "name" ~* '(địa hình|trích đo|cắm mốc)' THEN 'KS_DIA_HINH'
  WHEN "name" ~* '(bcnckt|BCNCKT|nghiên cứu khả thi|tkcs|TKCS|thiết kế cơ sở)' THEN 'NCKT_TKCS'
  WHEN "name" ~* '(bvtc|BVTC|bản vẽ thi công)' THEN 'TK_BVTC'
  WHEN "name" ~* '(quy hoạch|qhct|QHCT|đề xuất dự án)' THEN 'QUY_HOACH'
  WHEN "name" ~* 'giám sát' THEN 'GIAM_SAT'
  WHEN "name" ~* 'quản lý dự án' THEN 'QLDA'
  ELSE 'KHAC'
END)::"ConsultKind"
WHERE "package_type" = 'LGT-TV';
