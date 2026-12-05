import { pageFor } from '@/lib/current-session';
import { TicketsScreen } from './tickets-screen';

// The seat a ticket is routed to answers it without the sales rights, so the API decides what each person sees.
export default async function Page() {
  await pageFor();
  return <TicketsScreen />;
}
