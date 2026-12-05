import { pageFor } from '@/lib/current-session';
import { ClaimPrint } from './claim-print';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor('pm.contracts.view');
  return <ClaimPrint id={(await params).id} />;
}
