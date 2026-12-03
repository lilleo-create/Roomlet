'use client';

import {createContext, useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {usePathname, useSearchParams} from 'next/navigation';
import {Button} from '@/components/ui';
import {Compass} from 'lucide-react';
import {saveGuideProgress} from './actions';
import {canUseGuide, guideConfig, guideIds, resolveGuideReplay, visibleGuideSteps, type GuideId, type GuideProgress, type GuideStatus} from './model';
import {Spotlight, findGuideAnchor, topStudioDialog, type GuideStep} from './Spotlight';

export const GuideContext = createContext<{
  allows: (id: GuideId) => boolean;
  start: (id: GuideId, from?: HTMLElement) => void;
  hasSeen: (id: GuideId) => boolean;
  skip: (id: GuideId) => void;
} | null>(null);

type Tour = {id: GuideId; steps: GuideStep[]; source: Element; opener: HTMLElement | null};
const offeredWithoutStorage = new Set<string>();

function wasOffered(key: string) {
  try { return sessionStorage.getItem(key) === '1' || offeredWithoutStorage.has(key); }
  catch { return offeredWithoutStorage.has(key); }
}

function rememberOffer(key: string) {
  offeredWithoutStorage.add(key);
  try { sessionStorage.setItem(key, '1'); } catch { /* Storage can be blocked inside a webview. */ }
}

export function StudioGuides({account, role, permissions, progress: initial, navigation, children}: {
  account: string;
  role: string;
  permissions: string[];
  progress: GuideProgress | null;
  navigation: ReactNode;
  children: ReactNode;
}) {
  const shell = useRef<HTMLDivElement>(null);
  const quietPage = useRef<string>(undefined);
  const pathname = usePathname();
  const search = useSearchParams();
  const urlGuide = search.get('guide');
  const [progress, setProgress] = useState(initial ?? {});
  const [invitation, setInvitation] = useState<{id: GuideId; page: string}>();
  const [welcome, setWelcome] = useState(false);
  const [tour, setTour] = useState<Tour>();
  const [message, setMessage] = useState<{page: string; text: string}>();
  const [failedSave, setFailedSave] = useState<{id: GuideId; status: GuideStatus}>();
  const section = pathname === '/studio/settings' ? search.get('section') ?? '' : '';
  const page = pathname + (section ? ':' + section : '');
  const pageKey = 'roomlet-guide-offered:' + account + ':' + page;

  const allows = useCallback((id: GuideId) => canUseGuide(id, role, permissions), [role, permissions]);
  const makeTour = useCallback((id: GuideId, from?: HTMLElement): Tour | undefined => {
    if (!allows(id) || !shell.current) return;
    const source = id === 'welcome' ? shell.current :
      from?.closest('[data-guide-scope], form, dialog[open]') ?? topStudioDialog() ?? shell.current;
    const steps = visibleGuideSteps(id, anchor => Boolean(findGuideAnchor(source, anchor)));
    if (steps.length < 2) return;
    return {id, source, steps, opener: from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)};
  }, [allows]);

  const start = useCallback((id: GuideId, from?: HTMLElement) => {
    if (tour) return;
    const next = makeTour(id, from);
    if (!next) {
      setMessage({page,text:'Сейчас для этого гайда мало доступных действий. Откройте нужную форму или вернитесь к инструкции в «Помощи».'});
      return;
    }
    quietPage.current = page;
    setMessage(undefined);
    setInvitation(undefined);
    setWelcome(false);
    setTour(next);
  }, [makeTour, page, tour]);

  useEffect(() => {
    if (tour || welcome) return;
    let frame = 0;
    function sync() {
      if (quietPage.current !== page) quietPage.current = undefined;
      const url = new URL(window.location.href);
      if (url.searchParams.has('guide')) {
        const replay = resolveGuideReplay(url.searchParams.get('guide'),role,permissions,id => Boolean(makeTour(id)));
        url.searchParams.delete('guide');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
        if (replay?.ready) {
          start(replay.id);
          return;
        }
        if (replay) setMessage({page,text:'На этой странице пока нет нужного действия. Откройте подходящую карточку или форму. Инструкция доступна в «Помощи».'});
      }
      if (quietPage.current === page || wasOffered(pageKey) || initial === null || topStudioDialog()) return;
      if (!progress.welcome && !wasOffered('roomlet-guide-welcome:' + account) && pathname !== '/studio/help') {
        rememberOffer('roomlet-guide-welcome:' + account);
        quietPage.current = page;
        setWelcome(true);
        return;
      }
      if (pathname === '/studio/help') return;
      const id = guideIds.find(id => id !== 'welcome' && !guideConfig(id).insideForm && !guideConfig(id).inlineHelp && !progress[id] && makeTour(id));
      if (id) {
        rememberOffer(pageKey);
        setInvitation({id, page});
      }
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    }
    const observer = new MutationObserver(schedule);
    if (shell.current) observer.observe(shell.current, {subtree: true, childList: true, attributes: true, attributeFilter: ['open','hidden','data-guide']});
    schedule();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [account, initial, makeTour, page, pageKey, pathname, permissions, progress, role, start, tour, urlGuide, welcome]);

  async function persist(id: GuideId, status: GuideStatus) {
    try {
      const saved = await saveGuideProgress(account, id, status);
      if (saved === 'account-changed') {
        setMessage({page,text:'Аккаунт изменился. Откройте Studio заново, чтобы увидеть прогресс текущего сотрудника.'});
        return;
      }
      if (saved) return;
    } catch { /* The guide remains dismissed for this visit while saving can be retried. */ }
    setFailedSave({id,status});
  }
  function restoreFocus(opener = tour?.opener) {
    requestAnimationFrame(() => {
      if (opener?.isConnected) opener.focus({preventScroll: true});
      else shell.current?.querySelector<HTMLElement>('nav[aria-label="Мастерская"] [aria-current="page"]')?.focus({preventScroll: true});
    });
  }
  function finish(id: GuideId, status: GuideStatus) {
    if (tour || welcome) restoreFocus();
    setTour(undefined);
    setWelcome(false);
    setInvitation(undefined);
    setProgress(previous => ({...previous, [id]: status}));
    void persist(id, status);
  }
  function unavailable() {
    restoreFocus();
    setTour(undefined);
    setMessage({page,text:'Этот шаг больше не доступен. Гайд можно открыть снова, когда нужные действия появятся.'});
  }
  const visibleInvitation = invitation?.page === page ? invitation : undefined;

  return <GuideContext.Provider value={{allows,start,hasSeen: id => Boolean(progress[id]) || initial === null,
    skip: id => { if (!tour && allows(id)) finish(id,'skipped'); }}}>
    <div ref={shell} className="rs-shell">
      {navigation}
      <main className="rs-content">
        {!tour && !welcome && visibleInvitation && <aside className="sg-invitation" aria-label="Подсказка Studio">
          <Compass size={21} strokeWidth={1.6} aria-hidden="true"/>
          <div><strong>{guideConfig(visibleInvitation.id).title}</strong>
            <div className="sg-invitation-actions">
              <button type="button" onClick={event => start(visibleInvitation.id, event.currentTarget)}>Показать подсказку</button>
              <button type="button" onClick={() => finish(visibleInvitation.id, 'skipped')}>Пропустить</button>
            </div>
          </div>
        </aside>}
        {children}
      </main>
    </div>
    {message?.page === page && <div className="sg-notice" role="status">{message.text}<Button variant="quiet" onClick={() => setMessage(undefined)}>Закрыть</Button></div>}
    {failedSave && <div className="sg-notice" role="status">Не удалось сохранить выбор в аккаунте.
      <Button variant="quiet" onClick={() => {setFailedSave(undefined); void persist(failedSave.id,failedSave.status);}}>Повторить</Button>
      <Button variant="quiet" onClick={() => setFailedSave(undefined)}>Закрыть</Button>
    </div>}
    {welcome && <Spotlight title="Добро пожаловать в мастерскую" onSkip={() => finish('welcome','skipped')}
      onStart={() => start('welcome')}/>}
    {tour && <Spotlight title={guideConfig(tour.id).title} steps={tour.steps} source={tour.source}
      onSkip={() => finish(tour.id,'skipped')} onComplete={() => finish(tour.id,'completed')} onUnavailable={unavailable}/>}
  </GuideContext.Provider>;
}
