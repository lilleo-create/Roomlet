import {PageHeading} from '@/components/ui';
import {StudioShell} from '@/features/studio/Shell';
import {readProjects} from '@/features/projects/data';
import {ProjectsWorkspace} from '@/features/projects/ProjectsWorkspace';
export default async function Page(){return <StudioShell active="more"><div data-guide="projects-heading"><PageHeading title="Индивидуальные проекты" description="Идеи покупателей, предложения и согласованные условия — до создания заказа."/></div><ProjectsWorkspace staff {...await readProjects(true)}/></StudioShell>;}
