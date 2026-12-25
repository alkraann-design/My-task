import type { Block, Role, Task } from '../domain/types';
import { HOUR, MIN, fmtTime } from '../domain/time';
import { findConflicts } from '../scheduler';
import { blockLabel } from './common';

interface Props {
  blocks: Block[];
  tasks: Task[];
  roles: Role[];
  from: number;
  to: number;
  now?: number;
  hourPx?: number;
  onBlock?: (b: Block) => void;
  highlight?: Set<string>;
  faded?: Set<string>;
}

/** Vertical timeline between `from` and `to` (whole hours). */
export function Timeline({ blocks, tasks, roles, from, to, now, hourPx = 56, onBlock, highlight, faded }: Props) {
  const hours: number[] = [];
  for (let t = from; t < to; t += HOUR) hours.push(t);
  const pxPerMin = hourPx / 60;
  const conflicts = findConflicts(blocks);
  const visible = blocks.filter((b) => b.end > from && b.start < to).sort((a, b) => a.start - b.start);

  return (
    <div className="timeline" style={{ ['--hour' as string]: `${hourPx}px` }}>
      {hours.map((h) => (
        <div className="hour" key={h}>
          <span>{fmtTime(h)}</span>
        </div>
      ))}
      {visible.map((b) => {
        const top = ((Math.max(b.start, from) - from) / MIN) * pxPerMin;
        const height = Math.max(18, ((Math.min(b.end, to) - Math.max(b.start, from)) / MIN) * pxPerMin - 2);
        const role = roles.find((r) => r.id === b.roleId);
        const task = tasks.find((t) => t.id === b.taskId);
        const cls = [
          'blk',
          b.rest && 'rest',
          task?.status === 'done' && 'done',
          conflicts.has(b.id) && 'conflict',
          highlight?.has(b.id) && 'new',
          faded?.has(b.id) && 'gone',
        ]
          .filter(Boolean)
          .join(' ');
        const label = blockLabel(b, tasks);
        return (
          <button
            key={b.id}
            className={cls}
            style={{ top, height, background: role?.color ?? '#64748b' }}
            onClick={() => onBlock?.(b)}
            disabled={!onBlock}
            aria-label={`${label}, ${fmtTime(b.start)} עד ${fmtTime(b.end)}${role ? `, ${role.name}` : ''}${b.locked ? ', נעול' : ''}${conflicts.has(b.id) ? ', בהתנגשות' : ''}`}
          >
            <span className="t">
              {b.locked && '🔒 '}
              {label}
            </span>
            {height > 34 && (
              <span className="s">
                {fmtTime(b.start)}–{fmtTime(b.end)}
                {role && ` · ${role.name}`}
              </span>
            )}
          </button>
        );
      })}
      {now !== undefined && now > from && now < to && <div className="now-line" style={{ top: ((now - from) / MIN) * pxPerMin }} />}
    </div>
  );
}
