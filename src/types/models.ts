export type UserRole = 'admin' | 'supervisor' | 'executive' | 'staff';
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'completed';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface User {
  id: string;
  name: string;
  excelAlias?: string;
  email: string;
  password?: string;
  passwordHash?: string;
  role: UserRole;
  avatar: string;
  color: string;
}

export interface Project {
  archived?: boolean;
  id: string;
  name: string;
  description: string;
  color: string;
  supervisorId: string;
  memberIds: string[];
  sourceSheetUrl?: string;
  completedSince?: string;
}

export interface TaskComment {
  id: string;
  userId: string;
  text: string;
  createdAt: string;
  image?: string;
}

export interface KanbanPlacement {
  anchorId: string;
  edge: 'before' | 'after';
}

export interface TaskExtras {
  checklist?: { id: string; title: string; done: boolean }[];
  dependsOn?: string[];
  estimate?: number;
  customFields?: { name: string; value: string }[];
  recurrence?: 'none' | 'daily' | 'weekly';
}

export interface Task extends TaskExtras {
  previousOccurrence?: string;
  history?: {
    at: string;
    status: TaskStatus;
    dueDate: string;
    assigneeId: string;
    submittedBy?: string;
    changes: string[];
  }[];
  kanbanOrder?: number;
  id: string;
  projectId: string;
  milestoneId?: string;
  title: string;
  module?: string;
  feature?: string;
  description: string;
  assigneeId: string;
  collaboratorIds?: string[];
  status: TaskStatus;
  priority: TaskPriority;
  startDate: string;
  dueDate: string;
  createdAt: string;
  comments: TaskComment[];
  collaboratorDetails?: Record<string, string>;
  /** The Owner cell as written in the source sheet, kept so people without a TaskFlow account still show. */
  sheetOwner?: string;
}

export interface CreateTaskInput extends TaskExtras {
  status?: TaskStatus;
  projectId: string;
  title: string;
  module?: string;
  feature?: string;
  description: string;
  assigneeId: string;
  collaboratorIds?: string[];
  priority: TaskPriority;
  startDate: string;
  dueDate: string;
}

export interface UpdateTaskInput extends TaskExtras {
  kanbanPlacement?: KanbanPlacement;
  milestoneId?: string | null;
  title?: string;
  module?: string;
  feature?: string;
  description?: string;
  assigneeId?: string;
  collaboratorIds?: string[];
  status?: TaskStatus;
  priority?: TaskPriority;
  startDate?: string;
  dueDate?: string;
}

export interface CreateProjectInput {
  copyFrom?: string;
  name: string;
  description: string;
  color: string;
  supervisorId: string;
  memberIds: string[];
}

export interface UpdateProjectInput {
  archived?: boolean;
  name?: string;
  description?: string;
  color?: string;
  supervisorId?: string;
  memberIds?: string[];
}

export interface ImportProjectTaskInput {
  title: string;
  module?: string;
  ownerName?: string;
  assigneeId?: string;
  collaboratorIds?: string[];
  feature: string;
  description: string;
  status: TaskStatus;
  startDate: string;
  dueDate: string;
}

export interface ImportProjectInput {
  name: string;
  tasks: ImportProjectTaskInput[];
  sourceSheetUrl?: string;
}

export interface ImportProjectsInput {
  projects: ImportProjectInput[];
  supervisorId: string;
  sourceName: string;
  syncSheets?: boolean;
}

export interface ImportProjectsResult {
  projectCount: number;
  taskCount: number;
  skippedProjectNames: string[];
}

export interface CreateUserInput {
  id?: string;
  passwordHash?: string;
  name: string;
  email: string;
  role: UserRole;
  password?: string;
}

export type MilestoneStatus = 'completed' | 'in_progress' | 'delayed' | 'not_started';

export interface Milestone {
  id: string;
  projectId: string;
  title: string;
  ownerId: string;
  startDate: string;
  endDate: string;
  progress: number;
  /** 1-based phase within the project; several milestones may share one. Null means unassigned. */
  phase: number | null;
  createdAt: string;
}

export interface CreateMilestoneInput {
  projectId: string;
  title: string;
  ownerId: string;
  startDate: string;
  endDate: string;
  progress: number;
  /** Omit to open a new last phase. */
  phase?: number | null;
}

export interface UpdateMilestoneInput {
  title?: string;
  ownerId?: string;
  startDate?: string;
  endDate?: string;
  progress?: number;
  phase?: number | null;
}
