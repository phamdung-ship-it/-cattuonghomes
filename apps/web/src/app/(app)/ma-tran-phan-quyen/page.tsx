import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { MatrixScreen } from './matrix-screen';

export default async function Page({ searchParams }: { searchParams: Promise<{ 'vi-tri'?: string }> }) {
  const session = await pageFor('system.positions', 'system.positions.view');
  return <MatrixScreen focus={(await searchParams)['vi-tri'] ?? null} canEdit={can(session, 'system.positions')} />;
}
