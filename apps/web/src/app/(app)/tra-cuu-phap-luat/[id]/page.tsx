import { pageFor } from '@/lib/current-session';
import { LawScreen } from './law-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <LawScreen id={(await params).id} />;
}
