import { AlertTriangle, CheckCircle2, Flag, Loader } from 'lucide-react';
import type { MilestoneStats } from '../../domain/roadmap';

interface RoadmapStatsProps {
  stats: MilestoneStats;
}

export function RoadmapStats({ stats }: RoadmapStatsProps) {
  const cards = [
    {
      key: 'total',
      label: 'เป้าหมายทั้งหมด (Milestones)',
      value: stats.total,
      box: '',
      labelColor: 'text-slate-500',
      valueColor: 'text-slate-800',
      Icon: Flag,
      chip: 'from-indigo-500 to-violet-600 shadow-indigo-500/30',
    },
    {
      key: 'completed',
      label: 'บรรลุเป้าหมายแล้ว',
      value: stats.completed,
      box: '',
      labelColor: 'text-emerald-600',
      valueColor: 'text-emerald-600',
      Icon: CheckCircle2,
      chip: 'from-emerald-400 to-teal-600 shadow-emerald-500/30',
    },
    {
      key: 'in-progress',
      label: 'กำลังดำเนินการ',
      value: stats.inProgress,
      box: '',
      labelColor: 'text-indigo-600',
      valueColor: 'text-indigo-600',
      Icon: Loader,
      chip: 'from-sky-400 to-indigo-600 shadow-sky-500/30',
    },
    {
      key: 'delayed',
      label: 'ล่าช้ากว่าแผน (Delayed)',
      value: stats.delayed,
      box: 'border-rose-200/80 bg-gradient-to-br from-white to-rose-50/70',
      labelColor: 'text-rose-600',
      valueColor: 'text-rose-600',
      Icon: AlertTriangle,
      chip: 'from-rose-500 to-pink-600 shadow-rose-500/30',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
      {cards.map(({ Icon, ...card }) => (
        <div
          key={card.key}
          className={`surface surface-hover relative flex items-center justify-between gap-3 overflow-hidden p-4 md:p-5 ${card.box}`}
        >
          <div className="min-w-0">
            <p className={`text-xs font-semibold tracking-wide ${card.labelColor}`}>{card.label}</p>
            <p
              data-testid={`roadmap-stat-${card.key}`}
              className={`mt-1.5 text-2xl font-bold tracking-tight md:text-3xl ${card.valueColor}`}
            >
              {card.value}
            </p>
          </div>
          <div
            aria-hidden="true"
            className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br text-white shadow-lg sm:flex ${card.chip}`}
          >
            <Icon className="h-5 w-5" />
          </div>
        </div>
      ))}
    </div>
  );
}
