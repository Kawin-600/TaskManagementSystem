import { participatesInTask } from '../../domain/rbac';
import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, X } from 'lucide-react';
import { answerTaskQuestion, type AssistantReply } from '../../domain/taskAssistant';
import { formatThaiDateShort, getTodayStr } from '../../domain/dates';
import { useWorkspace } from '../../state/WorkspaceContext';
import { getThaiStatusName } from '../ui/Badges';

const suggestions = ['วันนี้ครบกำหนดส่งงานอะไร', 'มีงานไหนเกินกำหนด', 'ช่วยวางแผน 7 วัน', 'สรุปงานทีม'];

export function TaskAssistant({ userId, onOpenTaskDetail, enableAI = false }: {
  userId: string;
  enableAI?: boolean;
  onOpenTaskDetail: (taskId: string) => void;
}) {
  const { visibleProjects, visibleTasks, isLoading } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<{ question: string; reply: AssistantReply; model?: string }[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, isLoading]);

  useEffect(() => {
    const history = historyRef.current;
    if (history) history.scrollTop = history.scrollHeight;
  }, [messages, open, pendingQuestion]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!toggleRef.current?.parentElement?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  function close() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  async function ask(value: string) {
    const question = value.trim();
    if (!question || isLoading || pendingQuestion) return;
    setDraft('');
    const reply = answerTaskQuestion(question, visibleTasks, visibleProjects, userId);
    // Local mode never constructs a provider payload or contacts the assistant endpoint.
    if (!enableAI) {
      setMessages((previous) => [...previous, { question, reply }]);
      inputRef.current?.focus();
      return;
    }
    setPendingQuestion(question);
    try {
      const projects = new Map(visibleProjects.map(({ id, name }) => [id, name]));
      const tasks = [...visibleTasks].sort((a, b) =>
        Number(b.status !== 'completed') - Number(a.status !== 'completed') ||
        Number(participatesInTask(b, userId)) - Number(participatesInTask(a, userId)) ||
        (a.dueDate || '9999').localeCompare(b.dueDate || '9999'),
      ).slice(0, 60).map((task) => ({
        title: task.title.slice(0, 120),
        project: projects.get(task.projectId)?.slice(0, 80),
        assignedToMe: participatesInTask(task, userId),
        status: task.status,
        priority: task.priority,
        startDate: task.startDate,
        dueDate: task.dueDate,
      }));
      const history = messages.filter((message) => message.model).slice(-4).flatMap((message) => [
        { role: 'user', text: message.question },
        { role: 'model', text: message.reply.text },
      ]);
      const response = await fetch('/api/task-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          history,
          prompt: JSON.stringify({ question, today: getTodayStr(), visibleTaskCount: visibleTasks.length, tasks }),
        }),
        signal: AbortSignal.timeout(23000),
      });
      if (!response.ok) throw new Error('AI unavailable');
      const result = await response.json();
      if (typeof result.text !== 'string' || typeof result.model !== 'string') throw new Error('Invalid response');
      setMessages((previous) => [...previous, { question, reply: { text: result.text }, model: result.model }]);
    } catch {
      setMessages((previous) => [...previous, { question, reply }]);
    } finally {
      setPendingQuestion('');
    }
  }

  return (
    <div className={`task-chat fixed right-4 whitespace-normal lg:right-6 ${open ? 'z-40' : 'z-[15]'}`}>
      {open && (
        <section
          id="task-assistant"
          aria-labelledby="task-assistant-title"
          onKeyDown={(event) => { if (event.key === 'Escape') close(); }}
          className="absolute bottom-16 right-0 flex h-[32rem] w-[calc(100vw-2rem)] origin-bottom-right animate-scale-in flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:w-96"
        >
          <header className="relative flex items-center justify-between bg-gradient-to-r from-indigo-600 via-indigo-500 to-violet-500 px-4 py-3.5 text-white">
            <h2 id="task-assistant-title" className="flex items-center gap-2 text-sm font-bold tracking-tight text-white"><MessageCircle size={18}/>ผู้ช่วยจัดการงาน</h2>
            {messages.length > 0 && <button type="button" disabled={!!pendingQuestion}
              onClick={() => { setMessages([]); setDraft(''); inputRef.current?.focus(); }}
              className="ml-auto rounded-lg px-2 py-1 text-xs text-white hover:bg-white/15 disabled:opacity-50">
              เริ่มแชตใหม่
            </button>}
            <button type="button" onClick={close} aria-label="ปิดแชต" className="rounded-xl p-2 text-white/80 transition hover:rotate-90 hover:bg-white/15 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </header>
          <div ref={historyRef} role="log" data-empty={!messages.length && !pendingQuestion} aria-label="บทสนทนา" className="flex-1 space-y-4 overflow-y-auto bg-gradient-to-b from-slate-50/80 to-white p-4 text-sm">
            <p className="rounded-2xl rounded-tl-md border border-slate-100 bg-white px-3.5 py-2.5 text-slate-600 shadow-sm">ถามเรื่องกำหนดส่ง สถานะ หรือให้ช่วยจัดลำดับงานได้เลย{enableAI && visibleTasks.length > 60 && ` · ส่งข้อมูลให้ Aimian สูงสุด 60 จาก ${visibleTasks.length} งาน`}</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((question) => (
                <button key={question} type="button" disabled={isLoading || !!pendingQuestion} onClick={() => ask(question)}
                  className="rounded-full border border-indigo-100 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200 hover:bg-indigo-50 disabled:opacity-50">
                  {question}
                </button>
              ))}
            </div>
            {messages.map(({ question, reply, model }, index) => (
              <div key={index} className="animate-fade-up space-y-2">
                <p className="ml-auto w-fit max-w-[90%] break-words rounded-2xl rounded-br-md bg-gradient-to-br from-indigo-600 to-violet-600 px-3.5 py-2 text-white shadow-md shadow-indigo-600/20">{question}</p>
                <div className="mr-6 rounded-2xl rounded-tl-md border border-slate-100 bg-white p-3.5 text-slate-800 shadow-sm">
                  {enableAI && <p className="mb-1.5 text-[11px] font-medium text-slate-400">{model ?? 'คำตอบจาก TaskFlow · เชื่อมต่อ Aimian ไม่ได้'}</p>}
                  <p className="whitespace-pre-line break-words">{reply.text}</p>
                  {!!reply.tasks?.length && (
                    <ol className="mt-2 space-y-1">
                      {reply.tasks.map(({ id }) => {
                        const task = visibleTasks.find((item) => item.id === id);
                        if (!task) return null;
                        return (
                          <li key={id}>
                            <button type="button" onClick={() => { close(); onOpenTaskDetail(id); }}
                              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:shadow-sm">
                              <span className="block break-words font-medium text-indigo-800">{task.title}</span>
                              <span className="text-xs text-slate-600">
                                {getThaiStatusName(task.status)} · {task.dueDate ? formatThaiDateShort(task.dueDate) : 'ยังไม่มีกำหนดส่ง'}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              </div>
            ))}
            {pendingQuestion && (
              <div className="animate-fade-up space-y-2">
                <p className="ml-auto w-fit max-w-[90%] break-words rounded-2xl rounded-br-md bg-gradient-to-br from-indigo-600 to-violet-600 px-3.5 py-2 text-white shadow-md shadow-indigo-600/20">{pendingQuestion}</p>
                <p className="w-fit animate-pulse rounded-2xl rounded-tl-md border border-slate-100 bg-white px-3.5 py-2 text-slate-500 shadow-sm">Aimian กำลังตอบ…</p>
              </div>
            )}
          </div>
          <form className="flex gap-2 border-t border-slate-100 bg-white p-3" onSubmit={(event) => { event.preventDefault(); ask(draft); }}>
            <input ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={300}
              disabled={isLoading} placeholder={isLoading ? 'กำลังโหลดงาน…' : 'พิมพ์คำถามเกี่ยวกับงาน'}
              aria-label="คำถามเกี่ยวกับงาน"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm outline-none focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100" />
            <button type="submit" disabled={isLoading || !!pendingQuestion || !draft.trim()} aria-label="ส่งคำถาม"
              className="flex w-11 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-violet-500 disabled:opacity-40 disabled:shadow-none">
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      )}
      <button ref={toggleRef} type="button" aria-expanded={open} aria-controls={open ? 'task-assistant' : undefined}
        onClick={() => open ? close() : setOpen(true)}
        title="ผู้ช่วยงาน"
        className="assistant-launcher grid h-12 w-12 place-items-center rounded-full bg-indigo-600 text-white shadow-lg transition-colors hover:bg-indigo-700 aria-expanded:bg-indigo-800">
        {open ? <X size={22}/> : <MessageCircle size={22}/>}
        <span className="sr-only">ผู้ช่วยงาน</span>
      </button>
    </div>
  );
}
