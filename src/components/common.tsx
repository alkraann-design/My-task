import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Block, Role, Task } from '../domain/types';
import { fmtDuration, fmtTime, relDay } from '../domain/time';
import { roleById, useStore } from '../store';

export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function Modal({ title, onClose, children, labelledBy }: { title: ReactNode; onClose: () => void; children: ReactNode; labelledBy?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.icon-btn)')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  const id = labelledBy ?? 'modal-title';
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <header>
          <h2 id={id}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="סגירה">✕</button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function RoleDot({ role }: { role?: Role }) {
  return <span className="dot" style={{ background: role?.color ?? 'var(--muted)' }} aria-hidden />;
}

export function RoleChip({ role }: { role?: Role }) {
  if (!role) return <span className="pill">תיבת קליטה</span>;
  return (
    <span className="row" style={{ gap: 4 }}>
      <RoleDot role={role} />
      {role.name}
    </span>
  );
}

export function TaskMeta({ task, now }: { task: Task; now: number }) {
  const roles = useStore((s) => s.roles);
  const tasks = useStore((s) => s.tasks);
  const blocks = useStore((s) => s.blocks);
  const role = roleById(roles, task.roleId);
  const blocked = task.dependsOn.some((id) => tasks.find((t) => t.id === id)?.status === 'open');
  const next = blocks.filter((b) => b.taskId === task.id && b.end > now).sort((a, b) => a.start - b.start)[0];
  const overdue = task.deadline && task.deadline < now && task.status === 'open';
  return (
    <div className="task-meta">
      <RoleChip role={role} />
      <span>· {fmtDuration(task.estMinutes)}</span>
      {task.deadline && (
        <span className={overdue ? 'pill danger' : task.deadline - now < 36 * 3600_000 ? 'pill warn' : ''}>
          דדליין {relDay(task.deadline, now)}
        </span>
      )}
      {task.importance === 3 && <span className="pill warn">חשוב</span>}
      {blocked && <span className="pill">ממתינה למשימה אחרת</span>}
      {next && <span className="pill">📅 {relDay(next.start, now)} {fmtTime(next.start)}</span>}
      {task.postponeCount >= 2 && <span className="pill danger">נדחתה {task.postponeCount} פעמים</span>}
    </div>
  );
}

export function TaskRow({ task, now, onOpen, actions }: { task: Task; now: number; onOpen: () => void; actions?: ReactNode }) {
  const complete = useStore((s) => s.completeTask);
  return (
    <div className="task-row">
      <button className="check" onClick={() => complete(task.id)} aria-label={`סימון "${task.title}" כבוצעה`} title="בוצע">
        ✓
      </button>
      <div className="grow">
        <div className="task-title" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onOpen()}>
          {task.title}
        </div>
        <TaskMeta task={task} now={now} />
      </div>
      {actions}
    </div>
  );
}

export function blockLabel(b: Block, tasks: Task[]): string {
  return b.title ?? tasks.find((t) => t.id === b.taskId)?.title ?? '';
}

export function Toast() {
  const toast = useStore((s) => s.toast);
  const setToast = useStore((s) => s.setToast);
  const undo = useStore((s) => s.undo);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.changeSetId ? 7000 : 3500);
    return () => clearTimeout(t);
  }, [toast, setToast]);
  if (!toast) return null;
  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{toast.text}</span>
      {toast.changeSetId && <button onClick={() => undo(toast.changeSetId!)}>{toast.undoLabel ?? 'ביטול פעולה'}</button>}
    </div>
  );
}

/** datetime-local helpers */
export function toLocalInput(t?: number): string {
  if (!t) return '';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fromLocalInput(s: string): number | undefined {
  if (!s) return undefined;
  const t = new Date(s).getTime();
  return Number.isNaN(t) ? undefined : t;
}
