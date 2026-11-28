import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { FullPageError, FullPageLoading } from '@/app/pages/FullPageState';
import { authHref, isUnauthorized, useMe } from '@/lib/session';
import { tr } from '@/lib/i18n';
import './private.css';

export function PublishingShell() {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <FullPageLoading />;
  if (me.error) {
    if (isUnauthorized(me.error))
      return (
        <Navigate
          to={authHref('/login', location.pathname + location.search + location.hash)}
          replace
        />
      );
    return <FullPageError error={me.error} onRetry={() => void me.refetch()} />;
  }
  return (
    <div className="au-shell" key={me.data.user.id}>
      <header className="au-top">
        <div className="au-top-inner">
          <Link className="au-identity" to="/publishing">
            {tr('我的稿件')}
          </Link>
          <nav aria-label={tr('出版导航')}>
            <Link to="/press">{tr('期刊与会议')}</Link>
            <Link to="/">{tr('研协首页')}</Link>
          </nav>
          <span className="au-account">{me.data.user.name}</span>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
