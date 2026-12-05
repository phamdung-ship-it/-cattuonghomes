import { can } from '@home/auth';
import { AppShell } from '@home/ui';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { NotificationBell } from '@/components/notification-bell';
import { ProjectCrumb, ProjectSwitcher } from '@/components/project-switcher';
import { ApprovalsButton } from '@/components/approvals-button';
import { TestSwitch } from '@/components/test-switch';
import { RecentTracker } from '@/components/recent-pages';
import { ScreenMoreProvider } from '@/components/screen-tabs';
import { currentSession } from '@/lib/current-session';
import { ChatButton, ChatProvider } from '@/components/chat/chat-dock';
import { KHOI, modulesFor, PM_BORROWED, SUBSYSTEMS } from '@/lib/modules';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await currentSession();
  if (!session) redirect('/dang-nhap');
  const modules = modulesFor(session);
  const khoi = KHOI;
  const recent = modules.flatMap((m) => m.items.filter((i) => !i.hidden && i.href !== '/').map((i) => ({ href: i.href, label: i.label, module: m.title })));
  const pm = SUBSYSTEMS.filter((m) => m.key === 'pm' || m.key === 'sales').flatMap((m) => m.items.map((i) => i.href)).filter((h) => !(h in PM_BORROWED));
  return (
    <ChatProvider userKey={session.sub}>
    <AppShell appName="ERP Khối Home" searchPath="/api/search" scope={<ProjectCrumb khoi={khoi} pm={pm} />} user={{ name: session.name, detail: session.title ?? session.positions[0] ?? session.emp ?? undefined }} modules={modules} context={<ProjectSwitcher khoi={khoi} pm={pm} upload={can(session, 'pm.dossier')} />} actions={<>
      <ChatButton />
      <ApprovalsButton />
      <NotificationBell />
      <TestSwitch />
    </>}>
      <RecentTracker items={recent} />
      <ScreenMoreProvider allowed={modules.find((m) => m.key === 'pm')?.items.map((i) => i.href) ?? []}>{children}</ScreenMoreProvider>
    </AppShell>
    </ChatProvider>
  );
}
