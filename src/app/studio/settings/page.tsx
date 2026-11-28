import {PageHeading} from '@/components/ui';
import {StudioShell} from '@/features/studio/Shell';
import {readSettings} from '@/features/studio/settings-data';
import {SettingsWorkspace} from '@/features/studio/SettingsWorkspace';
export default async function Settings({searchParams}:{searchParams:Promise<{section?:string;day?:string}>}){
  const [data,params]=await Promise.all([readSettings(),searchParams]);
  return <StudioShell active="settings"><PageHeading title="Настройки"/><SettingsWorkspace data={data} section={params.section} initialDay={params.day}/></StudioShell>;
}
