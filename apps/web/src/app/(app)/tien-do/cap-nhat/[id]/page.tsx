import { pageFor } from '@/lib/current-session';
import { UpdateScreen } from './update-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <UpdateScreen id={(await params).id} />;
}
