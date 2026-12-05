import { pageFor } from '@/lib/current-session';
import { DrawingScreen } from './drawing-screen';

export default async function Page({ searchParams }: { searchParams: Promise<{ xem?: string }> }) {
  await pageFor();
  return <DrawingScreen id={(await searchParams).xem ?? ''} />;
}
