'use client';

import {useContext} from 'react';
import {CircleHelp} from 'lucide-react';
import {GuideContext} from './StudioGuides';
import type {GuideId} from './model';

export function GuideHelpButton({guide, label = 'Подсказка'}: {guide: GuideId; label?: string}) {
  const controls = useContext(GuideContext);
  if (!controls?.allows(guide)) return null;
  const seen = controls.hasSeen(guide);
  return <div className="sg-form-help">
    <button className="sg-help-button" type="button" onClick={event => controls.start(guide, event.currentTarget)}>
      <CircleHelp size={17} aria-hidden="true"/>{seen ? label : 'Показать подсказку'}
    </button>
    {!seen && <button className="sg-help-button" type="button" onClick={() => controls.skip(guide)}>Пропустить подсказку</button>}
  </div>;
}
