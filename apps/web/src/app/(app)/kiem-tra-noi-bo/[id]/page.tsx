import { pageFor } from '@/lib/current-session';
import { CheckScreen } from './check-screen';

// The unit checked opens its own check to read the draft and answer, so the API decides who sees it.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <CheckScreen id={(await params).id} />;
}
