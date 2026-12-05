import { pageFor } from '@/lib/current-session';
import { IntegratedReviewScreen } from './review-screen';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await pageFor();
  return <IntegratedReviewScreen id={(await params).id} />;
}
