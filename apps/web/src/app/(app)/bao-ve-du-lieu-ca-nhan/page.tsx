import { pageFor } from '@/lib/current-session';
import { PiiAccessScreen } from './pii-access-screen';

/** MN-24 «Bảo vệ dữ liệu cá nhân»: leadership and Pháp chế – KSNB, as in the Khối's QLDA app. */
export default async function Page() {
  await pageFor('pm.menu.mn24', 'system.audit');
  return <PiiAccessScreen />;
}
