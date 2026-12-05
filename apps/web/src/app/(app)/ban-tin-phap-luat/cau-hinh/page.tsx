import { pageFor } from '@/lib/current-session';
import { FieldsScreen } from './fields-screen';

export default async function Page() {
  await pageFor('legal.records');
  return <FieldsScreen />;
}
