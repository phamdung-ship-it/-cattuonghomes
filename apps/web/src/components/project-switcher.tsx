'use client';

import { cn, Select } from '@home/ui';
import { ChevronRight, FileUp } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { useProject, vnDate } from '@/lib/schedule';

const at = (pathname: string, hrefs: string[]) => hrefs.some((h) => pathname === h || pathname.startsWith(`${h}/`));

const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
function runState(t1: string | null | undefined, months: number | null) {
  if (!t1 || today() < t1.slice(0, 10)) return { label: 'Chưa bắt đầu', dot: 'bg-muted' };
  const end = new Date(`${t1.slice(0, 10)}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + (months ?? 0));
  return months && today() >= end.toISOString().slice(0, 10) ? { label: 'Đã kết thúc', dot: 'bg-muted' } : { label: 'Đang triển khai', dot: 'bg-success' };
}

interface Props { khoi: string[]; pm: string[]; upload: boolean }

/** DA-03: «Khối Home» for every project, or one project picked at the top for every screen, remembered per person. */
function Switcher({ khoi, pm, upload }: Props) {
  const project = useProject();
  const router = useRouter();
  const pathname = usePathname();
  const inKhoi = at(pathname, khoi);
  // The project bar belongs to the Khối and project screens; other subsystems pick a project on the page when they need one.
  if (!inKhoi && !at(pathname, pm)) return null;
  const t1 = project.current?.t1On;
  const run = runState(t1, project.current?.months ?? null);
  // Picking a project from a Khối screen opens that project, as «Mở» does on the Khối overview.
  const pick = (code: string) => (inKhoi ? router.push(`/tong-quan?project=${code}`) : project.select(code));
  return (
    <div className="flex shrink-0 items-center gap-2">
      <div className="flex items-center rounded-md border border-rail-line">
        <Link href="/du-an" aria-current={inKhoi ? 'page' : undefined} className={cn('hidden h-9 items-center whitespace-nowrap rounded-l-md px-3 text-sm font-medium sm:flex', inKhoi ? 'bg-primary text-primary-foreground' : 'text-rail-text hover:bg-rail-hover hover:text-rail-strong')}>Khối Home</Link>
        <Select className={cn('w-24 rounded-l-none border-0 sm:w-60', !inKhoi && project.code ? 'bg-primary font-semibold text-primary-foreground hover:bg-primary-hover [&_svg]:text-primary-foreground' : 'bg-transparent text-rail-text')} value={inKhoi ? undefined : project.code ?? undefined} options={project.options} onChange={pick} placeholder="Chọn dự án…" />
      </div>
      {t1 && !inKhoi && <span className="hidden items-center gap-2 whitespace-nowrap rounded-full border border-rail-line px-3 py-1 text-xs font-medium tabular-nums text-rail-text 2xl:inline-flex">Bắt đầu {vnDate(t1.slice(0, 10))}<span className="flex items-center gap-1"><span className={cn('size-1.5 rounded-full', run.dot)} />{run.label}</span></span>}
      {upload && <Link href="/hop-nap" aria-label="Nạp tài liệu" title="Nạp tài liệu" className="hidden h-9 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary-hover md:inline-flex"><FileUp className="size-4" /><span className="hidden 2xl:inline">Nạp tài liệu</span></Link>}
    </div>
  );
}

export function ProjectSwitcher(props: Props) {
  return <Suspense fallback={null}><Switcher {...props} /></Suspense>;
}

/** The project step of the trail on a project screen: back to its overview, or the same screen for another project. */
function Crumb({ khoi, pm }: { khoi: string[]; pm: string[] }) {
  const project = useProject();
  const pathname = usePathname();
  if (at(pathname, khoi) || !at(pathname, pm) || !project.current) return null;
  const label = project.current.displayName ?? project.current.name;
  return (
    <>
      <Link href={`/tong-quan?project=${project.code}`} className="truncate text-muted hover:text-link hover:underline">{label}</Link>
      <ChevronRight className="size-3.5 shrink-0 text-faint" />
    </>
  );
}

export function ProjectCrumb(props: { khoi: string[]; pm: string[] }) {
  return <Suspense fallback={null}><Crumb {...props} /></Suspense>;
}
