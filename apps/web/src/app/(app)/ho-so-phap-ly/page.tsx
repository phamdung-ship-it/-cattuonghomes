import { can } from '@home/auth';
import { redirect } from 'next/navigation';
import { pageFor } from '@/lib/current-session';
import { ComplianceScreen } from './compliance-screen';

/** Anyone may open it for the review tasks handed to their seat; the registers need Pháp chế's reading right. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const session = await pageFor();
  const full = can(session, 'legal.view');
  // Bells sent before the registers moved to their own screens still carry these tabs.
  const { tab } = await searchParams;
  if (full && (tab === 'phap-luat' || tab === 'viec')) redirect(`/phap-luat-moi?tab=${tab}`);
  if (full && tab === 'ho-so') redirect('/giay-phep');
  return <ComplianceScreen view="duties" full={full} canEdit={can(session, 'legal.records')} />;
}
