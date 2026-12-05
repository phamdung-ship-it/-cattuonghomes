import { pageFor } from '@/lib/current-session';
import { PersonScreen } from './person-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <PersonScreen id={(await params).id} />;
}
