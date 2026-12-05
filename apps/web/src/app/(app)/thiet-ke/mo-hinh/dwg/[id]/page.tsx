import { pageFor } from '@/lib/current-session';
import { DwgScreen } from './dwg-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <DwgScreen id={(await params).id} />;
}
