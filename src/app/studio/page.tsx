import {PageHeading} from '@/components/ui';
import {StudioShell} from '@/features/studio/Shell';
import {TodayWorkspace} from '@/features/studio/TodayWorkspace';
import {todayOverview} from '@/features/studio/today-data';
export default async function TodayPage(){return <StudioShell active="today"><PageHeading title="Сегодня" description="Дела мастерской на сегодня и заказы, которым нужно ваше внимание."/><TodayWorkspace initial={await todayOverview()}/></StudioShell>;}
