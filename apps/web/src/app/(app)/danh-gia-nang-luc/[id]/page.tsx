import { pageFor } from '@/lib/current-session';
import { ReviewScreen } from './review-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <ReviewScreen id={(await params).id} />;
}
