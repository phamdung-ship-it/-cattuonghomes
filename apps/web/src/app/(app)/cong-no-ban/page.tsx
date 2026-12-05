import { can, holdsAny } from '@home/auth';
import { pageFor } from '@/lib/current-session';
import { BanDebtScreen } from './ban-debt-screen';

export default async function Page() {
  const session = await pageFor('sale.view');
  return (
    <BanDebtScreen
      can={{
        call: can(session, 'sale.crm', 'sale.lease', 'sale.care', 'sale.confirm'), letter: can(session, 'sale.care', 'sale.lease', 'sale.ban'), ban: can(session, 'sale.ban'),
        confirm: can(session, 'sale.confirm'), finance: can(session, 'sale.receipts') && holdsAny(session, 'HOME-FIN-01', 'HOME-FIN-02'),
      }}
    />
  );
}
