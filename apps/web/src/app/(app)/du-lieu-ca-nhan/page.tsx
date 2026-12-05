import { pageFor } from '@/lib/current-session';
import { DataRegisterScreen } from './data-register-screen';

export default async function Page() {
  await pageFor('legal.view');
  return <DataRegisterScreen />;
}
