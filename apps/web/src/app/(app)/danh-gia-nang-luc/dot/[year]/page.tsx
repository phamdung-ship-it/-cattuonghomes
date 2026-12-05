import { pageFor } from '@/lib/current-session';
import { RoundScreen } from './round-screen';

export default async function Page({ params }: { params: Promise<{ year: string }> }) {
  await pageFor();
  return <RoundScreen year={(await params).year} />;
}
