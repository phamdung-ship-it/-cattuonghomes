import { pageFor } from '@/lib/current-session';
import { EstimateScreen } from './estimate-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <EstimateScreen id={(await params).id} />;
}
