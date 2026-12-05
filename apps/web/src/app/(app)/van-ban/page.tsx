import { pageFor } from '@/lib/current-session';
import { RegisterScreen } from './register-screen';

/** Everyone reads the register; the API decides who adds, corrects and approves. */
export default async function Page() {
  await pageFor();
  return <RegisterScreen />;
}
