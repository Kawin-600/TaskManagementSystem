import type { MilestoneStats } from '../../domain/roadmap';

export function RoadmapStats({ stats }: { stats: MilestoneStats }) {
  return <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-slate-600">
    {([
      ['total', 'เป้าหมายทั้งหมด', stats.total],
      ['completed', 'บรรลุแล้ว', stats.completed],
      ['in-progress', 'กำลังดำเนินการ', stats.inProgress],
      ['not-started', 'รอเริ่ม', stats.notStarted],
      ['delayed', 'ล่าช้า', stats.delayed],
    ] as const).map(([key, name, count]) => (
      <div key={key} className="flex items-center gap-2">
        <dt>{name}</dt>
        <dd data-testid={`roadmap-stat-${key}`} className={`text-base font-semibold tabular-nums ${key === 'delayed' && count ? 'text-rose-700' : 'text-slate-900'}`}>{count}</dd>
      </div>
    ))}
  </dl>;
}
