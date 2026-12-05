import { pageFor } from '@/lib/current-session';
import { ReviewsScreen } from './reviews-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <ReviewsScreen />;
}
