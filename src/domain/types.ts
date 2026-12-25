/** All times are epoch milliseconds (local time is used only for display). */
export type Id = string;

export interface Goal {
  id: Id;
  title: string;
}

export interface Role {
  id: Id;
  name: string;
  color: string;
  weeklyHoursBudget: number;
  goals: Goal[];
  archived: boolean;
}

export type TaskStatus = 'open' | 'done' | 'cancelled';
export type Importance = 1 | 2 | 3;
export type Energy = 'low' | 'medium' | 'high';

export interface Task {
  id: Id;
  /** null = still in the inbox, not assigned to a role. */
  roleId: Id | null;
  title: string;
  notes?: string;
  estMinutes: number;
  deadline?: number;
  importance: Importance;
  goalId?: Id;
  context?: string;
  energy?: Energy;
  status: TaskStatus;
  dependsOn: Id[];
  postponeCount: number;
  createdAt: number;
  doneAt?: number;
}

/** A piece of time on the calendar: either a scheduled task or a fixed event. */
export interface Block {
  id: Id;
  roleId: Id | null;
  /** Set when the block is a scheduled task. */
  taskId?: Id;
  /** Title for events that are not tasks (meeting, shift, pickup). */
  title?: string;
  start: number;
  end: number;
  locked: boolean;
  /** When set, the block is a deliberately kept free slot (rest). */
  rest?: boolean;
}

export interface Settings {
  /** Minutes from midnight. */
  dayStart: number;
  dayEnd: number;
  dailyLoadHours: number;
  automation: 'suggest';
  /** Enter focus mode automatically when a role's calendar block starts. */
  autoFocus: boolean;
  onboarded: boolean;
}

export type SuggestionTrigger = 'cancelled' | 'postponed' | 'ended-early' | 'deleted';

export interface SuggestionLog {
  id: Id;
  at: number;
  trigger: SuggestionTrigger;
  windowStart: number;
  windowEnd: number;
  candidateTaskIds: Id[];
  outcome: 'accepted' | 'rest' | 'dismissed' | 'pending';
  chosenTaskIds: Id[];
}

/** One reversible change to the store. Undo applies `before` back. */
export interface ChangeSet {
  id: Id;
  at: number;
  label: string;
  before: { tasks: Task[]; blocks: Block[] };
  /** Ids touched by the change, to restore precisely. */
  taskIds: Id[];
  blockIds: Id[];
  reverted: boolean;
}
