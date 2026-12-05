import { pageFor } from '@/lib/current-session';
import { CandidateScreen } from './candidate-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <CandidateScreen id={(await params).id} />;
}
