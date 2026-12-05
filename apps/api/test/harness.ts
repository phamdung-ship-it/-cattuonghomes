import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcryptjs';
import { generateKeyPairSync } from 'crypto';
import request from 'supertest';
import { seedApprovalRules, seedCostGroups, seedPositions } from '../scripts/seed';
import { seedCashFlowGroups } from '../src/finance/cash-groups';
import { AppModule } from '../src/app.module';
import { seedTemplates } from '../src/catalog/templates.controller';
import { seedVouchers } from '../src/contracts/vouchers';
import { auditSettled } from '../src/audit/audit.interceptor';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';
import { configureApp } from '../src/main';
import { workerUrl } from './global-setup';

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || process.env.DATABASE_URL !== workerUrl(testUrl, process.env.VITEST_POOL_ID ?? '1')) throw new Error('TEST_DATABASE_URL must be set; see vitest.config.mts');

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const config = {
  privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  keyId: 'test-1',
  accessTokenMinutes: 15,
  refreshTokenDays: 30,
  maxFailed: 3,
  lockMinutes: 15,
  cookieDomain: undefined,
  cookieSecure: false,
};

export const PASSWORD = 'dung-mat-khau1';

export function cookies(res: request.Response): Record<string, string> {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return Object.fromEntries((raw ?? []).map((c) => c.split(';')[0]!.split('=')).map(([k, ...v]) => [k, v.join('=')]));
}

/** For writes that land after the response, like the audit log. */
export async function eventually<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms = 2000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v) || Date.now() > until) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** One app and database per test file; every test starts from empty tables and the 25 positions. */
export function useApp() {
  const ctx = {} as { app: INestApplication; prisma: PrismaClient };

  beforeAll(async () => {
    ctx.prisma = newPrisma();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.register(config)] }).compile();
    ctx.app = moduleRef.createNestApplication();
    configureApp(ctx.app);
    await ctx.app.listen(0);
  });

  beforeEach(async () => {
    // The previous test's last audit rows may still be on their way; let them land before wiping.
    await auditSettled();
    await ctx.prisma.$executeRawUnsafe('TRUNCATE "department", "position", "session", "position_holder", "delegation", "audit_log", "legal_entity", "user", "project", "work", "standard_item", "package", "cost_group", "site_machine", "cost_code", "group_contract", "compensation_plan", "compensation_payment", "compensation_household", "meeting_room", "room_booking", "mail_item", "meal_registration", "meal_day", "tmdt_version", "blocked_attempt", "proc_package", "procurement_plan", "rfp_template", "approval_rule", "approval_request", "notification", "stored_file", "master_change", "lot_step", "project_template", "budget_line", "spend_request", "cash_plan_line", "cash_plan_opening", "annual_plan", "intercompany_transfer", "cash_receipt", "savings_book", "balance_sheet_report", "cash_flow_group", "cash_balance", "ledger_actual", "ledger_debt", "debt_statement", "reminder_log", "credit_limit", "term_loan", "guarantee", "kpi", "kpi_cycle", "partner", "project_account", "deleted_account", "import_ref", "monthly_report", "meeting", "meeting_series", "attendance_place", "attendance_punch", "attendance_request", "pay_period", "salary_scale", "pay_profile", "employee_record", "labour_contract", "certificate", "training", "grade_change", "separation", "training_plan", "training_plan_item", "hiring_request", "candidate", "probation_review", "employee_revision", "competency", "competency_requirement", "competency_round", "competency_review", "competency_score", "idp_goal", "letter", "letter_task", "sign_intake", "letter_void_number", "entity_letterhead", "record_file", "seal_use", "purchase", "purchase_line", "supplier_rating", "asset", "asset_event", "vehicle_trip", "asset_count", "asset_count_line", "work_plan", "work_project", "milestone_def", "sale_note", "dept_plan", "objective", "library_override", "library_version", "transfer_order", "finance_report", "staff_report", "succession_candidate", "exec_report", "sale_setting", "sale_unit", "sale_building", "sale_stock_handover", "sale_termination", "sale_lease", "sale_lease_price", "sale_lease_prospect", "sale_lease_offer", "sale_repair", "sale_title", "sale_title_batch", "sale_title_count", "sale_ledger_import", "sale_price_list", "sale_launch_check", "sale_agent", "sale_campaign", "sale_lead", "sale_customer", "sale_booking", "contract_template", "sale_contract", "sale_receipt", "sale_bank_line", "sale_commission", "sale_ticket", "sale_marketing_plan", "sale_channel_spend", "sale_debt_action", "sale_reconciliation", "sale_ban_commission", "sale_ban_kpi_month", "sale_ban_kpi", "sale_ban_plan", "sale_ban_report", "sale_doc_loan", "sale_change_log", "sale_ban_lock", "sale_ban_unlock", "sale_ban_export", "sale_stock_check", "sale_bulk_deal", "sale_journal_entry", "sale_debt_note", "sale_debt_call", "sale_noxh_file", "sale_handover_notice", "sale_collect_plan", "sale_notice", "legal_clause", "legal_review", "legal_advice", "legal_record", "compliance_task", "law_change", "legal_case", "control_plan", "checklist_template", "control_check", "control_anomaly", "access_change", "legal_setting", "ai_call", "ai_model_price", "ai_benchmark_set", "ai_knowledge_source", "ai_index_run", "ops_record", "sale_target", "sale_payment", "sale_finish_contract", "sale_receipt_void", "sale_customer_notice", "sale_month_report", "sale_commission_policy", "sale_agent_alloc", "digital_staff_state", "digital_staff_work", "drive_setting", "drive_sync", "sale_commission_entry", "sale_import_ref", "sale_loan_pay", "sale_option", "sale_print_template", "sale_receipt_off", "sale_refund", "zalo_oa", "zalo_follower", "zns_setting" CASCADE');
    // Parameters are seeded by migrations and kept; a test that changes one must not leak it into the next.
    await ctx.prisma.parameter.updateMany({ where: { code: 'TS-QUYEN-CAN-DUYET' }, data: { value: 'false' } });
    await ctx.prisma.parameter.updateMany({ where: { code: 'TS-SUAT-AN-DON-GIA' }, data: { value: '25000' } });
    await seedPositions(ctx.prisma);
    await seedCostGroups(ctx.prisma);
    await seedVouchers(ctx.prisma);
    await seedApprovalRules(ctx.prisma);
    await seedCashFlowGroups(ctx.prisma);
    await seedTemplates(ctx.prisma);
  });

  afterAll(async () => {
    await ctx.app?.close();
    await ctx.prisma?.$disconnect();
  });

  const http = () => request(ctx.app.getHttpServer());

  async function createUser(username: string, extra: Record<string, unknown> = {}, password = PASSWORD) {
    return ctx.prisma.user.create({ data: { username, fullName: username, passwordHash: bcrypt.hashSync(password, 4), employeeCode: username.toUpperCase(), search: username, ...extra } });
  }

  /** A signed-in cookie for a new account holding these positions from today. */
  async function signInAs(username: string, positions: string[] = [], extra: Record<string, unknown> = {}) {
    const user = await createUser(username, extra);
    for (const positionCode of positions) {
      await ctx.prisma.positionHolder.create({ data: { userId: user.id, positionCode, startsOn: new Date('2026-01-01') } });
    }
    const res = await http().post('/auth/login').send({ username, password: PASSWORD }).expect(200);
    return { user, cookie: `home_at=${cookies(res).home_at}` };
  }

  return { ctx, http, createUser, signInAs };
}
