import { Module, type DynamicModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ProjectScopeInterceptor } from './access/project-scope.interceptor';
import { PermissionGuard } from './access/need';
import { ApprovalRulesController } from './approvals/approval-rules.controller';
import { ApprovalsController } from './approvals/approvals.controller';
import { ApprovalsService } from './approvals/approvals.service';
import { BondReminders } from './contracts/bond-reminders';
import { DeadlineReminders } from './notifications/deadlines';
import { NotificationsController } from './notifications/notifications.controller';
import { NotificationsService } from './notifications/notifications.service';
import { FilesController } from './files/files.controller';
import { AccountsController } from './accounts/accounts.controller';
import { AuditController } from './audit/audit.controller';
import { AuditInterceptor } from './audit/audit.interceptor';
import { PartnersController } from './catalog/partners.controller';
import { CostGroupsController } from './catalog/cost-groups.controller';
import { SiteMachinesController } from './catalog/site-machines.controller';
import { PackagesController } from './catalog/packages.controller';
import { ProjectsController } from './catalog/projects.controller';
import { StandardItemsController } from './catalog/standard-items.controller';
import { WorksController } from './catalog/works.controller';
import { LotsController } from './catalog/lots.controller';
import { SalePriceController } from './sale/sale-price.controller';
import { SaleBookingsController } from './sale/bookings.controller';
import { SaleContractsController } from './sale/contracts.controller';
import { SaleDossierController } from './sale/dossier.controller';
import { SaleDashboardController } from './sale/dashboard.controller';
import { SaleKhoiScreensController } from './sale/khoi-screens.controller';
import { SaleHandoverNoticesController } from './sale/handover-notices.controller';
import { SaleRefundsController } from './sale/refunds.controller';
import { SaleCollectPlanController } from './sale/collect-plan.controller';
import { SaleTargetsController } from './sale/targets.controller';
import { SaleLoanScheduleController } from './sale/loan-schedule.controller';
import { SaleManagementReportsController } from './sale/management-reports.controller';
import { SaleMyDayController } from './sale/my-day.controller';
import { SaleAssistantController } from './sale/assistant.controller';
import { SaleFinishContractsController } from './sale/finish-contracts.controller';
import { SaleRecordsController } from './sale/records.controller';
import { SaleYearPlanController } from './sale/year-plan.controller';
import { SaleCustomerNoticesController } from './sale/customer-notices.controller';
import { SaleCommissionEntriesController } from './sale/commission-entries.controller';
import { SalePrintTemplatesController } from './sale/print-templates.controller';
import { SaleCommissionSchemesController } from './sale/commission-schemes.controller';
import { SaleNoticesController } from './sale/notices.controller';
import { SaleLedgerController } from './sale/ledger.controller';
import { SaleJournalController } from './sale/journal.controller';
import { LegalCasesController } from './legal/cases.controller';
import { LegalAdviceController } from './legal/advice.controller';
import { LegalDashboardController } from './legal/dashboard.controller';
import { LegalRecordsController } from './legal/records.controller';
import { LegalComplianceController } from './legal/compliance.controller';
import { LegalLawsController } from './legal/laws.controller';
import { LegalKnowledgeController } from './legal/knowledge.controller';
import { LegalDraftsController } from './legal/drafts.controller';
import { LegalLawDraftsController } from './legal/law-drafts.controller';
import { LegalBulletinsController } from './legal/bulletins.controller';
import { LegalLetterReviewsController } from './legal/letter-reviews.controller';
import { LegalIssuedController } from './legal/issued.controller';
import { LegalReviewsController } from './legal/reviews.controller';
import { LegalTemplatesController } from './legal/templates.controller';
import { SalePricingController } from './sale/pricing.controller';
import { SaleProductsController } from './sale/products.controller';
import { SaleReceiptsController } from './sale/receipts.controller';
import { SaleAgentsController } from './sale/agents.controller';
import { SaleCampaignsController } from './sale/campaigns.controller';
import { SaleCommissionsController } from './sale/commissions.controller';
import { SaleCustomersController } from './sale/customers.controller';
import { SaleHandoversController } from './sale/handovers.controller';
import { SaleLeadsController } from './sale/leads.controller';
import { SaleTicketsController } from './sale/tickets.controller';
import { SaleStockController } from './sale/stock.controller';
import { SaleTerminationsController } from './sale/terminations.controller';
import { SaleLeasesController } from './sale/leases.controller';
import { SaleLeaseMarketController } from './sale/lease-market.controller';
import { SaleLeaseOffersController } from './sale/lease-offers.controller';
import { SaleRepairsController } from './sale/repairs.controller';
import { SaleTitlesController } from './sale/titles.controller';
import { SaleLeadIntakeController } from './sale/lead-intake.controller';
import { SaleBanMarketingController } from './sale/ban-marketing.controller';
import { SaleBanDebtController } from './sale/ban-debt.controller';
import { SaleBanCommissionsController } from './sale/ban-commissions.controller';
import { SaleBanKpiController } from './sale/ban-kpi.controller';
import { SaleBanReportController } from './sale/ban-report.controller';
import { SaleBanDataController } from './sale/ban-data.controller';
import { SaleBanStockController } from './sale/ban-stock.controller';
import { AuthController } from './auth/auth.controller';
import { AccessTokenGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { TokenService } from './auth/token.service';
import { AUTH_CONFIG, authConfigFromEnv, type AuthConfig } from './config';
import { DelegationsController } from './delegations/delegations.controller';
import { DepartmentsController } from './departments/departments.controller';
import { SigningAuthoritiesController } from './legal-entities/authorities.controller';
import { LegalEntitiesController } from './legal-entities/legal-entities.controller';
import { EntityRecordController } from './legal-entities/record.controller';
import { PositionsController } from './positions/positions.controller';
import { PrismaService } from './prisma.service';
import { SearchController } from './search/search.controller';
import { ChatController } from './chat/chat.controller';
import { ChatService } from './chat/chat.service';
import { DigitalStaffWorkController } from './digital-staff/work.controller';
import { StaffWorker } from './digital-staff/worker';
import { LegalController } from './schedule/legal.controller';
import { DesignController } from './design/design.controller';
import { PriceBooksController } from './estimate/price-books.controller';
import { RuleSetsController } from './estimate/rule-sets.controller';
import { EstimatesController } from './estimate/estimates.controller';
import { LegalCollector } from './legal/collect/collector';
import { LegalNewLawsController } from './legal/new-laws.controller';
import { LegalExecutiveController } from './legal/executive.controller';
import { LegalLetterheadsController } from './legal/letterheads.controller';
import { LegalIntegratedReviewsController } from './legal/integrated-reviews.controller';
import { LegalAssistantController } from './legal/assistant.controller';
import { ProgressController } from './schedule/progress.controller';
import { PapersService } from './schedule/papers.service';
import { ProgressService } from './schedule/progress.service';
import { ContractsController } from './contracts/contracts.controller';
import { ContractRecordsController } from './contracts/records.controller';
import { CostCodesController } from './contracts/cost-codes.controller';
import { CumulativeController } from './contracts/cumulative.controller';
import { RetentionController } from './contracts/retention.controller';
import { VouchersController } from './contracts/vouchers.controller';
import { PaymentQueueController } from './contracts/payment-queue.controller';
import { QualityController } from './contracts/quality.controller';
import { CompensationController } from './contracts/compensation.controller';
import { TmdtController } from './cost/tmdt.controller';
import { CostController } from './cost/cost.controller';
import { CostAlerts } from './cost/cost-alerts';
import { ProcPackagesController } from './procurement/packages.controller';
import { PlansController } from './procurement/plans.controller';
import { RfpController } from './procurement/rfp.controller';
import { BidsController } from './procurement/bids.controller';
import { ResultsController } from './procurement/results.controller';
import { SelectionController } from './procurement/selection.controller';
import { GroupContractsController } from './contracts/group-contracts.controller';
import { ScheduleController } from './schedule/schedule.controller';
import { ContactsController, LandUseController } from './catalog/map-data.controller';
import { DossierController } from './dossier/dossier.controller';
import { MasterDataController } from './catalog/master-data.controller';
import { DataTemplatesController, ImportBatchesController } from './catalog/data-templates.controller';
import { ReportsController } from './schedule/reports.controller';
import { LettersController, MeetingsController } from './site/meetings.controller';
import { KhoiController } from './catalog/khoi.controller';
import { DigitalStaffController } from './digital-staff/digital-staff.controller';
import { ConceptController } from './schedule/concept.controller';
import { BudgetsController } from './finance/budgets.controller';
import { CashController } from './finance/cash.controller';
import { CashPlansController } from './finance/plans.controller';
import { AnnualPlansController } from './finance/annual-plans.controller';
import { BalanceSheetsController } from './finance/balance-sheets.controller';
import { CashGroupsController } from './finance/cash-groups';
import { IntercompanyController } from './finance/intercompany.controller';
import { CashReceiptsController } from './finance/receipts.controller';
import { SavingsController } from './finance/savings.controller';
import { ManagementReportsController } from './finance/management.controller';
import { DebtsController } from './finance/debts.controller';
import { DebtStatementsController, PartnerStatementsController } from './finance/statements.controller';
import { CostOfSalesController } from './finance/cost-of-sales.controller';
import { MisaController } from './finance/misa.controller';
import { FinanceOverviewController } from './finance/overview.controller';
import { SpendsController } from './finance/spends.controller';
import { DailyController } from './finance/daily.controller';
import { GuaranteesController } from './finance/guarantees.controller';
import { LoansController } from './finance/loans.controller';
import { PayoutsController } from './finance/payouts.controller';
import { TransfersController } from './finance/transfers.controller';
import { InvoicesController } from './finance/invoices.controller';
import { FinanceReportsController } from './finance/reports.controller';
import { KpiController } from './ops/kpi.controller';
import { ProposalsController } from './approvals/proposals.controller';
import { WorkProjectsController } from './ops/work-projects.controller';
import { ObjectiveController } from './ops/objective.controller';
import { OpsMeetingsController } from './ops/meetings.controller';
import { ExecReportsController } from './ops/exec-report.controller';
import { AttendanceController } from './ops/attendance.controller';
import { PayrollController } from './ops/payroll.controller';
import { CompetencyController } from './ops/competency.controller';
import { HiringController } from './ops/hiring.controller';
import { OfficeController } from './ops/office.controller';
import { SignIntakeController } from './ops/sign-intake.controller';
import { PurchaseController } from './ops/purchase.controller';
import { WorkPlanController } from './ops/workplan.controller';
import { OpsRecordsController } from './ops/records/records.controller';
import { HcnsReportsController } from './ops/records/hcns-reports.controller';
import { DeptPlanController } from './ops/deptplan.controller';
import { AssetsController } from './ops/assets.controller';
import { MailController, RoomsController } from './ops/office-services.controller';
import { MealsController } from './ops/meals.controller';
import { StaffReportsController, SuccessionController } from './ops/staff-reports.controller';
import { TrainingController } from './ops/training.controller';
import { StaffController } from './ops/staff.controller';
import { MyWorkController } from './approvals/work.controller';
import { MyBoxController } from './approvals/box.controller';
import { HouseholdsController } from './contracts/households.controller';
import { PiiAccessController } from './audit/pii-access.controller';
import { ExportController } from './common/export.controller';
import { KpiService } from './ops/kpi.service';
import { DossierAssignmentsController } from './dossier/assignments.controller';
import { ControlController } from './site/control.controller';
import { DrawingsController } from './site/drawings.controller';
import { InspectionsController } from './site/inspections.controller';
import { PaymentsController } from './site/payments.controller';
import { RisksController } from './site/risks.controller';
import { SiteLogsController } from './site/site-logs.controller';
import { StartController } from './schedule/start.controller';
import { BoardController, TasksController } from './schedule/tasks.controller';
import { ScheduleService } from './schedule/schedule.service';
import { HolidaysController } from './catalog/holidays.controller';
import { IntakeController } from './intake/intake.controller';
import { TemplatesController } from './catalog/templates.controller';
import { IntakeService } from './intake/intake.service';
import { DocumentReader, OpenAiReader } from './intake/reader';
import { SampleReader } from './intake/sample-reader';
import { LegalDocumentsController } from './schedule/legal-documents.controller';
import { RfisController } from './site/rfis.controller';
import { MaterialsController } from './site/materials.controller';
import { SafetyController } from './site/safety.controller';
import { UnitChecksController } from './site/unit-checks.controller';
import { WarrantyController } from './site/warranty.controller';
import { DesignChangesController } from './site/design-changes.controller';
import { AppendicesController } from './contracts/appendices.controller';
import { SettlementsController } from './contracts/settlements.controller';
import { RatingsController } from './contracts/ratings.controller';
import { HandoversController } from './schedule/handovers.controller';
import { StateReportsController } from './schedule/state-reports.controller';
import { TraceController } from './intake/trace.controller';
import { SourcesController } from './catalog/sources.controller';
import { AiSettingsController } from './intake/ai-settings.controller';
import { DriveController } from './drive/drive.controller';
import { ZaloController } from './zalo/zalo.controller';
import { DriveService } from './drive/drive.service';
import { AskController } from './intake/ask.controller';
import { ControlAccessController } from './control/access.controller';
import { ControlActionsController } from './control/actions.controller';
import { ControlAnomaliesController } from './control/anomalies.controller';
import { ControlCheckPlanController } from './control/check-plan.controller';
import { ControlChecksController } from './control/checks.controller';
import { ControlDashboardController } from './control/dashboard.controller';
import { ControlPlansController } from './control/plans.controller';
import { ControlRisksController } from './control/risks.controller';
import { LegalDataRegisterController } from './legal/data-register.controller';
import { LegalImpactsController } from './legal/impacts.controller';
import { LegalMattersController } from './legal/matters.controller';
import { LegalComplianceRegistersController } from './legal/compliance-registers.controller';
import { EntityCertificateController } from './legal-entities/certificate.controller';
import { LegalConditionCatalogueController, LegalLicencesController } from './legal/licences.controller';
import { LegalRiskCardsController } from './legal/risk-cards.controller';
import { LegalWatchController } from './legal/watch.controller';
import { LegalPlanController } from './legal-plan/legal-plan.controller';
import { LegalPlanDraftsController } from './legal-plan/drafts.controller';
import { RegisterController } from './register/register.controller';
import { MilestonesController } from './milestones/milestones.controller';
import { MilestonesService } from './milestones/milestones.service';
import { KnowledgeController } from './knowledge/knowledge.controller';
import { QldaAdminController } from './qlda-admin/admin.controller';
import { LegalRegisterController } from './qlda-admin/legal-register.controller';
import { AlertsController } from './alerts/alerts.controller';
import { AlertGenerator } from './alerts/generator';
import { AiAdminController } from './assistant/admin.controller';
import { AssistantService } from './assistant/assistant.service';
import { BimController } from './bim/bim.controller';
import { BimWorker } from './bim/worker';

@Module({})
export class AppModule {
  static register(config: AuthConfig = authConfigFromEnv()): DynamicModule {
    return {
      module: AppModule,
      controllers: [AuthController, AccountsController, PositionsController, DepartmentsController, LegalEntitiesController, EntityRecordController, SigningAuthoritiesController, DelegationsController, AuditController,
        ProjectsController, WorksController, LotsController, SalePriceController, SaleProductsController, SalePricingController, SaleBookingsController, SaleContractsController, SaleDossierController, SaleReceiptsController, SaleDashboardController, SaleKhoiScreensController, SaleHandoverNoticesController, SaleRefundsController, SaleCollectPlanController, SaleTargetsController, SaleLoanScheduleController, SaleManagementReportsController, SaleMyDayController, SaleAssistantController, SaleFinishContractsController, SaleRecordsController, SaleYearPlanController, SaleCustomerNoticesController, SaleCommissionSchemesController, SaleCommissionEntriesController, SalePrintTemplatesController, SaleNoticesController, SaleLedgerController, SaleJournalController, LegalTemplatesController, LegalReviewsController, LegalRecordsController, LegalComplianceController, LegalLawsController, LegalKnowledgeController, LegalDraftsController, LegalLawDraftsController, LegalBulletinsController, LegalLetterReviewsController, LegalIssuedController, LegalCasesController, LegalDashboardController, LegalAdviceController, StandardItemsController, PackagesController, CostGroupsController, SiteMachinesController, PartnersController, HolidaysController,
        ApprovalsController, ApprovalRulesController, ProposalsController, NotificationsController, FilesController, SearchController, ChatController, DigitalStaffWorkController, ScheduleController, ProgressController, TasksController, BoardController, ContractsController, StartController, ConceptController, ContactsController, LandUseController, MasterDataController, DossierController, IntakeController, LegalDocumentsController, TemplatesController, KhoiController, DigitalStaffController, RisksController, DrawingsController, SiteLogsController, InspectionsController, PaymentsController, ControlController, DossierAssignmentsController, BudgetsController, SpendsController, CashController, CashPlansController, AnnualPlansController, BalanceSheetsController, CashGroupsController, IntercompanyController, CashReceiptsController, SavingsController, ManagementReportsController, DebtsController, DebtStatementsController, PartnerStatementsController, CostOfSalesController, MisaController, FinanceOverviewController, PayoutsController, DailyController, LoansController, GuaranteesController, KpiController, ObjectiveController, MyWorkController, MyBoxController, HouseholdsController, PiiAccessController, ExportController, DataTemplatesController, ReportsController, MeetingsController, OpsMeetingsController, AttendanceController, PayrollController, StaffController, CompetencyController, HiringController, TrainingController, OfficeController, SignIntakeController, PurchaseController, AssetsController, RoomsController, MailController, MealsController, StaffReportsController, ExecReportsController, SuccessionController, WorkPlanController, WorkProjectsController, OpsRecordsController, HcnsReportsController, DeptPlanController, LettersController, RfisController, DesignChangesController, AppendicesController, SettlementsController, RatingsController, HandoversController, StateReportsController, MaterialsController, SafetyController, UnitChecksController, WarrantyController, TraceController, SourcesController, AskController, AiSettingsController, DriveController, ZaloController, TransfersController, InvoicesController, FinanceReportsController,
        SaleLeadsController, SaleCustomersController, SaleAgentsController, SaleCommissionsController, SaleCampaignsController, SaleTicketsController, SaleHandoversController, SaleStockController, SaleTerminationsController, SaleLeasesController, SaleLeaseMarketController, SaleLeaseOffersController, SaleRepairsController, SaleTitlesController, SaleLeadIntakeController, SaleBanMarketingController, SaleBanDebtController, SaleBanCommissionsController, SaleBanKpiController, SaleBanReportController, SaleBanDataController, SaleBanStockController,
        ControlRisksController, ControlAnomaliesController, ControlPlansController, ControlChecksController, ControlCheckPlanController, ControlActionsController, ControlAccessController, ControlDashboardController, LegalDataRegisterController, LegalRiskCardsController, LegalWatchController, LegalLicencesController, LegalConditionCatalogueController, LegalImpactsController, LegalMattersController, EntityCertificateController, LegalComplianceRegistersController,
        LegalNewLawsController, LegalExecutiveController, LegalLetterheadsController, LegalIntegratedReviewsController, LegalAssistantController,
        ContractRecordsController, CostCodesController, GroupContractsController, CumulativeController, RetentionController, VouchersController, PaymentQueueController, QualityController, CompensationController, TmdtController, CostController, ProcPackagesController, PlansController, RfpController, BidsController, ResultsController, SelectionController,
        LegalPlanController, LegalPlanDraftsController, RegisterController, MilestonesController, AlertsController,
        KnowledgeController, QldaAdminController, ImportBatchesController, LegalRegisterController, AiAdminController,
        DesignController, PriceBooksController, RuleSetsController, EstimatesController, BimController,
        // Last: its route `legal/:project` would otherwise swallow every `legal/<name>` declared after it.
        LegalController,
      ],
      providers: [
        { provide: AUTH_CONFIG, useValue: config },
        { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
        { provide: APP_INTERCEPTOR, useClass: ProjectScopeInterceptor },
        PrismaService,
        TokenService,
        AuthService,
        ApprovalsService,
        BondReminders,
        DriveService,
        DeadlineReminders,
        LegalCollector,
        IntakeService,
        AssistantService,
        ChatService,
        StaffWorker,
        // INTAKE_READER=sample: the «Dự án mẫu» stand-in for a machine without an AI key; never on production.
        { provide: DocumentReader, useClass: process.env.INTAKE_READER === 'sample' ? SampleReader : OpenAiReader },
        ScheduleService,
        MilestonesService,
        AlertGenerator,
        BimWorker,
        CostAlerts,
        KpiService,
        ProgressService,
        PapersService,
        NotificationsService,
        AccessTokenGuard,
        PermissionGuard,
      ],
    };
  }
}
