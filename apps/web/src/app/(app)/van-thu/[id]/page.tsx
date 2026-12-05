import { pageFor } from '@/lib/current-session';
import { LetterScreen } from './letter-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <LetterScreen id={(await params).id} />;
}
