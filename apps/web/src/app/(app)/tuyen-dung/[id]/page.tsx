import { pageFor } from '@/lib/current-session';
import { RequestScreen } from './request-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <RequestScreen id={(await params).id} />;
}
