import { query } from "../config/db.js";

// 1. Mark past-due active tasks OVERDUE and emit TASK_OVERDUE (at most once per user/task/day).
export async function markOverdueTasks() {
  const r = await query(
    `WITH updated AS (
       UPDATE care_tasks ct SET task_status='OVERDUE', updated_at=NOW()
       WHERE ct.due_date < CURRENT_DATE AND ct.task_status IN ('PENDING','IN_PROGRESS')
       RETURNING ct.task_id, ct.tree_id, ct.assigned_to, ct.project_id, ct.due_date
     )
     SELECT u.task_id, u.assigned_to, u.due_date, COALESCE(p.organizer_id, p2.organizer_id) AS organizer_id,
            COALESCE(t.tree_code, COALESCE(p.project_name, p2.project_name), 'project task') AS ref
     FROM updated u
     LEFT JOIN trees t ON t.tree_id = u.tree_id
     LEFT JOIN sites s ON s.site_id = t.site_id
     LEFT JOIN projects p ON p.project_id = u.project_id
     LEFT JOIN projects p2 ON p2.project_id = s.project_id`
  );

  let touched = 0;
  for (const row of r.rows) {
    touched++;
    const recipients = [...new Set([row.assigned_to, row.organizer_id].filter(Boolean))];
    for (const uid of recipients) {
      await query(
        `INSERT INTO notifications (user_id,type,title,body,entity_type,entity_id)
         SELECT $1,'TASK_OVERDUE','Maintenance task overdue',$3,'TASK',$2
         WHERE NOT EXISTS (
           SELECT 1 FROM notifications WHERE user_id=$1 AND entity_id=$2 AND type='TASK_OVERDUE' AND created_at::date = CURRENT_DATE
         )`,
        [uid, row.task_id, `Maintenance task for ${row.ref} (due ${row.due_date instanceof Date ? row.due_date.toISOString().slice(0, 10) : String(row.due_date).slice(0, 10)}) is overdue.`]
      );
    }
  }
  return touched;
}

// 2. Maintenance due soon (due today through +2 days): MAINTENANCE_DUE notification (at most once per user/task/day).
export async function notifyMaintenanceDue() {
  const r = await query(
    `SELECT ct.task_id, ct.assigned_to, ct.due_date, p.organizer_id, COALESCE(t.tree_code, p.project_name, 'project task') AS ref
     FROM care_tasks ct
     LEFT JOIN trees t ON t.tree_id = ct.tree_id
     LEFT JOIN sites s ON s.site_id = t.site_id
     LEFT JOIN projects p ON p.project_id = COALESCE(ct.project_id, s.project_id)
     WHERE ct.due_date >= CURRENT_DATE AND ct.due_date <= (CURRENT_DATE + INTERVAL '2 days')::date
       AND ct.task_status IN ('PENDING','IN_PROGRESS')`
  );
  let count = 0;
  for (const row of r.rows) {
    const uid = row.assigned_to || row.organizer_id;
    if (!uid) continue;
    const ins = await query(
      `INSERT INTO notifications (user_id,type,title,body,entity_type,entity_id)
       SELECT $1,'MAINTENANCE_DUE','Maintenance due soon',$3,'TASK',$2
       WHERE NOT EXISTS (
         SELECT 1 FROM notifications WHERE user_id=$1 AND entity_id=$2 AND type='MAINTENANCE_DUE' AND created_at::date = CURRENT_DATE
       )
       RETURNING notification_id`,
      [uid, row.task_id, `A maintenance task for ${row.ref} is due on ${row.due_date instanceof Date ? row.due_date.toISOString().slice(0, 10) : String(row.due_date).slice(0, 10)}.`]
    );
    count += ins.rowCount;
  }
  return count;
}

// 3. Inspection reminders: trees planted >= 7 days ago, alive/needs attention, with no approved inspection in the last
// INSPECTION_REMINDER_DAYS (default 30). One reminder per project organizer, deduplicated to once per 7 days.
export async function sendInspectionReminders() {
  const days = Math.max(1, Number(process.env.INSPECTION_REMINDER_DAYS || 30));
  const projects = await query(
    `SELECT p.project_id, p.project_name, p.organizer_id, COUNT(t.tree_id)::int AS stale_count
     FROM projects p
     JOIN sites s ON s.project_id = p.project_id
     JOIN trees t ON t.site_id = s.site_id
     WHERE p.status <> 'ARCHIVED'
       AND p.organizer_id IS NOT NULL
       AND t.current_status IN ('ALIVE','NEEDS_ATTENTION','NEEDS_INSPECTION')
       AND t.planted_date <= (CURRENT_DATE - INTERVAL '7 days')::date
       AND NOT EXISTS (
         SELECT 1 FROM inspections i
         WHERE i.tree_id = t.tree_id
           AND i.review_status = 'APPROVED'
           AND i.inspection_date >= NOW() - ($1 || ' days')::interval
       )
     GROUP BY p.project_id, p.project_name, p.organizer_id`,
    [String(days)]
  );

  let count = 0;
  for (const row of projects.rows) {
    if (!row.organizer_id) continue;
    const ins = await query(
      `INSERT INTO notifications (user_id,type,title,body,entity_type,entity_id)
       SELECT $1,'INSPECTION_REMINDER','Trees due for inspection',$3,'PROJECT',$2
       WHERE NOT EXISTS (
         SELECT 1 FROM notifications WHERE user_id=$1 AND entity_id=$2 AND type='INSPECTION_REMINDER'
           AND created_at >= NOW() - INTERVAL '7 days'
       )
       RETURNING notification_id`,
      [row.organizer_id, row.project_id, `${row.stale_count} tree(s) in "${row.project_name}" have not had an approved inspection in the last ${days} days. Please schedule an inspection.`]
    );
    count += ins.rowCount;
  }
  return count;
}

export async function runScheduledJobs() {
  const overdueMarked = await markOverdueTasks();
  const dueNotified = await notifyMaintenanceDue();
  const remindersSent = await sendInspectionReminders();
  return { overdueMarked, dueNotified, remindersSent };
}
