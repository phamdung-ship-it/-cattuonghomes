import { pageFor } from '@/lib/current-session';
import { VoucherChecksScreen } from '@/components/voucher-checks';

export default async function Page() {
  await pageFor('pm.contracts.view');
  return <VoucherChecksScreen title="Hồ sơ quyết toán" step="SETTLEMENT" />;
}
