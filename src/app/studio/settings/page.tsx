import {StudioShell} from '@/features/studio/Shell';
import {readSettings} from '@/features/studio/settings-data';
import {SettingsWorkspace} from '@/features/studio/SettingsWorkspace';
import {paymentConfigured} from '@/lib/payments/service.server';
export default async function Settings({searchParams}:{searchParams:Promise<{section?:string;day?:string}>}){
  const [data,params]=await Promise.all([readSettings(),searchParams]);
  const sandboxConfigured=params.section==='communications'&&data.workshop.role==='owner'&&paymentConfigured();
  return <StudioShell active="settings"><SettingsWorkspace data={data} section={params.section} initialDay={params.day} sandboxConfigured={sandboxConfigured}/></StudioShell>;
}
