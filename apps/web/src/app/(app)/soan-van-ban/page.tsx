import { pageFor } from '@/lib/current-session';
import { LettersScreen } from './letters-screen';

export default async function Page() {
  await pageFor();
  return <LettersScreen />;
}
