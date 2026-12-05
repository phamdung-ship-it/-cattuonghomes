-- AlterTable
ALTER TABLE "bim_model" ADD COLUMN     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "current_read_id" UUID,
ADD COLUMN     "dossier_id" UUID,
ADD COLUMN     "exporter" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "file_id" UUID,
ADD COLUMN     "file_name" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "ifc_schema" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "inactive_reason" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "length_unit" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "rev_id" UUID,
ADD COLUMN     "sha256" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "estimate" ADD COLUMN     "dwg_takeoff_id" UUID,
ADD COLUMN     "read_id" UUID;

-- CreateTable
CREATE TABLE "bim_read" (
    "id" UUID NOT NULL,
    "model_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "stage" TEXT NOT NULL DEFAULT '',
    "percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "progress_done" INTEGER,
    "progress_total" INTEGER,
    "job_ref" TEXT,
    "tool_version" TEXT NOT NULL DEFAULT '',
    "threads" INTEGER,
    "ram_limit_mb" INTEGER,
    "time_limit_s" INTEGER,
    "sec_open" DOUBLE PRECISION,
    "sec_read" DOUBLE PRECISION,
    "sec_geom" DOUBLE PRECISION,
    "sec_write" DOUBLE PRECISION,
    "sec_quality" DOUBLE PRECISION,
    "peak_ram_mb" INTEGER,
    "ifc_schema" TEXT NOT NULL DEFAULT '',
    "mvd" TEXT NOT NULL DEFAULT '',
    "exporter" TEXT NOT NULL DEFAULT '',
    "length_unit" TEXT NOT NULL DEFAULT '',
    "unit_scale_to_m" DOUBLE PRECISION,
    "n_elements" INTEGER,
    "n_with_qto" INTEGER,
    "n_geom" INTEGER,
    "n_geom_fail" INTEGER,
    "n_geom_invalid" INTEGER,
    "n_closed" INTEGER,
    "n_aggregate" INTEGER,
    "n_storeys" INTEGER,
    "n_types" INTEGER,
    "grids" JSONB NOT NULL DEFAULT '[]',
    "layout_stats" JSONB,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "error_code" TEXT,
    "error_message" TEXT,
    "purged_at" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source_id" UUID,

    CONSTRAINT "bim_read_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bim_storey" (
    "read_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "guid" TEXT,
    "name" TEXT NOT NULL,
    "elevation" DOUBLE PRECISION,
    "element_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "bim_storey_pkey" PRIMARY KEY ("read_id","no")
);

-- CreateTable
CREATE TABLE "bim_element_type" (
    "id" UUID NOT NULL,
    "read_id" UUID NOT NULL,
    "no" INTEGER NOT NULL,
    "ifc_class" TEXT NOT NULL,
    "family" TEXT NOT NULL DEFAULT '',
    "type_name" TEXT NOT NULL DEFAULT '',
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "element_count" INTEGER NOT NULL DEFAULT 0,
    "has_volume_count" INTEGER NOT NULL DEFAULT 0,
    "storey_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "bim_element_type_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bim_element" (
    "read_id" UUID NOT NULL,
    "step_id" INTEGER NOT NULL,
    "global_id" TEXT NOT NULL,
    "type_no" INTEGER NOT NULL,
    "storey_no" INTEGER,
    "name" TEXT,
    "revit_id" TEXT,
    "parent_step_id" INTEGER,
    "n_parts" INTEGER NOT NULL DEFAULT 0,
    "has_rep" BOOLEAN NOT NULL DEFAULT false,
    "materials" JSONB NOT NULL DEFAULT '[]',
    "main_material" TEXT,
    "main_thickness_mm" DOUBLE PRECISION,
    "n_openings" INTEGER NOT NULL DEFAULT 0,
    "openings_area" DOUBLE PRECISION,
    "psets" JSONB NOT NULL DEFAULT '{}',
    "qto" JSONB,
    "volume" DOUBLE PRECISION,
    "surface_area" DOUBLE PRECISION,
    "top_area" DOUBLE PRECISION,
    "bottom_area" DOUBLE PRECISION,
    "side_area" DOUBLE PRECISION,
    "face_area" DOUBLE PRECISION,
    "length" DOUBLE PRECISION,
    "dx" DOUBLE PRECISION,
    "dy" DOUBLE PRECISION,
    "dz" DOUBLE PRECISION,
    "zmin" DOUBLE PRECISION,
    "zmax" DOUBLE PRECISION,
    "bbox_xmin" DOUBLE PRECISION,
    "bbox_xmax" DOUBLE PRECISION,
    "bbox_ymin" DOUBLE PRECISION,
    "bbox_ymax" DOUBLE PRECISION,
    "geom_valid" BOOLEAN NOT NULL DEFAULT true,
    "outside_frame" BOOLEAN,
    "qty_source" TEXT NOT NULL,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "geom_error" TEXT,
    "axis" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "openings" JSONB,

    CONSTRAINT "bim_element_pkey" PRIMARY KEY ("read_id","step_id")
);

-- CreateTable
CREATE TABLE "bim_quality_rule" (
    "code" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "measure_text" TEXT NOT NULL,
    "operator" TEXT NOT NULL,
    "threshold" DECIMAL(10,4),
    "severity" TEXT NOT NULL DEFAULT '',
    "info" BOOLEAN NOT NULL DEFAULT false,
    "recommendation" TEXT NOT NULL DEFAULT '',
    "basis" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "bim_quality_rule_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "bim_quality_item" (
    "read_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "info" BOOLEAN NOT NULL DEFAULT false,
    "severity" TEXT NOT NULL DEFAULT '',
    "numerator" DECIMAL(18,4),
    "denominator" DECIMAL(18,4),
    "pct" DECIMAL(10,4),
    "description" TEXT NOT NULL DEFAULT '',
    "recommendation" TEXT NOT NULL DEFAULT '',
    "examples" JSONB NOT NULL DEFAULT '[]',
    "example_total" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "bim_quality_item_pkey" PRIMARY KEY ("read_id","code")
);

-- CreateTable
CREATE TABLE "bim_web_view" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "format_version" TEXT NOT NULL,
    "file_id" UUID,
    "file_name" TEXT NOT NULL DEFAULT '',
    "source_size" BIGINT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "message" TEXT NOT NULL DEFAULT '',
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "storage_key" TEXT,
    "output_sha256" TEXT,
    "output_size" INTEGER,
    "items" INTEGER,
    "categories" INTEGER,
    "seconds" DOUBLE PRECISION,
    "peak_ram_mb" INTEGER,
    "converter" TEXT NOT NULL DEFAULT '',
    "error_code" TEXT,
    "error_message" TEXT,
    "source_id" UUID,

    CONSTRAINT "bim_web_view_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drawing_view" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "source_sha256" TEXT NOT NULL,
    "source_format" TEXT NOT NULL,
    "file_id" UUID,
    "file_name" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "message" TEXT NOT NULL DEFAULT '',
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "storage_key" TEXT,
    "output_size" INTEGER,
    "dxf_version" TEXT NOT NULL DEFAULT '',
    "units" JSONB,
    "extents" JSONB,
    "layers" JSONB NOT NULL DEFAULT '[]',
    "n_layers" INTEGER,
    "n_entities" INTEGER,
    "warnings" JSONB NOT NULL DEFAULT '[]',
    "seconds" DOUBLE PRECISION,
    "converter" TEXT NOT NULL DEFAULT '',
    "error_code" TEXT,
    "error_message" TEXT,
    "source_id" UUID,

    CONSTRAINT "drawing_view_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dwg_convention" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "config" JSONB NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "valid_from" DATE,
    "source_id" UUID,

    CONSTRAINT "dwg_convention_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dwg_takeoff" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rev_id" UUID,
    "discipline" TEXT NOT NULL DEFAULT '',
    "convention_code" TEXT NOT NULL DEFAULT '',
    "convention_version" INTEGER,
    "convention" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'READING',
    "progress_text" TEXT NOT NULL DEFAULT '',
    "n_sheets" INTEGER NOT NULL DEFAULT 0,
    "n_sheets_read" INTEGER NOT NULL DEFAULT 0,
    "sec_read" DOUBLE PRECISION,
    "peak_ram_mb" INTEGER,
    "tool_version" TEXT NOT NULL DEFAULT '',
    "error_code" TEXT,
    "error_message" TEXT,
    "needs_recalc" BOOLEAN NOT NULL DEFAULT false,
    "read_started_at" TIMESTAMP(3),
    "read_finished_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source_id" UUID,

    CONSTRAINT "dwg_takeoff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dwg_takeoff_sheet" (
    "id" UUID NOT NULL,
    "takeoff_id" UUID NOT NULL,
    "sheet_no" INTEGER NOT NULL,
    "file_id" UUID,
    "file_name" TEXT NOT NULL DEFAULT '',
    "file_sha256" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'PLAN',
    "read_status" TEXT NOT NULL DEFAULT 'QUEUED',
    "read_message" TEXT NOT NULL DEFAULT '',
    "view_level" TEXT NOT NULL DEFAULT '',
    "proposed" JSONB NOT NULL DEFAULT '{}',
    "included" BOOLEAN NOT NULL DEFAULT true,
    "storey_name" TEXT NOT NULL DEFAULT '',
    "storey_count" INTEGER,
    "storey_height_m" DOUBLE PRECISION,
    "slab_deduct_m" DOUBLE PRECISION,
    "height_source" TEXT NOT NULL DEFAULT '',
    "units" TEXT NOT NULL DEFAULT '',
    "counts" JSONB NOT NULL DEFAULT '{}',
    "unknown_hatch" JSONB NOT NULL DEFAULT '[]',
    "grids" JSONB NOT NULL DEFAULT '[]',
    "levels" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "dwg_takeoff_sheet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dwg_takeoff_item" (
    "takeoff_id" UUID NOT NULL,
    "sheet_no" INTEGER NOT NULL,
    "item_no" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "thickness_mm" DOUBLE PRECISION,
    "length_m" DOUBLE PRECISION,
    "area_m2" DOUBLE PRECISION,
    "box" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "dir" TEXT NOT NULL DEFAULT '',
    "split_how" TEXT NOT NULL DEFAULT '',
    "exterior" BOOLEAN,
    "finish_name" TEXT NOT NULL DEFAULT '',
    "family" TEXT NOT NULL DEFAULT '',
    "type_name" TEXT NOT NULL DEFAULT '',
    "block_ref" TEXT NOT NULL DEFAULT '',
    "width_m" DOUBLE PRECISION,
    "height_m" DOUBLE PRECISION,
    "sill_m" DOUBLE PRECISION,
    "opening_kind" TEXT NOT NULL DEFAULT '',
    "wall_t_mm" DOUBLE PRECISION,
    "x" DOUBLE PRECISION,
    "y" DOUBLE PRECISION,

    CONSTRAINT "dwg_takeoff_item_pkey" PRIMARY KEY ("takeoff_id","sheet_no","item_no")
);

-- CreateTable
CREATE TABLE "dwg_takeoff_calc" (
    "id" UUID NOT NULL,
    "takeoff_id" UUID NOT NULL,
    "calc_no" INTEGER NOT NULL,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "method" TEXT NOT NULL DEFAULT '',
    "assumptions" JSONB NOT NULL DEFAULT '[]',
    "unmapped" JSONB NOT NULL DEFAULT '[]',
    "n_works" INTEGER NOT NULL DEFAULT 0,
    "n_rows" INTEGER NOT NULL DEFAULT 0,
    "n_items" INTEGER NOT NULL DEFAULT 0,
    "seconds" DOUBLE PRECISION,
    "tool_version" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source_id" UUID,

    CONSTRAINT "dwg_takeoff_calc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dwg_takeoff_work" (
    "calc_id" UUID NOT NULL,
    "work_no" INTEGER NOT NULL,
    "work_key" TEXT NOT NULL DEFAULT '',
    "source_code" TEXT NOT NULL DEFAULT '',
    "section_name" TEXT NOT NULL DEFAULT '',
    "line_key" TEXT NOT NULL DEFAULT '',
    "work_code" TEXT NOT NULL DEFAULT '',
    "work_name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "quantity" DOUBLE PRECISION NOT NULL,
    "by_storey" JSONB NOT NULL DEFAULT '{}',
    "n_items" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "dwg_takeoff_work_pkey" PRIMARY KEY ("calc_id","work_no")
);

-- CreateTable
CREATE TABLE "dwg_takeoff_row" (
    "calc_id" UUID NOT NULL,
    "work_no" INTEGER NOT NULL,
    "row_no" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT '',
    "text" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "n_items" INTEGER NOT NULL DEFAULT 0,
    "item_refs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "block_refs" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "dwg_takeoff_row_pkey" PRIMARY KEY ("calc_id","work_no","row_no")
);

-- CreateTable
CREATE TABLE "element_match" (
    "id" UUID NOT NULL,
    "estimate_id" UUID NOT NULL,
    "read_id" UUID NOT NULL,
    "step_id" INTEGER NOT NULL,
    "global_id" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "rule_id" UUID,
    "raw_value" DOUBLE PRECISION,
    "skipped_rules" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "element_match_pkey" PRIMARY KEY ("id")
);

-- Reads were a JSON list on the model; they become rows, and the summary hangs on its read.
INSERT INTO "bim_read" ("id", "model_id", "seq", "code", "status", "percent", "n_elements", "n_storeys", "n_types", "started_at", "finished_at", "source_id")
SELECT (r ->> 'id')::uuid, m."id", o::int, r ->> 'code',
       CASE r ->> 'status' WHEN 'XONG' THEN 'DONE' WHEN 'LOI' THEN 'FAILED' WHEN 'DA_HUY' THEN 'CANCELLED' ELSE 'DONE' END, 100,
       (r ->> 'elements')::int, (r ->> 'storeys')::int, (r ->> 'types')::int, (r ->> 'startedAt')::timestamptz, (r ->> 'finishedAt')::timestamptz, (r ->> 'id')::uuid
  FROM "bim_model" m, jsonb_array_elements(m."reads") WITH ORDINALITY AS x(r, o);
UPDATE "bim_model" m SET "current_read_id" = (SELECT r."id" FROM "bim_read" r WHERE r."model_id" = m."id" ORDER BY r."seq" DESC LIMIT 1);

ALTER TABLE "bim_qty_summary" DROP CONSTRAINT "bim_qty_summary_model_id_fkey";
DROP INDEX "bim_qty_summary_model_id_read_code_row_no_key";
ALTER TABLE "bim_qty_summary" ADD COLUMN "read_id" UUID,
ADD COLUMN     "face_area" DECIMAL(18,4),
ADD COLUMN     "n_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "n_geom" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "n_model" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "n_none" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "storey_no" INTEGER,
ADD COLUMN     "surface_area" DECIMAL(18,4),
ADD COLUMN     "type_no" INTEGER;
UPDATE "bim_qty_summary" s SET "read_id" = r."id" FROM "bim_read" r WHERE r."model_id" = s."model_id" AND r."code" = s."read_code";
DELETE FROM "bim_qty_summary" WHERE "read_id" IS NULL;
ALTER TABLE "bim_qty_summary" ALTER COLUMN "read_id" SET NOT NULL, DROP COLUMN "model_id", DROP COLUMN "read_code";
ALTER TABLE "bim_model" DROP COLUMN "reads";

-- S84 of the Khối's app; thresholds change by a new seed, never in code.
INSERT INTO "bim_quality_rule" ("code", "sort_order", "name", "measure_text", "operator", "threshold", "severity", "info", "recommendation", "basis") VALUES
('CL-01', 1, 'Lược đồ IFC', 'Lược đồ của tệp thuộc IFC2X3, IFC4, IFC4X3', 'SCHEMA', NULL, 'CAO', false, 'Xuất IFC4 Reference View (hoặc IFC2x3 Coordination View 2.0), cùng một loại cho cả dự án.', 'Yêu cầu xuất IFC mục 2'),
('CL-02', 2, 'Đơn vị độ dài', 'Đơn vị dài của dự án phải là mm', 'MM', NULL, 'THAP', false, 'Đặt đơn vị mm khi xuất IFC.', 'Yêu cầu xuất IFC mục 2'),
('CL-03', 3, 'Có khối lượng sẵn (Base Quantities)', 'Cấu kiện có bộ khối lượng Qto thật ÷ tổng cấu kiện (không tính cấu kiện gộp)', 'GE', 90.0000, 'CAO', false, 'Bật "Export base quantities" khi xuất IFC để mô hình có sẵn chiều dài, diện tích, thể tích đã trừ lỗ.', 'Yêu cầu xuất IFC mục 2'),
('CL-04', 4, 'Cấu kiện gắn tầng', 'Cấu kiện thuộc một tầng (IfcBuildingStorey) ÷ tổng cấu kiện', 'GE', 99.0000, 'CAO', false, 'Gán mọi cấu kiện vào đúng tầng; dùng một bộ tên tầng chung cho mọi bộ môn.', 'Yêu cầu xuất IFC mục 4'),
('CL-05', 5, 'Danh sách tầng hợp lệ', 'Số lỗi: tên tầng trùng, tầng không có cấu kiện, cao độ không tăng dần', 'EQ0', NULL, 'TRUNG_BINH', false, 'Dùng một bộ tên tầng chung (HAM, T1…T9, MAI), cao độ tăng dần, không để tầng trống.', 'Yêu cầu xuất IFC mục 4'),
('CL-06', 6, 'Vật liệu', 'Tường, sàn, cột, dầm, mái có vật liệu ÷ tổng các cấu kiện đó (không tính cấu kiện gộp)', 'GE', 95.0000, 'TRUNG_BINH', false, 'Gán vật liệu và lớp cấu tạo cho tường, sàn, cột, dầm, mái.', 'Yêu cầu xuất IFC mục 3'),
('CL-07', 7, 'Phân loại lớp IFC', 'Cấu kiện chung chung (IfcBuildingElementProxy) ÷ tổng cấu kiện', 'LE', 5.0000, 'TRUNG_BINH', false, 'Gán đúng loại cấu kiện (tường là tường, cửa là cửa), không dùng Generic Model hoặc Proxy cho cấu kiện chính.', 'Yêu cầu xuất IFC mục 5'),
('CL-08', 8, 'Mã phần tử Revit để truy vết', 'Cấu kiện có Tag hoặc đuôi tên là số ÷ tổng cấu kiện', 'GE', 95.0000, 'THAP', false, 'Giữ mã phần tử Revit trong tên cấu kiện (Họ:Loại:Mã) hoặc thông số Tag.', 'Yêu cầu xuất IFC mục 4'),
('CL-09', 9, 'GlobalId duy nhất', 'Số cấu kiện có GlobalId trùng', 'EQ0', NULL, 'CAO', false, 'Xuất mô hình từ một tệp Revit gốc; không sao chép cấu kiện giữa các tệp.', 'Yêu cầu xuất IFC mục 5'),
('CL-10', 10, 'Hình học tính được', 'Cấu kiện có biểu diễn mà tính lỗi hoặc thể tích ≤ 0 ÷ cấu kiện có biểu diễn (không tính khối kín, cấu kiện gộp)', 'LE', 0.5000, 'TRUNG_BINH', false, 'Kiểm tra các cấu kiện lỗi hình học trong Revit rồi xuất lại.', 'Yêu cầu xuất IFC mục 5'),
('CL-11', 11, 'Khối kín', 'Số cấu kiện khối kín (cửa, thiết bị, phụ kiện ống…) — chỉ dùng số lượng', 'ALWAYS', NULL, '', true, '', 'Yêu cầu xuất IFC mục 3'),
('CL-12', 12, 'Bộ môn khớp nội dung', 'Cấu kiện thuộc lớp đặc trưng của bộ môn khai báo ÷ tổng cấu kiện', 'GE', 50.0000, 'THAP', false, 'Mỗi tệp IFC chỉ chứa một bộ môn của một nhà; đặt bộ môn đúng khi tải.', 'Yêu cầu xuất IFC mục 1'),
('CL-13', 13, 'Cốt thép trong mô hình', 'Số thanh cốt thép dựng trong mô hình — chỉ ghi nhận', 'ALWAYS', NULL, '', true, '', 'Yêu cầu xuất IFC mục 2 (Rebar)'),
('CL-14', 14, 'Cọc', 'Số cấu kiện nhận ra là cọc và chiều cao lớn nhất trong mô hình — chỉ ghi nhận', 'ALWAYS', NULL, '', true, '', 'Yêu cầu xuất IFC mục 3'),
('CL-15', 15, 'Cấu kiện ngoài khung nhà', 'Cấu kiện có tâm hộp bao nằm ngoài khung nhà (hộp bao các cột) — chỉ ghi nhận', 'ALWAYS', NULL, '', true, '', 'Bước 0 (20/10/2026): tên tầng IFC không đủ để ghép');

-- S95 «Revit xuất — Cát Tường», the default DWG convention.
INSERT INTO "dwg_convention" ("id", "code", "version", "name", "is_default", "config", "description", "source", "valid_from")
VALUES (gen_random_uuid(), 'QUDWG-REVIT-CT', 1, 'Revit xuất — Cát Tường', true, E'{"doc": {"grid_layers": ["A-GRID"], "hatch_rules": [{"code": "TUONG_XAY", "name": "Tường xây — mảng tô gạch chéo 45° (FP_1, VTK_GachDac)", "match": {"angles": [45], "n_lines": 1}}, {"code": "TRAT", "name": "Lớp trát 15 mm", "match": {"min_lines": 3, "first_offset_y": 20}}, {"code": "BE_TONG", "name": "Bê tông (cột, vách của tệp kết cấu liên kết) — chỉ dùng xác định mép ngoài công trình", "match": {"min_lines": 3, "first_offset_y": 102}}, {"code": "LAT", "name": "Sàn nhựa / gỗ vân gỗ (ván)", "match": {"dash": [100, -700]}, "finish": "GO"}, {"code": "LAT", "name": "Gạch 800x800", "match": {"grid_spacing": 800}, "finish": "S01"}, {"code": "LAT", "name": "Gạch 600x600", "match": {"grid_spacing": 600}, "finish": "S02"}, {"code": "LAT", "name": "Gạch 500x500", "match": {"grid_spacing": 500}, "finish": "S08"}, {"code": "LAT", "name": "Gạch 400x400", "match": {"grid_spacing": 400}, "finish": "S04"}, {"code": "LAT", "name": "Gạch 300x300", "match": {"grid_spacing": 300}, "finish": "S03"}], "level_regex": "^(TẦNG|TANG|HẦM|HAM|MÁI|MAI|TUM|SÂN|SAN|KT|LEVEL)", "hatch_layers": ["A-PATT"], "min_piece_m2": 0.0002, "opening_block": {"regex": "^(?P<family>.*?) - (?P<type>.*?)-(?P<ref>[^-]+)(?:-(?P<view>.*))?$", "near_wall_m": 0.8, "frame_tol_mm": 30, "window_regex": "(CS_|Window|Louver)", "sliding_regex": "MoTruot", "elevator_regex": "^VTK_TM", "frame_extra_mm": 40, "exclude_family_prefix": ["System Panel", "Rectangular Mullion", "Curtain", "Top Rail"]}, "exterior_tol_m": 0.12, "opening_layers": ["A-DOOR"], "outline_close_m": 0.6, "unit_scale_to_m": null, "wall_snap_tol_mm": 20, "level_text_layers": ["A-GRID"], "wall_thickness_mm": [100, 150, 200, 250, 300, 350], "wall_open_shrink_mm": 12, "plaster_thickness_mm": 15}, "tinh": {"door_names": [["CD_1C_M_V_H55", "Cửa WC"], ["CD_1C_M.V_H55", "Cửa WC"], ["Blocks_Avenue", "Cửa thép 1 cánh"], ["VTK_CD_G_1Canh", "Cửa gỗ 1 cánh"], ["VTK_CD_G_2Canh", "Cửa gỗ 2 cánh"], ["VTK_CD_NK_2Canh_MoTruot", "Cửa nhôm kính lùa"], ["VTK_CS_NK", "Cửa sổ mở lật"], ["Glass Louver", "Cửa louver"], ["VTK_TM", "Cửa thang máy"], ["VTK_Panel", "Cửa kính 2 cánh"]], "short_wall_m": 0.3, "slab_deduct_m": 0.25, "above_openings": true, "skip_level_names": ["SÂN", "SAN"]}, "works": [{"key": "XAY_100", "unit": "m3", "source": "TUONG", "section": "Xây tường", "line_key": "DWG-X100", "ref_price": {"m": 98671.0, "nc": 478400.0, "vl": 538254.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L007 \\"Xây tường trong gạch bê tông (10x15x26)cm, chiều dày 10cm, c\\""}, "work_code": "AE.821632", "work_name": "Xây tường gạch dày 10 cm, chiều cao <= 100 m, vữa XM mác 50 (mã hiệu theo bộ quy tắc mẫu nhà A — gạch bê tông 10x15x26)", "thickness_mm": [100]}, {"key": "XAY_150", "unit": "m3", "source": "TUONG", "section": "Xây tường", "line_key": "DWG-X150", "ref_price": {"m": 98671.0, "nc": 443900.0, "vl": 531584.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L006 \\"Xây tường trong gạch bê tông (10x15x26)cm, chiều dày 15cm, c\\""}, "work_code": "AE.821432", "work_name": "Xây tường gạch dày 15 cm, chiều cao <= 100 m, vữa XM mác 50 (mã hiệu theo bộ quy tắc mẫu nhà A — gạch bê tông 10x15x26)", "thickness_mm": [150]}, {"key": "XAY_200", "unit": "m3", "source": "TUONG", "section": "Xây tường", "line_key": "DWG-X200", "ref_price": {"m": 98411.0, "nc": 402500.0, "vl": 535668.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L005 \\"Xây tường trong gạch bê tông (10x15x26)cm, chiều dày 20cm, c\\""}, "work_code": "AE.821232", "work_name": "Xây tường gạch dày 20 cm, chiều cao <= 100 m, vữa XM mác 50 (mã hiệu theo bộ quy tắc mẫu nhà A)", "thickness_mm": [200]}, {"key": "XAY_250", "unit": "m3", "source": "TUONG", "section": "Xây tường", "line_key": "DWG-X250", "ref_price": {"m": 98411.0, "nc": 402500.0, "vl": 508628.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L004 \\"Xây tường trong gạch bê tông (10x15x26)cm, chiều dày 25cm, c\\""}, "work_code": "AE.821232", "work_name": "Xây tường gạch dày 25 cm, chiều cao <= 100 m, vữa XM mác 50 (mã hiệu theo bộ quy tắc mẫu nhà A)", "thickness_mm": [250]}, {"key": "XAY_300", "unit": "m3", "source": "TUONG", "section": "Xây tường", "line_key": "DWG-X300", "ref_price": {"m": 98411.0, "nc": 402500.0, "vl": 512788.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L003 \\"Xây tường trong gạch bê tông (10x15x26)cm, chiều dày 30cm, c\\""}, "work_code": "AE.821232", "work_name": "Xây tường gạch dày 30 cm, chiều cao <= 100 m, vữa XM mác 50 (mã hiệu theo bộ quy tắc mẫu nhà A)", "thickness_mm": [300]}, {"key": "XAY_350", "unit": "m3", "source": "TUONG", "section": "Xây tường", "line_key": "DWG-X350", "ref_price": {"m": 98411.0, "nc": 402500.0, "vl": 512788.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L003 \\"Xây tường trong gạch bê tông (10x15x26)cm, chiều dày 30cm, c\\""}, "work_code": "AE.821232", "work_name": "Xây tường gạch dày 35 cm, chiều cao <= 100 m, vữa XM mác 50 (mã hiệu theo bộ quy tắc mẫu nhà A)", "thickness_mm": [350]}, {"key": "TRAT_TRONG", "unit": "m2", "source": "TRAT_TRONG", "section": "Trát", "line_key": "DWG-TT", "ref_price": {"m": 517.0, "nc": 50600.0, "vl": 9203.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L016 \\"Trát tường trong, chiều dày trát 1,5cm, vữa XM mác 75\\""}, "work_code": "AK.21623", "work_name": "Trát tường trong (gồm logia), chiều dày trát 1,5 cm, vữa XM mác 75"}, {"key": "TRAT_NGOAI", "note": "Chưa gồm trát cột, vách bê tông (thuộc tệp kết cấu liên kết)", "unit": "m2", "source": "TRAT_NGOAI", "section": "Trát", "line_key": "DWG-TN", "ref_price": {"m": 517.0, "nc": 66700.0, "vl": 9203.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L014 \\"Trát tường ngoài, chiều dày trát 1,5cm, vữa XM mác 75\\""}, "work_code": "AK.21523", "work_name": "Trát tường ngoài, chiều dày trát 1,5 cm, vữa XM mác 75"}, {"key": "TRAT_CANH_CUA", "unit": "m2", "source": "TRAT_CANH_CUA", "section": "Trát", "line_key": "DWG-TCC", "ref_price": {"m": 517.0, "nc": 50600.0, "vl": 9203.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L017 \\"Trát cạnh cửa chiều dày trát 1,5cm, vữa XM mác 75\\""}, "work_code": "AK.21623", "work_name": "Trát cạnh cửa (má cửa), chiều dày trát 1,5 cm, vữa XM mác 75"}, {"key": "LAT_S01", "unit": "m2", "finish": ["S01"], "source": "LAT", "section": "Lát nền, sàn", "line_key": "DWG-S01", "ref_price": {"m": 1113.0, "nc": 29961.0, "vl": 284218.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L041 \\"Lát nền, sàn, kích thước gạch granite bóng mờ 800x800x12mm, \\""}, "work_code": "AK.51290", "work_name": "Lát nền, sàn gạch granite 800x800 mm, vữa XM mác 75"}, {"key": "LAT_S02", "unit": "m2", "finish": ["S02"], "source": "LAT", "section": "Lát nền, sàn", "line_key": "DWG-S02", "ref_price": {"m": 1113.0, "nc": 34954.0, "vl": 172219.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L043 \\"Lát nền, sàn, kích thước gạch granite màu sáng 600x600x12mm,\\""}, "work_code": "AK.51280", "work_name": "Lát nền, sàn gạch granite 600x600 mm, vữa XM mác 75"}, {"key": "LAT_S08", "unit": "m2", "finish": ["S08"], "source": "LAT", "section": "Lát nền, sàn", "line_key": "DWG-S08", "ref_price": {"m": 1113.0, "nc": 37451.0, "vl": 143162.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L038 \\"Lát nền, sàn logia, kích thước gạch men 500x500mm chống trơn\\""}, "work_code": "AK.51260", "work_name": "Lát nền, sàn gạch men 500x500 mm (logia, phòng rác), vữa XM mác 75"}, {"key": "LAT_S03", "unit": "m2", "finish": ["S03"], "source": "LAT", "section": "Lát nền, sàn", "line_key": "DWG-S03", "ref_price": {"m": 835.0, "nc": 42444.0, "vl": 159819.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L036 \\"Lát nền, sàn khu WC, kích thước gạch viglacera 300x300mm chố\\""}, "work_code": "AK.51240", "work_name": "Lát nền, sàn khu WC gạch 300x300 mm chống trơn, vữa XM mác 75"}, {"key": "LAT_S04", "unit": "m2", "finish": ["S04"], "source": "LAT", "section": "Lát nền, sàn", "line_key": "DWG-S04", "ref_price": {"m": 0.0, "nc": 34704.0, "vl": 124785.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L045 \\"Lát gạch lá nem kích thước gạch 400x400, vữa XM mác 75\\""}, "work_code": "AK.55430", "work_name": "Lát gạch 400x400 mm, vữa XM mác 75"}, {"key": "LAT_GO", "unit": "m2", "finish": ["GO"], "source": "LAT", "section": "Lát nền, sàn", "line_key": "DWG-GO", "ref_price": {"m": 0.0, "nc": 30000.0, "vl": 220000.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L058 \\"Sàn nhựa giả vân gỗ KT 150x935x4 (màu theo chỉ định)\\""}, "work_code": "TT", "work_name": "Sàn nhựa giả vân gỗ / sàn gỗ (căn hộ)"}, {"key": "CUA_DI_BO", "note": "Khối lượng đếm để kiểm — không đưa vào dự toán (đã có dòng diện tích m²)", "unit": "bộ", "source": "CUA_DI", "measure": "count", "section": "Cửa", "line_key": "DWG-CUA-BO", "work_code": "TT", "work_name": "Cửa đi (đếm block theo loại)", "to_estimate": false}, {"key": "CUA_DI_M2", "unit": "m2", "source": "CUA_DI", "measure": "area", "section": "Cửa", "line_key": "DWG-CUA-M2", "ref_price": {"m": 0.0, "nc": 0.0, "vl": 1750000.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L075 \\"Cửa đi 1 cánh mở quay hệ VP450, kính 6.38 màu trắng toàn bộ,\\""}, "work_code": "TT", "work_name": "Cửa đi — diện tích theo kích thước trong tên kiểu (rộng × cao)"}, {"key": "CUA_SO_BO", "note": "Khối lượng đếm để kiểm — không đưa vào dự toán (đã có dòng diện tích m²)", "unit": "bộ", "source": "CUA_SO", "measure": "count", "section": "Cửa", "line_key": "DWG-CS-BO", "work_code": "TT", "work_name": "Cửa sổ (đếm block theo loại)", "to_estimate": false}, {"key": "CUA_SO_M2", "unit": "m2", "source": "CUA_SO", "measure": "area", "section": "Cửa", "line_key": "DWG-CS-M2", "ref_price": {"m": 0.0, "nc": 0.0, "vl": 1750000.0, "source": "Giá tổng hợp của dự toán gói thầu nhà A kiến trúc (1.2b, thông tin giá Bắc Ninh 05/2020) — chỉ để kiểm thử, tham khảo — dòng L077 \\"Cửa sô 1 cánh mở lật, cửa nhôm hệ Việt Pháp  hoặc tương đươn\\""}, "work_code": "TT", "work_name": "Cửa sổ — diện tích theo kích thước trong tên kiểu (rộng × cao)"}], "ban_ve": {"mat_cat": "MAT[ _-]*CAT|MẶT[ _-]*CẮT|SECTION", "mat_bang": "TANG|TẦNG|HAM|HẦM|MAT[ _-]*BANG|MẶT[ _-]*BẰNG|PLAN|MAI|MÁI", "mat_dung": "MAT[ _-]*DUNG|MẶT[ _-]*ĐỨNG|ELEVATION"}, "giao_thuc": 1}'::jsonb, 'Bộ quy ước mặc định cho bản vẽ DWG mặt bằng kiến trúc do Revit xuất theo mẫu Cát Tường (họ VTK_…). Bóc: xây tường theo bề dày (100…350 mm), trát trong / ngoài / má cửa (15 mm), lát theo loại gạch, cửa đi / cửa sổ (bộ, m²). Không bóc được từ bộ DWG này: trần, mái, sân, lan can, bậc thang, trát cột / vách bê tông (thuộc tệp kết cấu liên kết). Chiều cao lấy từ mặt cắt (cao độ tầng) — người dùng xác nhận.', 'Phiên thiết kế bản vẽ 22/10/2026 — bộ DWG nhà K (Revit xuất 22/09/2025); mã hiệu theo bộ quy tắc mẫu nhà A (S89)', '2026-10-23');

-- CreateIndex
CREATE UNIQUE INDEX "bim_read_code_key" ON "bim_read"("code");

-- CreateIndex
CREATE UNIQUE INDEX "bim_read_source_id_key" ON "bim_read"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "bim_read_model_id_seq_key" ON "bim_read"("model_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "bim_element_type_read_id_no_key" ON "bim_element_type"("read_id", "no");

-- CreateIndex
CREATE INDEX "bim_element_read_id_global_id_idx" ON "bim_element"("read_id", "global_id");

-- CreateIndex
CREATE INDEX "bim_element_read_id_type_no_idx" ON "bim_element"("read_id", "type_no");

-- CreateIndex
CREATE INDEX "bim_element_read_id_storey_no_idx" ON "bim_element"("read_id", "storey_no");

-- CreateIndex
CREATE INDEX "bim_element_read_id_revit_id_idx" ON "bim_element"("read_id", "revit_id");

-- CreateIndex
CREATE UNIQUE INDEX "bim_web_view_code_key" ON "bim_web_view"("code");

-- CreateIndex
CREATE UNIQUE INDEX "bim_web_view_source_id_key" ON "bim_web_view"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "bim_web_view_source_sha256_format_version_key" ON "bim_web_view"("source_sha256", "format_version");

-- CreateIndex
CREATE UNIQUE INDEX "drawing_view_code_key" ON "drawing_view"("code");

-- CreateIndex
CREATE UNIQUE INDEX "drawing_view_source_sha256_key" ON "drawing_view"("source_sha256");

-- CreateIndex
CREATE UNIQUE INDEX "drawing_view_source_id_key" ON "drawing_view"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "dwg_convention_source_id_key" ON "dwg_convention"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "dwg_convention_code_version_key" ON "dwg_convention"("code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "dwg_takeoff_code_key" ON "dwg_takeoff"("code");

-- CreateIndex
CREATE UNIQUE INDEX "dwg_takeoff_source_id_key" ON "dwg_takeoff"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "dwg_takeoff_sheet_takeoff_id_sheet_no_key" ON "dwg_takeoff_sheet"("takeoff_id", "sheet_no");

-- CreateIndex
CREATE UNIQUE INDEX "dwg_takeoff_calc_source_id_key" ON "dwg_takeoff_calc"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "dwg_takeoff_calc_takeoff_id_calc_no_key" ON "dwg_takeoff_calc"("takeoff_id", "calc_no");

-- CreateIndex
CREATE INDEX "element_match_estimate_id_status_idx" ON "element_match"("estimate_id", "status");

-- CreateIndex
CREATE INDEX "element_match_read_id_step_id_idx" ON "element_match"("read_id", "step_id");

-- CreateIndex
CREATE UNIQUE INDEX "bim_model_project_code_code_key" ON "bim_model"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "bim_qty_summary_read_id_row_no_key" ON "bim_qty_summary"("read_id", "row_no");

-- AddForeignKey
ALTER TABLE "bim_read" ADD CONSTRAINT "bim_read_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "bim_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bim_storey" ADD CONSTRAINT "bim_storey_read_id_fkey" FOREIGN KEY ("read_id") REFERENCES "bim_read"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bim_element_type" ADD CONSTRAINT "bim_element_type_read_id_fkey" FOREIGN KEY ("read_id") REFERENCES "bim_read"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bim_element" ADD CONSTRAINT "bim_element_read_id_fkey" FOREIGN KEY ("read_id") REFERENCES "bim_read"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bim_qty_summary" ADD CONSTRAINT "bim_qty_summary_read_id_fkey" FOREIGN KEY ("read_id") REFERENCES "bim_read"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bim_quality_item" ADD CONSTRAINT "bim_quality_item_read_id_fkey" FOREIGN KEY ("read_id") REFERENCES "bim_read"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dwg_takeoff" ADD CONSTRAINT "dwg_takeoff_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dwg_takeoff_sheet" ADD CONSTRAINT "dwg_takeoff_sheet_takeoff_id_fkey" FOREIGN KEY ("takeoff_id") REFERENCES "dwg_takeoff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dwg_takeoff_item" ADD CONSTRAINT "dwg_takeoff_item_takeoff_id_fkey" FOREIGN KEY ("takeoff_id") REFERENCES "dwg_takeoff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dwg_takeoff_calc" ADD CONSTRAINT "dwg_takeoff_calc_takeoff_id_fkey" FOREIGN KEY ("takeoff_id") REFERENCES "dwg_takeoff"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dwg_takeoff_work" ADD CONSTRAINT "dwg_takeoff_work_calc_id_fkey" FOREIGN KEY ("calc_id") REFERENCES "dwg_takeoff_calc"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dwg_takeoff_row" ADD CONSTRAINT "dwg_takeoff_row_calc_id_work_no_fkey" FOREIGN KEY ("calc_id", "work_no") REFERENCES "dwg_takeoff_work"("calc_id", "work_no") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "element_match" ADD CONSTRAINT "element_match_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

