import type { MilestoneStatus } from '../../types/models';

export const MILESTONE_STATUS_ORDER: MilestoneStatus[] = [
  'completed',
  'in_progress',
  'delayed',
  'not_started',
];

export const MILESTONE_STATUS_STYLES: Record<
  MilestoneStatus,
  { track: string; fill: string; text: string; dot: string; badge: string }
> = {
  completed: {
    track: 'border-emerald-200 bg-gradient-to-r from-emerald-50 to-emerald-100 shadow-sm shadow-emerald-500/10',
    fill: 'bg-gradient-to-r from-emerald-300 to-teal-300',
    text: 'text-emerald-900',
    dot: 'bg-gradient-to-r from-emerald-400 to-teal-500',
    badge: 'border-emerald-200/80 bg-emerald-50 text-emerald-700 shadow-sm shadow-emerald-500/10',
  },
  in_progress: {
    track: 'border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-100 shadow-sm shadow-indigo-500/10',
    fill: 'bg-gradient-to-r from-indigo-300 to-violet-300',
    text: 'text-indigo-900',
    dot: 'bg-gradient-to-r from-indigo-500 to-violet-500',
    badge: 'border-indigo-200/80 bg-indigo-50 text-indigo-700 shadow-sm shadow-indigo-500/10',
  },
  delayed: {
    track: 'border-rose-200 bg-gradient-to-r from-rose-50 to-pink-100 shadow-sm shadow-rose-500/10',
    fill: 'bg-gradient-to-r from-rose-300 to-pink-300',
    text: 'text-rose-900',
    dot: 'bg-gradient-to-r from-rose-500 to-pink-500',
    badge: 'border-rose-200/80 bg-rose-50 text-rose-700 shadow-sm shadow-rose-500/10',
  },
  not_started: {
    track: 'border-slate-200 bg-gradient-to-r from-slate-50 to-slate-100 shadow-sm',
    fill: 'bg-gradient-to-r from-slate-300 to-slate-400/70',
    text: 'text-slate-700',
    dot: 'bg-gradient-to-r from-slate-400 to-slate-500',
    badge: 'border-slate-200/80 bg-slate-50 text-slate-600 shadow-sm',
  },
};
