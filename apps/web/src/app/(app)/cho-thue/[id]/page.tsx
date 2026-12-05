import { pageFor } from '@/lib/current-session';
import { LeaseScreen } from './lease-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor('sale.view');
  const { id } = await params;
  return <LeaseScreen id={id} />;
}
