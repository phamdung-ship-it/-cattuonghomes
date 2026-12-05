import { pageFor } from '@/lib/current-session';
import { RecordsScreen } from './records-screen';

/** The API refuses a kind the person may not read; the screen then shows its message. */
export default async function Page({ params }: { params: Promise<{ kind: string }> }) {
  await pageFor();
  return <RecordsScreen slug={(await params).kind} />;
}
