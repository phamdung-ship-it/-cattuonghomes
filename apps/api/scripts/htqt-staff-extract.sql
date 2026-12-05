-- Reads the Khối Home staff out of HTQT's EMP tables (schema public) as one JSON document for scripts/load-htqt-staff.ts.
-- Read only. Holds personal data: write it on the server and delete it after the load.
--   psql -At -f htqt-staff-extract.sql > htqt-staff.json
-- The Khối's people are those in its departments (HOME-*); people of QLN or the Group office paid by a Khối company stay out.
set default_transaction_read_only = on;
with emp as (
  select * from emp_employee
  where deleted_at is null and org_unit_code like 'HOME-%' and not coalesce(is_test, false) and not coalesce(is_ai, false) and not coalesce(vacancy, false)
)
select json_build_object(
  'entities', (select json_agg(json_build_object('id', e.id, 'taxCode', e."taxCode")) from "LegalEntity" e where e."deletedAt" is null),
  'employees', (select json_agg(json_build_object(
      'id', e.id, 'code', e.code, 'fullName', e.full_name, 'entityId', e.legal_entity_id, 'department', e.org_unit_code, 'position', e.position,
      'status', e.status::text, 'birthDate', e.dob, 'gender', e.gender, 'idNumber', e.id_number, 'idIssuedOn', e.id_issued_on, 'idIssuedBy', e.id_issued_by,
      'phone', e.phone, 'email', e.email, 'address', e.address, 'joinedOn', e.join_date, 'leftOn', e.leave_date, 'socialInsuranceNo', e.social_insurance_no,
      'note', e.note) order by e.code) from emp e),
  'contracts', (select json_agg(json_build_object(
      'id', c.id, 'employeeId', c.employee_id, 'number', c.contract_no, 'kind', c.kind::text, 'startsOn', c.start_date, 'endsOn', c.end_date,
      'entityId', c.legal_entity_id, 'note', c.notes, 'closedAt', c.closed_at, 'closeReason', c.close_reason) order by c.start_date)
    from emp_employment_contract c where c.deleted_at is null and c.employee_id in (select id from emp))
);
