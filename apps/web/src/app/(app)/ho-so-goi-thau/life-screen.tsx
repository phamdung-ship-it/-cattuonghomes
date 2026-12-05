'use client';

import { Badge, Card, CardContent, CardHeader, cn, PageHeader, Select, Skeleton, useData } from '@home/ui';
import { CheckCircle2, ChevronRight, Circle, CircleDashed, FileText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { FileLink } from '@/components/file-link';
import { useProject, vnDate } from '@/lib/schedule';

type State = 'done' | 'waiting' | 'later';
interface Paper { id: string; name: string; title: string; number: string; issuedOn: string | null; period: string | null }
interface Step { code: string; name: string; closedBy: string; state: State; closedOn: string | null; missing: boolean; papers: Paper[] }
interface Stage { no: number; name: string; repeats: string | null; steps: Step[] }
interface Life {
  lot: { code: string; name: string; planDecisionRef: string | null; planDecidedOn: string | null };
  done: number; total: number; current: number | null; stages: Stage[];
}
interface LotRow { code: string; name: string; stepsDone: number }

const ICON: Record<State, React.ReactNode> = { done: <CheckCircle2 className="size-4 text-success" />, waiting: <Circle className="size-4 text-warning" />, later: <CircleDashed className="size-4 text-muted" /> };
const stageState = (st: Stage, current: number | null): State => (st.steps.every((x) => x.state === 'done') ? 'done' : current === st.no ? 'waiting' : 'later');

/** A lot's papers as the Khối runs it: approved lot → tender → award → contract → advance → payments → settlement → warranty → final account. */
export function LifeScreen({ code }: { code?: string }) {
  const project = useProject();
  const router = useRouter();
  const { data: lots } = useData<LotRow[]>(project.code ? `/api/projects/${project.code}/lots` : null);
  const lot = code ?? lots?.find((l) => l.stepsDone > 0)?.code ?? lots?.[0]?.code;
  const { data } = useData<Life>(project.code && lot ? `/api/projects/${project.code}/lots/${lot}/life` : null);
  const pick = (c: string) => router.replace(`/ho-so-goi-thau/${c}?project=${project.code}`);
  return (
    <>
      <PageHeader
        title="Hồ sơ gói thầu"
        description={data ? `${data.lot.code} · ${data.lot.name} · ${data.done}/${data.total} bước đã có hồ sơ` : undefined}
        actions={<div className="w-72"><Select value={lot ?? ''} options={(lots ?? []).map((l) => ({ value: l.code, label: l.name, hint: l.code }))} onChange={pick} placeholder="Chọn gói thầu…" /></div>}
      />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <ol className="mb-5 flex items-center gap-1.5 overflow-x-auto pb-1">
            {data.stages.map((st, i) => {
              const state = stageState(st, data.current);
              return (
                <li key={st.no} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                  {i > 0 && <ChevronRight className="size-4 text-muted" />}
                  <a href={`#giai-doan-${st.no}`} className={cn('flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm', state === 'done' && 'border-success/40 bg-success-soft text-success', state === 'waiting' && 'border-primary bg-primary text-primary-foreground', state === 'later' && 'border-border text-muted')}>
                    {st.name}<span className="text-xs tabular-nums opacity-80">{st.steps.filter((x) => x.state === 'done').length}/{st.steps.length}</span>
                  </a>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-col gap-4">
            {data.stages.map((st) => (
              <Card key={st.no} id={`giai-doan-${st.no}`} className={cn(stageState(st, data.current) === 'later' && 'opacity-70')}>
                <CardHeader title={`${st.no}. ${st.name}`} description={st.repeats ?? undefined} />
                <CardContent>
                  <ol className="flex flex-col divide-y divide-border">
                    {st.steps.map((x) => (
                      <li key={x.code} className="grid gap-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,18rem)_1fr]">
                        <span className="flex gap-2">
                          <span className="mt-0.5 shrink-0">{ICON[x.state]}</span>
                          <span className="flex min-w-0 flex-col">
                            <b className={x.state === 'later' ? 'font-medium text-muted' : 'font-medium text-foreground'}>{x.code} {x.name}</b>
                            <span className="text-xs text-muted">{x.closedBy}</span>
                          </span>
                        </span>
                        {x.papers.length ? (
                          <ul className="flex flex-col gap-1.5">
                            {x.papers.map((p) => (
                              <li key={p.id} className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                                {p.period && <Badge tone="info">{/^\d+$/.test(p.period) ? `Đợt ${p.period}` : p.period}</Badge>}
                                <FileLink id={p.id} name={p.name} className="flex min-w-0 items-center gap-1"><FileText className="size-3.5 shrink-0" /><span className="truncate">{p.title || p.name}</span></FileLink>
                                <span className="text-xs text-muted">{[p.number, p.issuedOn && vnDate(p.issuedOn)].filter(Boolean).join(' · ')}</span>
                              </li>
                            ))}
                          </ul>
                        ) : x.missing ? <span className="text-sm text-warning">Đã đóng bước{x.closedOn ? ` ngày ${vnDate(x.closedOn)}` : ''} nhưng chưa có tệp hồ sơ</span>
                          : <span className="text-sm text-muted">{x.state === 'later' ? 'Chưa đến bước này' : 'Chưa có hồ sơ'}</span>}
                      </li>
                    ))}
                  </ol>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
