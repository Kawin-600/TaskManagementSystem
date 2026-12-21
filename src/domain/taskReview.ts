import type { Task } from '../types/models';

// Imported and legacy reviews may have no submission event.
export function reviewSender(task: Task) {
  const transition = task.history
    ?.slice()
    .reverse()
    .find((event) => event.changes.includes('status') || event.changes.includes('created'));
  if (transition)
    return transition.status === 'review' ? transition.submittedBy ?? task.assigneeId : task.assigneeId;
  for (let i = task.comments.length - 1; i >= 0; i--) {
    const comment = task.comments[i];
    if (comment.text.startsWith('ส่งกลับแก้ไข')) break;
    if (/^ส่งงานเพื่อตรวจสอบ(?:\n|$)/.test(comment.text)) return comment.userId;
  }
  return task.assigneeId;
}

export function submittedBy(task: Task, userId: string) {
  return task.status === 'review' && reviewSender(task) === userId;
}
