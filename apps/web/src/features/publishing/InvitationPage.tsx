import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { Link } from './embed';
import { useNavigate } from './publishing-href';
import type { PublishingSubmission } from '@srh/shared';
import { Button } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session';
import { tr } from '@/lib/i18n';
import { authorManuscriptHref } from './author-venues';

export function InvitationPage() {
  const { token = '' } = useParams(),
    nav = useNavigate(),
    qc = useQueryClient();
  const me = useMe();
  const accept = useMutation({
    mutationFn: () =>
      api.post<PublishingSubmission>(
        `/publishing/invitations/${encodeURIComponent(token)}/accept`,
        {},
      ),
    onSuccess: (s) => {
      void qc.invalidateQueries({ queryKey: ['publishing', 'list'] });
      nav(authorManuscriptHref(s), { replace: true });
    },
  });
  return (
    <main className="au-page au-invitation">
      <section className="au-letter">
        <h1>{tr('合著邀请')}</h1>

        <p className="pub-note">
          {tr('当前账号')} · {me.data?.user.email}
        </p>
        {accept.error && <p role="alert">{accept.error.message}</p>}
        <div className="pub-actions">
          <Button variant="primary" loading={accept.isPending} onClick={() => accept.mutate()}>
            {tr('接受合著邀请')}
          </Button>
          <Link className="pub-link" to="/publishing">
            {tr('返回我的稿件')}
          </Link>
        </div>
      </section>
    </main>
  );
}
