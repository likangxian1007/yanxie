import { useEffect } from 'react';
import { useNavigate } from 'react-router';

/** /usage：每次 request 变化跳一次课题用量页（只在路由里挂载） */
export function UsageRedirect({ projectId, request }: { projectId: string; request: number }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(`/p/${encodeURIComponent(projectId)}/usage`);
  }, [navigate, projectId, request]);
  return null;
}
