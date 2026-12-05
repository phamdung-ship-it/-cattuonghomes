import { pageFor } from '@/lib/current-session';
import { ChangeScreen } from './change-screen';

export default async function Page({ params }: { params: Promise<{ code: string; id: string }> }) {
  await pageFor('system.entities', 'legal.view', 'system.entities.view');
  const p = await params;
  return <ChangeScreen code={decodeURIComponent(p.code)} id={p.id} />;
}
