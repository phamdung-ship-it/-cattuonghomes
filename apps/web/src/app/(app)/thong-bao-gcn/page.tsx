import { can } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { HandoverNoticesScreen } from '../thong-bao-ban-giao/notices-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return <HandoverNoticesScreen kind="GCN" canEdit={can(session, 'sale.care')} />;
}
