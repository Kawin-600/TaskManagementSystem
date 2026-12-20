import { Loader2 } from 'lucide-react';

export function Spinner() {
  return <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 motion-safe:animate-spin" />;
}

export function WorkspaceSkeleton({ label }: { label: string }) {
  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-5">
      <div role="status" className="flex items-center gap-2 text-sm font-medium text-indigo-700">
        <Spinner />
        {label}
      </div>
      <div aria-hidden="true" className="space-y-5 motion-safe:animate-pulse">
        <div className="surface flex flex-wrap items-center justify-between gap-5 p-5">
          <div className="w-2/3 space-y-3">
            <div className="h-5 w-2/3 max-w-xs rounded bg-slate-200" />
            <div className="h-3 max-w-md rounded bg-slate-100" />
          </div>
          <div className="h-10 w-32 rounded-lg bg-indigo-100" />
        </div>
        <div className="surface divide-y divide-slate-100 px-5">
          {[1, 2, 3, 4].map(row => (
            <div key={row} className="flex items-center gap-4 py-5">
              <div className="h-8 w-8 rounded-full bg-slate-100" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-3/4 max-w-sm rounded bg-slate-200" />
                <div className="h-3 w-1/2 max-w-xs rounded bg-slate-100" />
              </div>
              <div className="h-6 w-16 rounded-full bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function LoadError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="surface mx-auto mt-12 max-w-md space-y-4 p-8 text-center">
      <h2 className="text-lg font-semibold">โหลดข้อมูลไม่สำเร็จ</h2>
      <p className="text-sm text-slate-600">ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง</p>
      <button type="button" className="btn-primary" onClick={retry}>ลองอีกครั้ง</button>
    </div>
  );
}
