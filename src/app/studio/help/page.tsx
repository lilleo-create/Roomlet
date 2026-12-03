import Link from 'next/link';
import {PageHeading} from '@/components/ui';
import {canUseGuide, guideConfig, guideIds} from '@/features/studio/guides/model';
import {paymentConfigured} from '@/lib/payments/service.server';
import {canAccess} from '@/features/studio/permissions';
import {requireStaff} from '@/features/studio/session';
import {StudioShell} from '@/features/studio/Shell';

export default async function StudioHelpPage() {
  const {role, permissions} = await requireStaff();
  const sandboxConfigured = role === 'owner' && paymentConfigured();
  return <StudioShell active="more">
    <PageHeading title="Помощь" description="Найдите короткую инструкцию или откройте подсказку в нужном разделе."/>
    <div className="sg-help">
      {guideIds.filter(id => canUseGuide(id,role,permissions)).filter(id =>
        (id !== 'payment' && id !== 'refund' || sandboxConfigured) &&
        (id !== 'manufacture' || canAccess(role,permissions,'calendar'))).map(id => {
        const guide = guideConfig(id);
        const href = id === 'terms' && !canAccess(role,permissions,'orders') ? '/studio/projects' : guide.href;
        const waitsForAction = guide.insideForm || id === 'first-order';
        const replay = href + (href.includes('?') ? '&' : '?') + 'guide=' + id;
        return <details key={id}>
          <summary>{guide.title}</summary>
          <ol>{guide.instructions.map(instruction => <li key={instruction}>{instruction}</li>)}
            {id === 'integrations' && sandboxConfigured && <li>Для проверки ЮKassa откройте раздел владельца с тестовой оплатой.</li>}
          </ol>
          <div className="sg-help-links">
            <Link className="ui-text-link" href={href}>Открыть раздел</Link>
            <Link className="ui-text-link" href={replay}>{id === 'welcome' ? 'Повторить знакомство' : waitsForAction ? 'К подсказке в разделе' : 'Запустить гайд'}</Link>
          </div>
          {id === 'integrations' && sandboxConfigured && <Link className="ui-text-link" href="/studio/payments/test">Открыть проверку тестовой оплаты</Link>}
        </details>;
      })}
    </div>
  </StudioShell>;
}
