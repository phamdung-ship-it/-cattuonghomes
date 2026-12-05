-- Read-only export of the Khối sales app (local copy) for scripts/load-kd-app.ts and scripts/load-kd-records.ts.
with p as (select id, code from kd.project),
cust as (
  select c.*, (select coalesce(json_agg(distinct u.code), '[]') from kd.contract k join kd.unit u on u.id = k.unit_id where k.customer_id = c.id and k.deleted_at is null) units
    from kd.customer c where c.deleted_at is null and c.is_demo is not true
),
ckey as (select id, json_build_object('name', full_name, 'phone', coalesce(phone, ''), 'idNo', coalesce(id_no, '')) k from kd.customer)
select json_build_object(
  'units', (select coalesce(json_agg(json_build_object(
      'code', u.code, 'basePrice', u.base_price, 'pretax', u.pretax, 'vatPct', u.vat_pct, 'taxAmount', u.tax_amt, 'priceNet', u.price_net,
      'maintFee', u.maint_fee, 'finishValue', u.finish_value, 'totalPrice', u.total_price, 'position', coalesce(u.position, ''),
      'doorDir', coalesce(u.door_dir, ''), 'balconyDir', coalesce(u.balcony_dir, ''), 'handoverPlan', coalesce(u.handover_plan::text, ''), 'activated', coalesce(u.activated, false), 'status', u.status)), '[]')
    from kd.unit u where u.deleted_at is null and u.is_demo is not true),
  'customers', (select coalesce(json_agg(json_build_object(
      'name', full_name, 'phone', coalesce(phone, ''), 'phone2', coalesce(phone2, ''), 'email', coalesce(email, ''), 'taxCode', coalesce(tax_code, ''),
      'bankAccount', coalesce(bank_account, ''), 'kind', coalesce(kind, ''), 'stage', coalesce(stage, ''), 'source', coalesce(source, ''),
      'project', (select code from p where p.id = cust.interest_project), 'needs', coalesce(need, ''), 'budget', budget, 'idNo', coalesce(id_no, ''),
      'idIssuedOn', id_date, 'idIssuedBy', coalesce(id_place, ''), 'birthDate', birth, 'address', coalesce(address, ''), 'units', units)), '[]') from cust),
  'buildings', (select coalesce(json_agg(json_build_object('project', (select code from p where p.id = b.project_id), 'code', b.code, 'name', coalesce(b.name, ''),
      'kind', coalesce(b.kind, ''), 'floors', b.floors, 'unitsTotal', b.units_total, 'note', coalesce(b.note, ''))), '[]')
    from kd.building b where b.deleted_at is null and b.is_demo is not true),
  'noxh', (select coalesce(json_agg(json_build_object('ref', n.id, 'project', (select code from p where p.id = n.project_id), 'unit', (select code from kd.unit u where u.id = n.unit_id),
      'customer', (select k from ckey where ckey.id = n.customer_id), 'kind', n.reg_kind, 'receivedOn', n.received_on, 'planSignOn', n.plan_sign, 'signPlace', coalesce(n.sign_place, ''),
      'signStatus', n.sign_status, 'members', coalesce(n.members::jsonb, '[]'), 'target', coalesce(n.doi_tuong, ''), 'items', coalesce(n.items::jsonb, '[]'),
      'supplementNote', coalesce(n.supplement_note, ''), 'supplementDue', n.supplement_due, 'status', n.status, 'sxdSubmitOn', n.sxd_submit_on, 'sxdResult', n.sxd_result,
      'sxdResultOn', n.sxd_approved_on, 'sxdDocNo', coalesce(n.sxd_doc_no, ''), 'sxdNote', coalesce(n.sxd_note, ''), 'certifier', coalesce(n.confirm_org, ''),
      'province', coalesce(n.province, ''), 'district', coalesce(n.district, ''), 'ward', coalesce(n.commune, ''))), '[]')
    from kd.noxh_check n where n.deleted_at is null and n.is_demo is not true),
  'contracts', (select coalesce(json_agg(json_build_object('number', k.number, 'kind', k.kind, 'status', k.status, 'signStatus', k.sign_status, 'signedOn', k.signed_on,
      'contractOn', k.contract_on, 'unit', (select code from kd.unit u where u.id = k.unit_id), 'customer', (select k2.k from ckey k2 where k2.id = k.customer_id), 'noxhRef', k.noxh_id,
      'pretax', k.pretax, 'vatAmount', k.vat_amt, 'afterTax', k.after_tax, 'unitTotal', k.unit_total, 'discount', k.discount, 'basePrice', k.base_price, 'areaNet', k.area_tt,
      'areaFloor', k.area_floor, 'cornerPct', k.corner_pct, 'cornerAmount', k.corner_amt, 'maintFee', k.maint_fee, 'finishValue', k.finish_value, 'fireInsurance', k.fire_ins_amt,
      'commonArea', k.common_area_amt, 'lateRate', k.late_rate, 'permanentAddress', coalesce(k.b_perm_addr, ''), 'tempAddress', coalesce(k.b_temp_addr, ''), 'requestOn', k.request_on,
      'coSpouse', k.co_owner_vc, 'coName', coalesce(k.co_owner, ''), 'coIdNo', coalesce(k.co_owner_id_no, ''), 'coIdOn', k.co_owner_id_date, 'coIdBy', coalesce(k.co_owner_id_place, ''),
      'sellerName', coalesce(k.s_name, ''), 'sellerAddress', coalesce(k.s_addr, ''), 'sellerPhone', coalesce(k.s_phone, ''), 'sellerTaxCode', coalesce(k.s_tax, ''),
      'sellerBankAccount', coalesce(k.s_bank_acc, ''), 'sellerBank', coalesce(k.s_bank_name, ''), 'sellerRep', coalesce(k.s_rep, ''), 'sellerRepTitle', coalesce(k.s_title, ''),
      'sellerProxyNo', coalesce(k.s_poa, ''), 'planSignOn', k.plan_sign, 'signPlace', coalesce(k.sign_place, ''), 'loanStatus', k.loan_status, 'loanBank', coalesce(k.loan_bank, ''),
      'loanDoc3', k.loan_doc3, 'note', coalesce(k.auto_src, ''), 'value', k.value, 'reservation', (select r.code from kd.reservation r where r.id = k.reservation_id))), '[]')
    from kd.contract k where k.deleted_at is null and k.is_demo is not true),
  'contacts', (select coalesce(json_agg(json_build_object('customer', (select k from ckey where ckey.id = c.customer_id), 'unit', (select code from kd.unit u where u.id = c.unit_id),
      'at', c.at, 'channel', c.channel, 'content', coalesce(c.content, ''), 'result', coalesce(c.result, ''), 'commitment', coalesce(c.commitment, ''), 'nextAt', c.next_at)), '[]')
    from kd.contact_log c where c.deleted_at is null and c.is_demo is not true),
  'notices', (select coalesce(json_agg(json_build_object('code', n.code, 'deal', n.deal, 'project', (select code from p where p.id = n.project_id), 'title', n.title,
      'docNo', coalesce(n.doc_no, ''), 'noticeOn', n.notice_on, 'openOn', n.open_on, 'closeOn', n.close_on, 'channels', coalesce(n.channels, ''), 'units', coalesce(n.unit_group, ''),
      'note', coalesce(n.note, ''), 'status', n.status, 'unitOpts', coalesce(n.unit_opts, '{}'::jsonb))), '[]')
    from kd.sale_notice n where n.deleted_at is null and n.is_demo is not true),
  'installments', (select coalesce(json_agg(json_build_object('contract', k.number, 'seq', i.seq, 'name', coalesce(i.name, ''), 'dueOn', coalesce(i.due_on, i.due_est, k.signed_on, k.contract_on),
      'pct', i.pct, 'amount', i.amount, 'ref', i.id) order by k.number, i.seq), '[]')
    from kd.installment i join kd.contract k on k.id = i.contract_id where i.deleted_at is null and i.is_demo is not true and coalesce(i.active, true) and k.deleted_at is null),
  'receipts', (select coalesce(json_agg(json_build_object('voucherNo', r.voucher_no, 'on', r.voucher_date, 'contract', k.number, 'installment', r.installment_id, 'amount', r.amount,
      'content', coalesce(r.content, ''))), '[]')
    from kd.receipt r join kd.contract k on k.id = r.contract_id where r.deleted_at is null and r.is_demo is not true and coalesce(r.status, 'hop_le') = 'hop_le'),
  'handovers', (select coalesce(json_agg(json_build_object('contract', k.number, 'planOn', (h.plan_at at time zone 'Asia/Ho_Chi_Minh')::date, 'handedOn', h.actual_on,
      'recordNo', coalesce(h.minutes_no, ''), 'recipient', coalesce(h.receiver, ''), 'electricity', h.elec_idx, 'water', h.water_idx, 'note', coalesce(h.note, ''))), '[]')
    from kd.handover h join kd.contract k on k.id = h.contract_id where h.deleted_at is null and h.is_demo is not true),
  'handoverNotices', (select coalesce(json_agg(json_build_object('code', n.code, 'project', (select code from p where p.id = n.project_id), 'block', coalesce(b.code, ''),
      'docNo', coalesce(n.doc_no, ''), 'noticeOn', n.notice_on, 'handoverOn', n.handover_on, 'payDays', n.pay_days, 'units', coalesce(n.unit_list, ''), 'note', coalesce(n.note, ''), 'status', n.status)), '[]')
    from kd.handover_notice n left join kd.building b on b.id = n.building_id where n.deleted_at is null and n.is_demo is not true),
  'pinkbooks', (select coalesce(json_agg(json_build_object('unit', u.code, 'project', (select code from p where p.id = u.project_id), 'contract', k.number,
      'customer', (select k2.k from ckey k2 where k2.id = b.customer_id), 'submitOn', b.submit_on, 'fileNo', coalesce(b.file_no, ''), 'appointOn', b.appoint_on,
      'certNo', coalesce(b.cert_no, ''), 'certBook', coalesce(b.cert_book, ''), 'issuedOn', coalesce(b.cert_date, b.result_on), 'handedOn', b.handed_on, 'recipient', coalesce(b.receiver, ''))), '[]')
    from kd.pinkbook b join kd.unit u on u.id = b.unit_id left join kd.contract k on k.id = b.contract_id where b.deleted_at is null and b.is_demo is not true),
  -- Issued policies only, newest approval first: their pricing takes the first one that covers the unit.
  'policies', (select coalesce(json_agg(x.j order by x.appr desc nulls last, x.start_on desc, x.version desc), '[]') from (select json_build_object(
      'code', pp.code, 'version', pp.version, 'kind', coalesce(pp.pkind, 'ban'), 'name', coalesce(pp.name, ''), 'docNo', coalesce(pp.doc_no, ''),
      'projects', (select coalesce(json_agg(pr.code), '[]') from kd.project pr where pr.id = any(pp.project_ids)), 'startOn', pp.start_on, 'endOn', pp.end_on,
      'units', coalesce(pp.unit_group, ''), 'mode', coalesce(pp.mode, 'bang_hang'), 'unitPrice', pp.unit_price, 'maintPct', pp.maint_pct, 'vatPct', pp.vat_pct,
      'finishValues', coalesce(pp.finish_vals, '{}'), 'paySchedule', coalesce(pp.pay_sched, '[]'), 'finishSchedule', coalesce(pp.fin_sched, '[]'), 'maintStep', pp.pay_mdot,
      'content', coalesce(pp.content, ''), 'sellerTypes', coalesce(pp.seller_types, ''), 'rentMode', pp.rent_mode, 'rentPrice', pp.rent_price, 'rentPriceCorner', pp.rent_price_goc,
      'rentPriceLift', pp.rent_price_thang, 'rentFixed', pp.rent_fixed, 'rentVatPct', pp.rent_vat_pct, 'rentTerm', pp.rent_term, 'depositMode', pp.dep_mode,
      'depositMonths', pp.dep_months, 'rentValues', coalesce(pp.rent_vals, '{}')) j, pp.start_on, pp.version,
      (select max(a.decided_at) from kd.approval a where a.ent = 'price_policy' and a.rec_id = pp.id and a.status = 'da_duyet') appr
    from kd.price_policy pp where pp.status = 'phat_hanh' and pp.deleted_at is null and pp.is_demo is not true) x),
  'reservations', (select coalesce(json_agg(json_build_object('code', r.code, 'deal', coalesce(r.deal, 'mua'), 'unit', u.code, 'customer', (select k from ckey where ckey.id = r.customer_id),
      'notice', (select n.code from kd.sale_notice n where n.id = r.notice_id), 'policy', (select pp.code || ' v' || pp.version from kd.price_policy pp where pp.id = r.policy_id),
      'unitValue', r.unit_value, 'finishValue', r.finish_value, 'price', r.price, 'rent', r.rent, 'regAt', r.reg_at, 'holdUntil', r.hold_until, 'deposit', r.deposit, 'depositOn', r.deposit_on,
      'docsDueOn', r.docs_deadline, 'source', r.source, 'referrerStaff', coalesce(r.ref_staff, ''), 'note', coalesce(r.note, ''), 'status', r.status)), '[]')
    from kd.reservation r join kd.unit u on u.id = r.unit_id where r.deleted_at is null and r.is_demo is not true)
);
