'use client';

import { Tabs } from '@home/ui';
import { useState } from 'react';
import { LoanSchedule } from './loan-schedule';
import { LoansScreen } from './loans-screen';

export function LoansTabs({ canEdit }: { canEdit: boolean }) {
  const [tab, setTab] = useState('contracts');
  return (
    <>
      <div className="mb-3"><Tabs tabs={[{ value: 'contracts', label: 'Theo dõi hợp đồng 3 bên' }, { value: 'schedule', label: 'Lịch trả lãi & gốc HĐ vay' }]} value={tab} onChange={setTab} /></div>
      {tab === 'contracts' ? <LoansScreen canEdit={canEdit} /> : <LoanSchedule canEdit={canEdit} />}
    </>
  );
}
