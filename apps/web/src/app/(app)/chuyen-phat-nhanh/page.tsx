import { pageFor } from '@/lib/current-session';
import { MailScreen } from './mail-screen';

export default async function Page() {
  await pageFor();
  return <MailScreen />;
}
