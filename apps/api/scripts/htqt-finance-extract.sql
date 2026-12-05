-- Reads the Khối Home legal entities' finance records out of HTQT (schema fcf) as one JSON document for
-- scripts/load-htqt-finance.ts. Read only. Run: psql -At -v blocks="'HOME'" -f htqt-finance-extract.sql > htqt-fin.json
set default_transaction_read_only = on;
set search_path = fcf;
with ent as (
  select e.entity_id, e.code, e.tax_code from legal_entities e join business_blocks b using (block_id)
  where b.code in (:blocks) and e.is_deleted = 0
),
who as (select user_id, username || '|' || full_name as full_name from users)
select json_build_object(
  'entities', (select json_agg(json_build_object('id', entity_id, 'code', code, 'taxCode', tax_code)) from ent),
  'others', (select json_agg(json_build_object('code', e.code, 'name', e.name, 'taxCode', e.tax_code)) from legal_entities e
    where e.entity_id not in (select entity_id from ent) and e.entity_id in (select case when from_entity_id in (select entity_id from ent) then to_entity_id else from_entity_id end from intercompany_txns
      where is_deleted = 0 and (from_entity_id in (select entity_id from ent) or to_entity_id in (select entity_id from ent)))),
  'groups', (select json_agg(json_build_object('id', g.cfg_id, 'code', g.code, 'name', g.name, 'flow', g.flow_type, 'parentId', g.parent_id, 'active', g.is_active = 1) order by g.cfg_id) from cashflow_groups g where g.is_deleted = 0),
  'plans', (select json_agg(json_build_object(
      'id', p.plan_id, 'entityId', p.entity_id, 'flow', p.flow_type, 'groupId', p.cfg_id, 'counterparty', cp.name, 'content', p.content,
      'year', p.year, 'month', p.month, 'round', coalesce(p.plan_round, 1), 'amount', p.plan_amount, 'approvedAmount', p.approved_amount,
      'expectedOn', p.expected_date, 'collectionProb', p.collection_prob, 'priority', p.priority, 'department', d.name, 'note', p.note,
      'status', p.status, 'source', p.source, 'rejectReason', p.reject_reason, 'createdAt', p.created_at, 'updatedAt', p.updated_at, 'createdBy', w.full_name) order by p.plan_id)
    from plan_items p left join counterparties cp using (cp_id) left join departments d on d.dept_id = p.dept_id left join who w on w.user_id = p.created_by
    where p.is_deleted = 0 and p.plan_level = 'MONTH' and p.entity_id in (select entity_id from ent)),
  'requests', (select json_agg(json_build_object(
      'id', r.pr_id, 'code', r.code, 'entityId', r.entity_id, 'groupId', r.cfg_id, 'planId', r.plan_id, 'counterparty', cp.name, 'payee', r.payee,
      'content', r.content, 'amount', r.amount, 'approvedAmount', r.approved_amount, 'payDate', r.pay_date, 'priority', r.priority, 'invoiceNo', r.invoice_no,
      'offPlan', r.is_off_plan = 1, 'offPlanReason', r.off_plan_reason, 'budgetReason', r.budget_override_reason, 'status', r.status,
      'proposedAt', r.proposed_at, 'ksnbAt', r.ksnb_at, 'ksnbComment', r.ksnb_comment, 'ceoAt', r.ceo_at, 'ceoComment', r.ceo_comment,
      'createdAt', r.created_at, 'createdBy', w.full_name) order by r.pr_id)
    from payment_requests r left join counterparties cp using (cp_id) left join who w on w.user_id = r.created_by
    where r.is_deleted = 0 and r.entity_id in (select entity_id from ent)),
  'payments', (select json_agg(json_build_object(
      'id', m.pay_id, 'requestId', m.pr_id, 'paidOn', m.pay_date, 'amount', m.amount, 'bankNo', b.account_no, 'bank', b.bank_name, 'voucherNo', m.voucher_no,
      'counterparty', coalesce(cp.name, m.object_text), 'createdAt', m.created_at) order by m.pay_id)
    from payments m join payment_requests r using (pr_id) left join bank_accounts b on b.bank_id = m.bank_id left join counterparties cp on cp.cp_id = m.cp_id
    where m.is_deleted = 0 and r.is_deleted = 0 and m.status = 'PAY-DONE' and r.entity_id in (select entity_id from ent)),
  'receipts', (select json_agg(json_build_object(
      'id', x.rcpt_id, 'planId', x.plan_id, 'receivedOn', x.rcpt_date, 'amount', x.amount, 'bankNo', b.account_no, 'bank', b.bank_name, 'voucherNo', x.voucher_no,
      'content', x.content, 'counterparty', cp.name, 'createdAt', x.created_at) order by x.rcpt_id)
    from receipts x join plan_items p using (plan_id) left join bank_accounts b on b.bank_id = x.bank_id left join counterparties cp on cp.cp_id = x.cp_id
    where x.is_deleted = 0 and p.is_deleted = 0 and p.entity_id in (select entity_id from ent)),
  'transfers', (select json_agg(json_build_object(
      'id', t.ic_id, 'parentId', t.parent_ic_id, 'from', t.from_entity_id, 'to', t.to_entity_id, 'fromCode', fe.code, 'toCode', te.code, 'content', t.content,
      'amount', t.amount, 'on', t.txn_date, 'year', t.plan_year, 'month', t.plan_month, 'actualOn', t.actual_date, 'actualAmount', t.actual_amount,
      'status', t.status, 'scope', t.transfer_scope, 'fromBankNo', fb.account_no, 'toBankNo', tb.account_no, 'createdAt', t.created_at) order by t.ic_id)
    from intercompany_txns t join legal_entities fe on fe.entity_id = t.from_entity_id join legal_entities te on te.entity_id = t.to_entity_id
      left join bank_accounts fb on fb.bank_id = t.from_bank_id left join bank_accounts tb on tb.bank_id = t.to_bank_id
    where t.is_deleted = 0 and (t.from_entity_id in (select entity_id from ent) or t.to_entity_id in (select entity_id from ent))),
  'openings', (select json_agg(json_build_object('entityId', o.entity_id, 'year', o.year, 'month', o.month, 'round', coalesce(o.plan_round, 1), 'amount', o.opening_amount, 'note', o.note))
    from opening_balances o where o.is_deleted = 0 and o.entity_id in (select entity_id from ent)),
  'savings', (select json_agg(json_build_object('entityId', s.entity_id, 'bookNo', s.book_no, 'bank', s.bank_name, 'depositOn', s.deposit_date, 'maturesOn', s.maturity_date,
      'amount', s.deposit_amount, 'rate', s.interest_rate, 'settled', s.is_settled = 1, 'settledOn', s.settlement_date, 'note', s.note))
    from savings_books s where s.is_deleted = 0 and s.entity_id in (select entity_id from ent)),
  'annualPlans', (select json_agg(json_build_object('id', a.annual_id, 'entityId', a.entity_id, 'fiscalYear', a.fiscal_year, 'version', a.version, 'status', a.status, 'model', a.model,
      'approvedAt', a.approved_at, 'createdBy', w.full_name))
    from annual_plan_packages a left join who w on w.user_id = a.created_by
    where a.is_deleted = 0 and a.entity_id in (select entity_id from ent) and a.version = (select max(b.version) from annual_plan_packages b where b.entity_id = a.entity_id and b.fiscal_year = a.fiscal_year and b.is_deleted = 0)),
  'balanceSheets', (select json_agg(json_build_object('id', b.bs_id, 'entityId', b.entity_id, 'reportDate', b.report_date, 'data', b.data, 'sourceFile', b.source_file))
    from actual_balance_sheets b where b.is_deleted = 0 and b.entity_id in (select entity_id from ent)),
  'termLoans', (select json_agg(json_build_object('id', t.term_contract_id, 'entityId', t.entity_id, 'bank', t.bank_name, 'contractNo', t.contract_no, 'signedOn', t.contract_date,
      'drawnOn', t.disbursement_date, 'maturesOn', t.maturity_date, 'principal', t.principal_amount, 'credit', t.credit_amount, 'rate', t.interest_rate, 'note', t.note,
      'schedule', (select json_agg(json_build_object('no', s.installment_no, 'dueOn', s.due_date, 'principal', s.principal_due, 'interest', s.interest_due, 'paidPrincipal', s.principal_paid,
        'paidInterest', s.interest_paid, 'paidOn', s.paid_date, 'note', s.note) order by s.installment_no) from term_loan_repayment_schedules s where s.term_contract_id = t.term_contract_id and s.is_deleted = 0)))
    from term_loan_contracts t where t.is_deleted = 0 and t.entity_id in (select entity_id from ent)),
  'bankSnapshots', (select json_agg(json_build_object('bankNo', b.account_no, 'on', s.snapshot_date, 'amount', s.closing_balance) order by s.snapshot_date, b.account_no)
    from bank_balance_snapshots s join bank_accounts b using (bank_id) where b.is_deleted = 0 and b.entity_id in (select entity_id from ent))
);
