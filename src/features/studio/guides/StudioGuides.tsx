'use client';

import {createContext, useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {usePathname, useSearchParams} from 'next/navigation';
import {Button} from '@/components/ui';
import {Compass} from 'lucide-react';
import {saveGuideProgress} from './actions';
import {canUseGuide, guideConfig, guideIds, isGuideId, visibleGuideSteps, type GuideId, type GuideProgress, type GuideStatus} from './model';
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

function sessionGuide(key: string): GuideId | undefined {
  try {
    const value = sessionStorage.getItem(key) ?? '';
    if (isGuideId(value)) return value;
  } catch { /* URL replay still works on the current page. */ }
}

function setSessionGuide(key: string, id?: GuideId) {
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch { /* URL replay still works on the current page. */ }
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
  const [message, setMessage] = useState('');
  const [failedSave, setFailedSave] = useState<{id: GuideId; status: GuideStatus}>();
  const section = pathname === '/studio/settings' ? search.get('section') ?? '' : '';
  const page = pathname + (section ? ':' + section : '');
  const pageKey = 'roomlet-guide-offered:' + account + ':' + page;
  const replayKey = 'roomlet-guide-requested:' + account;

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
      setMessage('Сейчас для этого гайда мало доступных действий. Откройте нужную форму или вернитесь к инструкции в «Помощи».');
      return;
    }
    quietPage.current = page;
    if (sessionGuide(replayKey) === id) setSessionGuide(replayKey);
    setMessage('');
    setInvitation(undefined);
    setWelcome(false);
    setTour(next);
  }, [makeTour, page, replayKey, tour]);

  useEffect(() => {
    if (tour || welcome) return;
    let frame = 0;
    let requested = sessionGuide(replayKey);
    const url = new URL(window.location.href);
    const explicit = url.searchParams.get('guide');
    let openImmediately = false;
    if (explicit) {
      url.searchParams.delete('guide');
      window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      if (isGuideId(explicit) && allows(explicit)) {
        requested = explicit;
        openImmediately = true;
        setSessionGuide(replayKey, explicit);
      }
    }

    function sync() {
      if (quietPage.current !== page) quietPage.current = undefined;
      if (openImmediately && requested && makeTour(requested)) {
        start(requested);
        return;
      }
      const requestedGuide = requested;
      if (requestedGuide && !topStudioDialog() && !guideConfig(requestedGuide).insideForm && makeTour(requestedGuide)) {
        setInvitation(previous => previous?.id === requestedGuide && previous.page === page ? previous : {id: requestedGuide, page});
        return;
      }
      const requestPath = requestedGuide && guideConfig(requestedGuide).href.split('?')[0];
      const waitingHere = requestPath && (pathname === requestPath || pathname.startsWith(requestPath + '/') ||
        requestedGuide === 'terms' && pathname === '/studio/projects');
      if (waitingHere || quietPage.current === page || wasOffered(pageKey) || initial === null || topStudioDialog()) return;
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
  }, [account, allows, initial, makeTour, page, pageKey, pathname, progress, replayKey, start, tour, urlGuide, welcome]);

  async function persist(id: GuideId, status: GuideStatus) {
    try {
      if (await saveGuideProgress(id, status)) return;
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
    if (sessionGuide(replayKey) === id) setSessionGuide(replayKey);
    void persist(id, status);
  }
  function unavailable() {
    restoreFocus();
    setTour(undefined);
    setMessage('Этот шаг больше не доступен. Гайд можно открыть снова, когда нужные действия появятся.');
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
    {message && <div className="sg-notice" role="status">{message}<Button variant="quiet" onClick={() => setMessage('')}>Закрыть</Button></div>}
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
