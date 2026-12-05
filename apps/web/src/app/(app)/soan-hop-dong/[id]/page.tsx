import { pageFor } from '@/lib/current-session';
import { DraftScreen } from './draft-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <DraftScreen id={(await params).id} />;
}
