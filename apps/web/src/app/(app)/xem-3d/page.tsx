import { pageFor } from '@/lib/current-session';
import { ViewerScreen } from './viewer-screen';

export default async function Page({ searchParams }: { searchParams: Promise<{ xem?: string; 'lan-doc'?: string }> }) {
  await pageFor();
  const q = await searchParams;
  return <ViewerScreen id={q.xem ?? ''} />;
}
