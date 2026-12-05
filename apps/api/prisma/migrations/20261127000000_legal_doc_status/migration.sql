-- «Tình trạng» of legal papers was free text and drifted (8 spellings on 26/11/2026); it is now one of four values.
-- What a spelling said beyond the status is kept: a timing goes to «Thời điểm» when that is empty, the rest to the
-- paper's «Ghi chú» (kept in extra, given back by the Excel template).
UPDATE "legal_document" SET date_text = status WHERE date_text = '' AND issued_on IS NULL AND status = 'Sau giao đất';
UPDATE "legal_document"
  SET extra = extra || jsonb_build_object('Ghi chú', btrim(coalesce(extra->>'Ghi chú', '') || ' ' || status))
  WHERE status NOT IN ('Chưa làm', 'Đang làm', 'Đã xong', 'Đã có', 'Đang thực hiện', 'Sau giao đất', '');
UPDATE "legal_document" SET status = CASE
    WHEN status IN ('Đang thực hiện', 'Cần kiểm tra đã chỉnh', 'Chưa thấy trả lời') THEN 'Đang làm'
    WHEN status IN ('Sau giao đất', 'Chưa có', '') THEN 'Chưa làm'
    ELSE 'Đã có'
  END
  WHERE status NOT IN ('Chưa làm', 'Đang làm', 'Đã xong', 'Đã có');
