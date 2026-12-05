import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { LegalHub } from './legal-hub';

/** Every signed-in person reads the project's legal state; changing it needs the legal right. */
export default async function Page() {
  const session = await pageFor();
  return <LegalHub canEdit={can(session, 'pm.legal')} canPrepare={can(session, 'pm.start')} canOrder={can(session, 'pm.start.order')} approver={!!session.admin || session.positions.includes('HOME-BOD-01')} />;
}
