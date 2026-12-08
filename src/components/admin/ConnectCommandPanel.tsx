type Props = {
  command: string; feedback: string; busy: boolean; connectLabel: string; copiedText: string;
  onConnect: () => void; onFeedback: (message: string) => void;
};

export function ConnectCommandPanel({ command, feedback, busy, connectLabel, copiedText, onConnect, onFeedback }: Props) {
  return <>
    <button type="button" disabled={busy} onClick={onConnect} className="btn-primary">{busy ? 'กำลังสร้างคำสั่ง…' : connectLabel}</button>
    {command && <div className="space-y-2"><p className="select-all break-all rounded-xl border border-slate-200 bg-slate-900 p-3.5 font-mono text-sm text-emerald-300 shadow-inner">{command}</p><button type="button" onClick={() => void navigator.clipboard.writeText(command).then(() => onFeedback(copiedText)).catch(() => onFeedback('กรุณาเลือกและคัดลอกคำสั่งด้วยตนเอง'))} className="btn-secondary">คัดลอกคำสั่ง</button></div>}
    <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
  </>;
}
