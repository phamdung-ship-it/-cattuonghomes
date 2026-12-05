import { pageFor } from '@/lib/current-session';
import { MyBanKpiScreen } from './my-ban-kpi-screen';

export default async function Page() {
  await pageFor();
  return <MyBanKpiScreen />;
}
