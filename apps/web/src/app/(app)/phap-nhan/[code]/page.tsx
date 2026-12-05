import { pageFor } from '@/lib/current-session';
import { EntityScreen } from './entity-screen';

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  await pageFor('system.entities', 'legal.view', 'system.entities.view');
  return <EntityScreen code={decodeURIComponent((await params).code)} />;
}
