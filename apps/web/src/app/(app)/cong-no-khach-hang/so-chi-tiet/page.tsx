import { Suspense } from 'react';
import { pageFor } from '@/lib/current-session';
import { StatementScreen } from './statement-screen';

export default async function Page() {
  await pageFor('sale.view');
  return <Suspense><StatementScreen /></Suspense>;
}
