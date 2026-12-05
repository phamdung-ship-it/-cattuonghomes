import { pageFor } from '@/lib/current-session';
import { RuleSetScreen } from './rule-set-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <RuleSetScreen id={(await params).id} />;
}
