import { pageFor } from '@/lib/current-session';
import { SeatScreen } from './seat-screen';

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  await pageFor();
  return <SeatScreen code={(await params).code} />;
}
