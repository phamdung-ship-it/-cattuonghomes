export interface Band { amount: string; customers: number }
export interface SalesFigures {
  from: string; to: string;
  leads: { total: number; qualified: number; bySource: { source: string; leads: number; qualified: number; converted: number }[] };
  deals: { holds: number; deposits: number; cancelledDeposits: number; contracts: number; contractValue: string; cancelRate: number | null };
  receipts: { planned: string; actual: string; rate: number | null; onTimeRate: number | null };
  debt: { owed: string; overdue: string; customers: number; bands: Record<string, Band> };
  stock: { available: number; availableValue: string; notLaunched: number; reserved: number; sold: number; perMonth: number; months: number | null };
  plan: { revenue: string; signed: string; rate: number | null };
  marketing: { spent: string; perLead: string | null; perQualified: string | null; conversion: number | null; byChannel: { channel: string; spent: string; leads: number; perLead: string | null }[] };
  care: { opened: number; closed: number; complaintsOver7: number; rating: number | null };
  agents: { name: string; contracts: number }[];
  nextDue: string;
}
