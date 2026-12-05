import { pageFor } from '@/lib/current-session';
import { BatchScreen } from './batch-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor('sale.view');
  const { id } = await params;
  return <BatchScreen id={id} />;
}
