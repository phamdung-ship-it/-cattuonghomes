import { pageFor } from '@/lib/current-session';
import { AuditScreen } from './audit-screen';

export default async function AuditPage() {
  await pageFor('system.audit', 'sale.audit');
  return <AuditScreen />;
}
