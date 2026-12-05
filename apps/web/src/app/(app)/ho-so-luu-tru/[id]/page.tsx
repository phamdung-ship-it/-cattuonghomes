import { pageFor } from '@/lib/current-session';
import { RecordScreen } from './record-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <RecordScreen id={(await params).id} />;
}
