import { pageFor } from '@/lib/current-session';
import { BulletinScreen } from './bulletin-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <BulletinScreen id={(await params).id} />;
}
