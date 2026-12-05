import { pageFor } from '@/lib/current-session';
import { BookingsScreen } from './bookings-screen';

export default async function Page() {
  await pageFor('sale.view', 'sale.agent');
  return <BookingsScreen />;
}
