import { useEffect, useState } from 'react';
import TaskDrawer from './TaskDrawer';

/** Opens a task from anywhere (e.g. a notification) via the "taskflow:open-task" event. */
const GlobalTaskDrawer = () => {
  const [taskId, setTaskId] = useState(null);
  useEffect(() => {
    const onOpen = (e) => setTaskId(e.detail?.taskId || null);
    window.addEventListener('taskflow:open-task', onOpen);
    return () => window.removeEventListener('taskflow:open-task', onOpen);
  }, []);
  if (!taskId) return null;
  return <TaskDrawer taskId={taskId} onClose={() => setTaskId(null)}
    onChanged={() => window.dispatchEvent(new CustomEvent('taskflow:tasks-changed', { detail: {} }))} />;
};

export default GlobalTaskDrawer;
