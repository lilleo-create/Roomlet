import {DiscussProject} from '@/features/messages/DiscussProject';
import {CustomPage} from '@/features/store/Custom';
import {isDemoCatalog} from '@/features/store/catalog-data';
import {readPublicSchedule} from '@/features/booking/public-schedule';
import {todayInStudio} from '@/features/booking/calendar';
import {PageHeading} from '@/components/ui';
import {ProjectsWorkspace} from '@/features/projects/ProjectsWorkspace';
import {readProjects} from '@/features/projects/data';
export default async function CustomProject(){
 if(await isDemoCatalog()){const schedule=await readPublicSchedule().catch(()=>null);return <CustomPage workshop={schedule?{timezone:schedule.timezone,today:todayInStudio(new Date(),schedule.timezone)}:null}/>;}
 const projects=await readProjects();
 return <section className="store-page store-narrow"><PageHeading title="Индивидуальный проект" description="Миниатюра по вашему интерьеру, эскизу или фотографии."/><DiscussProject chatBot={projects.chatBot} enabled={projects.enabled}/><ProjectsWorkspace {...projects} formSecondary={!!projects.chatBot}/></section>;
}
