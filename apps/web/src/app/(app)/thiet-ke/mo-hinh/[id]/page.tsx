import { pageFor } from '@/lib/current-session';
import { ReadScreen } from './read-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <ReadScreen id={(await params).id} />;
}
