import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, FileSpreadsheet, Link2, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { Spinner } from '../ui/Loading';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { assignImportedOwners, parseProjectExcel, splitOwnerNames, type ExcelProjectPreview } from '../../services/excelProjectImport';
import { Modal } from '../ui/Modal';
import { readGoogleSheetLinks, saveGoogleSheetLinks, type GoogleSheetLink } from '../../services/googleSheetLinks';

interface ExcelProjectImportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ExcelProjectImportModal({ isOpen, onClose }: ExcelProjectImportModalProps) {
  const { currentUser } = useAuth();
  const { importProjects, users } = useWorkspace();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState('');
  const [links, setLinks] = useState<GoogleSheetLink[]>(readGoogleSheetLinks);
  const [sourceName, setSourceName] = useState('');
  const [preview, setPreview] = useState<ExcelProjectPreview | null>(null);
  const [selectedProjectNames, setSelectedProjectNames] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [ownerAssignments, setOwnerAssignments] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    setFile(null);
    setLinks(readGoogleSheetLinks());
    setSourceName('');
    setPreview(null);
    setSelectedProjectNames(new Set());
    setError(null);
    setOwnerAssignments({});
    setIsReading(false);
    setIsImporting(false);
  }, [isOpen]);

  const showPreview = (parsed: ExcelProjectPreview, name: string) => {
      const assignments: Record<string, string> = {};
      for (const project of parsed.projects) {
        assignImportedOwners(project.tasks, users, currentUser?.id ?? '').forEach((assigned, index) => {
          const ids = [assigned.assigneeId, ...(assigned.collaboratorIds ?? [])];
          splitOwnerNames(project.tasks[index].ownerName).forEach((owner, position) => { assignments[owner] = ids[position] ?? ''; });
        });
      }
      setOwnerAssignments(assignments);
      setPreview(parsed);
      setSourceName(name);
      setSelectedProjectNames(new Set(parsed.projects.map((project) => project.name)));
  };

  const readBuffer = async (buffer: ArrayBuffer, name: string) => {
    setPreview(null);
    setSelectedProjectNames(new Set());
    setError(null);
    setIsReading(true);
    try {
      const parsed = await parseProjectExcel(buffer);
      showPreview(parsed, name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'อ่านไฟล์ Excel ไม่สำเร็จ');
    } finally {
      setIsReading(false);
    }
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    event.target.value = '';
    if (selected) await readBuffer(await selected.arrayBuffer(), selected.name);
  };

  const handleLink = async () => {
    setFile(null);
    setPreview(null);
    setSourceName('');
    setError(null);
    setIsReading(true);
    try {
      if (link.startsWith('https://docs.google.com/spreadsheets/')) localStorage.setItem('taskflow.googleSheetUrl', link);
      const response = await fetch('/api/onedrive-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: link }) });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'ดึงไฟล์ไม่สำเร็จ');
      }
      await readBuffer(await response.arrayBuffer(), link.includes('docs.google.com') ? 'Google Sheets' : 'OneDrive');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ดึงไฟล์ไม่สำเร็จ');
    } finally { setIsReading(false); }
  };

  const changeLinks = (next: GoogleSheetLink[]) => { setLinks(next); saveGoogleSheetLinks(next); };
  const addLink = async () => {
    try {
      const url = new URL(link.trim());
      if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com' || !/^\/spreadsheets\/d\/[\w-]+(?:\/|$)/.test(url.pathname)) throw new Error();
      const match = /^\/spreadsheets\/d\/([\w-]+)/.exec(url.pathname)!;
      const canonical = `https://docs.google.com/spreadsheets/d/${match[1]}/edit`;
      if (links.some((item) => item.url.includes(`/d/${match[1]}/`))) throw new Error('ลิงก์นี้อยู่ในรายการแล้ว');
      setIsReading(true);
      const response = await fetch('/api/onedrive-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: canonical }) });
      if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.error || 'อ่านชื่อชีตไม่สำเร็จ'); }
      const name = response.headers.get('X-Sheet-Name');
      const title = name ? decodeURIComponent(name).replace(/\.xlsx$/i, '') : canonical;
      await response.body?.cancel();
      changeLinks([...links, { url: canonical, selected: true, title }]);
      setLink(''); setError(null);
    } catch (err) { setError(err instanceof Error && err.message ? err.message : 'กรุณาใส่ลิงก์ Google Sheets ที่ถูกต้อง'); }
    finally { setIsReading(false); }
  };

  const handleSelectedLinks = async (sync = false) => {
    const selected = links.filter((item) => item.selected && (!sync || item.synced));
    if (!selected.length) { setError('กรุณาเลือกลิงก์อย่างน้อยหนึ่งรายการ'); return; }
    setFile(null); setPreview(null); setSourceName(''); setError(null); setNotice(null); setIsReading(true);
    try {
      const parsed: ExcelProjectPreview[] = [];
      const titles = new Map<string, string>();
      for (const item of selected) {
        const response = await fetch('/api/onedrive-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: item.url }) });
        if (!response.ok) { const result = await response.json().catch(() => ({})); throw new Error(result.error || 'ดึงไฟล์ไม่สำเร็จ'); }
        const name = response.headers.get('X-Sheet-Name');
        if (name) titles.set(item.url, decodeURIComponent(name).replace(/\.xlsx$/i, ''));
        const preview = await parseProjectExcel(await response.arrayBuffer());
        preview.projects = preview.projects.map((project) => ({ ...project, sourceSheetUrl: item.url }));
        parsed.push(preview);
      }
      changeLinks(links.map((item) => ({ ...item, title: titles.get(item.url) ?? item.title })));
      const projects = parsed.flatMap((item) => item.projects);
      if (new Set(projects.map((project) => project.name.trim().toLocaleLowerCase())).size !== projects.length) throw new Error('พบชื่อโปรเจคซ้ำระหว่างลิงก์ กรุณาเลือกลิงก์ทีละรายการ');
      if (sync) {
        if (!currentUser) throw new Error('กรุณาเข้าสู่ระบบ');
        const result = await importProjects({ projects: projects.map((project) => ({ ...project, tasks: assignImportedOwners(project.tasks, users, currentUser.id) })), supervisorId: currentUser.id, sourceName: 'Google Sheets', syncSheets: true });
        if (!result) throw new Error('อัปเดตข้อมูลไม่สำเร็จ');
        const skipped = result.skippedProjectNames.length ? ` (ข้าม ${result.skippedProjectNames.join(', ')})` : '';
        setNotice(`อัปเดตแล้ว ${result.projectCount} โปรเจกต์ ${result.taskCount} งาน${skipped}`);
        return;
      }
      showPreview({ sheetName: `${selected.length} ลิงก์ Google Sheets`, projects, rowCount: parsed.reduce((sum, item) => sum + item.rowCount, 0) }, 'Google Sheets');
    } catch (err) { setError(err instanceof Error ? err.message : 'ดึงข้อมูลไม่สำเร็จ'); }
    finally { setIsReading(false); }
  };

  const handleImport = async () => {
    if (!currentUser || !sourceName || !preview) return;
    const selectedProjects = preview.projects.filter((project) => selectedProjectNames.has(project.name));
    if (selectedProjects.length === 0) {
      setError('กรุณาเลือกอย่างน้อย 1 โปรเจค');
      return;
    }
    setIsImporting(true);
    const result = await importProjects({
      projects: selectedProjects.map((project) => ({ ...project, tasks: project.tasks.map((task) => ({
        ...task,
        assigneeId: ownerAssignments[splitOwnerNames(task.ownerName)[0]] || currentUser.id,
        collaboratorIds: splitOwnerNames(task.ownerName).slice(1).map((owner) => ownerAssignments[owner] || currentUser.id),
      })) })),
      supervisorId: currentUser.id,
      sourceName,
    });
    setIsImporting(false);
    if (result) {
      const importedSources = new Set(selectedProjects.map((project) => project.sourceSheetUrl).filter(Boolean));
      if (importedSources.size) changeLinks(links.map((item) => importedSources.has(item.url) ? { ...item, synced: true } : item));
      onClose();
    }
  };

  const selectedProjects = preview?.projects.filter((project) => selectedProjectNames.has(project.name)) ?? [];
  const selectedTaskCount = selectedProjects.reduce((total, project) => total + project.tasks.length, 0);
  const ownerNames = [...new Set(selectedProjects.flatMap((project) => project.tasks.flatMap((task) => splitOwnerNames(task.ownerName))))];

  const toggleProject = (projectName: string) => {
    setSelectedProjectNames((current) => {
      const next = new Set(current);
      if (next.has(projectName)) next.delete(projectName);
      else next.add(projectName);
      return next;
    });
    setError(null);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="นำเข้าโปรเจคจาก Excel หรือ Google Sheets"
      subtitle="ใช้คอลัมน์ ประเภท สำหรับชื่อโปรเจค และ Task สำหรับชื่องาน ระบุ Module ให้แต่ละกลุ่มงาน เพราะระบบจะข้ามงานที่ไม่มี Module"
      size="lg"
    >
      <div className="space-y-4 text-xs">
        <div className="surface space-y-5 p-4 sm:p-5">
          <div>
            <div className="flex items-start gap-3">
              <span className="icon-chip bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"><Link2 className="h-5 w-5" /></span>
              <div><h3 className="section-title text-sm">เชื่อมต่อสเปรดชีต</h3><p className="mt-1 text-slate-500">เพิ่มลิงก์ Google Sheets เพื่อเลือกข้อมูลที่ต้องการนำเข้า</p></div>
            </div>
            <label htmlFor="onedrive-link" className="mt-4 block text-xs font-semibold text-slate-700">ลิงก์สเปรดชีต</label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input id="onedrive-link" type="url" value={link} onChange={(event) => setLink(event.target.value)} placeholder="วางลิงก์ Google Sheets ที่นี่" className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" />
              <button type="button" onClick={addLink} disabled={!link.trim() || isReading || isImporting} className="btn-primary py-2.5"><Plus className="h-4 w-4" />เพิ่มลิงก์</button>
            </div>
            <button type="button" onClick={handleLink} disabled={!link.trim() || isReading || isImporting} className="mt-2 font-semibold text-slate-500 underline-offset-2 transition hover:text-indigo-700 hover:underline disabled:opacity-50">ดึงจากลิงก์โดยไม่บันทึก (รองรับ OneDrive)</button>
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2 flex items-center justify-between gap-2"><div><h4 className="text-sm font-bold text-slate-800">รายการที่บันทึกไว้</h4><p className="mt-0.5 text-slate-500">ติ๊กเลือกลิงก์ที่ต้องการนำเข้าและอัปเดต</p></div><span className="rounded-full bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 ring-1 ring-indigo-100">เลือก {links.filter((item) => item.selected).length}/{links.length}</span></div>
            {links.length === 0 && <p className="empty-state py-6 text-xs">ยังไม่มีลิงก์ที่บันทึกไว้</p>}
            <div className="space-y-2">{links.map((item, index) => <div key={item.url} className="flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-sm transition hover:border-indigo-200 hover:shadow-card-hover"><label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"><input type="checkbox" checked={item.selected} onChange={(event) => changeLinks(links.map((entry, i) => i === index ? { ...entry, selected: event.target.checked } : entry))} className="h-4 w-4 shrink-0 accent-indigo-600" /><FileSpreadsheet className="h-5 w-5 shrink-0 text-emerald-600" /><span className="min-w-0"><span className="block truncate font-bold text-slate-800" title={item.url}>{item.title || item.url}</span><span className="mt-0.5 block text-slate-500">{item.synced ? 'เชื่อมต่อสำหรับอัปเดตแล้ว' : 'ยังไม่ได้นำเข้า'}</span></span></label><button type="button" onClick={() => changeLinks(links.filter((_, i) => i !== index))} aria-label={`ลบ ${item.title || item.url}`} className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button></div>)}</div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void handleSelectedLinks(false)} disabled={!links.some((item) => item.selected) || isReading || isImporting} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-600/25 transition hover:from-emerald-400 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"><Upload className="h-4 w-4" />นำเข้ารายการที่เลือก</button><button type="button" onClick={() => void handleSelectedLinks(true)} disabled={!links.some((item) => item.synced && item.selected) || isReading || isImporting} className="btn-secondary py-2.5"><RefreshCw className="h-4 w-4" />อัปเดตทันที</button></div>
            <p className="leading-relaxed text-slate-500">อ่านข้อมูลจากชีตโดยไม่แก้ไขต้นฉบับ ระบบอัปเดตโปรเจคที่เชื่อมต่อให้อัตโนมัติทุกวันเวลา 00:00 การอัปเดตจะทับงาน Milestone และความคิดเห็นเดิมของโปรเจคที่เชื่อมต่อ</p>
          </div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls"
          onChange={handleFile}
          className="hidden"
          aria-label="เลือกไฟล์ Excel"
        />

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={isReading || isImporting}
          className="group flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-indigo-200 bg-gradient-to-br from-indigo-50/70 to-violet-50/50 px-4 py-8 text-indigo-700 transition hover:border-indigo-400 hover:shadow-glow disabled:opacity-60"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white shadow-sm">
            {isReading ? <Spinner /> : <FileSpreadsheet className="h-6 w-6" />}
          </span>
          <span className="font-bold">{isReading ? 'กำลังอ่านไฟล์...' : 'เลือกไฟล์ Excel'}</span>
          <span className="text-[11px] text-indigo-500">รองรับไฟล์ .xlsx และ .xls</span>
        </button>

        {file && <p className="truncate text-slate-500">ไฟล์: {file.name}</p>}

        {notice && !error && (
          <div role="status" className="flex animate-fade-in items-center gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-700 shadow-sm">
            <RefreshCw className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="flex animate-fade-in items-center gap-2.5 rounded-xl border border-rose-200/80 bg-gradient-to-r from-rose-50 to-pink-50/60 px-3.5 py-2.5 text-sm font-medium text-rose-700 shadow-sm">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {preview && (
          <div className="animate-fade-up rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-slate-800">ตัวอย่างข้อมูลจากชีต {preview.sheetName}</p>
                <p className="mt-0.5 text-slate-500">
                  เลือกแล้ว {selectedProjects.length}/{preview.projects.length} โปรเจค และ {selectedTaskCount} งาน
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedProjectNames(new Set(preview.projects.map((project) => project.name)))}
                  className="font-semibold text-indigo-600 hover:underline"
                >
                  เลือกทั้งหมด
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedProjectNames(new Set())}
                  className="font-semibold text-slate-500 hover:underline"
                >
                  ยกเลิกทั้งหมด
                </button>
              </div>
            </div>
            <div className="max-h-56 space-y-2 overflow-y-auto">
              {preview.projects.map((project) => (
                <label
                  key={project.name}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border bg-white px-3.5 py-2.5 transition ${
                    selectedProjectNames.has(project.name)
                      ? 'border-indigo-300 shadow-sm ring-2 ring-indigo-100'
                      : 'border-slate-200 opacity-70 hover:opacity-100'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedProjectNames.has(project.name)}
                    onChange={() => toggleProject(project.name)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
                    aria-label={`เลือกโปรเจค ${project.name}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-3">
                      <span className="font-bold text-slate-700">{project.name}</span>
                      <span className="shrink-0 text-slate-400">{project.tasks.length} งาน</span>
                    </span>
                    <span className="mt-1 block truncate text-[11px] text-slate-500">
                      {project.tasks.map((task) => task.title).filter((title, index, all) => all.indexOf(title) === index).join(', ')}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}

        {preview && ownerNames.length > 0 && (
          <div className="animate-fade-up space-y-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
            <p className="font-bold text-slate-800">จับคู่ Owner จาก Excel</p>
            <p className="text-slate-500">Owner คนแรกเป็นผู้รับผิดชอบหลัก คนที่เหลือเป็นผู้มีส่วนร่วม โดยคั่นชื่อด้วย , ; / หรือขึ้นบรรทัดใหม่ ชื่อที่ไม่พบหรือซ้ำกันกำหนดเป็นผู้นำเข้า โปรดตรวจสอบก่อนนำเข้า</p>
            <div className="max-h-56 space-y-2 overflow-y-auto">
              {ownerNames.map((owner) => {
                const matches = users.filter((user) => user.excelAlias?.trim().toLocaleLowerCase() === owner.toLocaleLowerCase());
                return <label key={owner} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-700">{owner} {matches.length !== 1 && <span className="text-amber-700">({matches.length ? 'ชื่อซ้ำ' : 'ไม่พบชื่อ'})</span>}</span>
                  <select aria-label={`ผู้รับผิดชอบสำหรับ ${owner}`} value={ownerAssignments[owner] ?? currentUser?.id ?? ''} onChange={(event) => setOwnerAssignments((current) => ({ ...current, [owner]: event.target.value }))} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100">
                    {users.map((user) => <option key={user.id} value={user.id}>{user.name}{user.excelAlias ? ` (${user.excelAlias})` : ''}</option>)}
                  </select>
                </label>;
              })}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-5">
          <button type="button" onClick={onClose} className="btn-secondary">
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={handleImport}
            disabled={!preview || selectedProjects.length === 0 || isImporting}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-5 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-600/25 transition hover:from-emerald-400 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isImporting ? <Spinner /> : <Upload className="h-4 w-4" />}
            {isImporting ? 'กำลังนำเข้า...' : 'ยืนยันนำเข้า'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
