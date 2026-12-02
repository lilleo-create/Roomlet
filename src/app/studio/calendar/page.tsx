import {calendarPeople} from "@/features/production/data";
import {requirePermission} from "@/features/studio/session";
import {todayInStudio} from "@/features/booking/calendar";
import {StudioCalendar} from "@/features/studio/StudioCalendar";
import {readWorkshop} from "@/features/studio/workshop";
import {StudioShell} from "@/features/studio/Shell";
export default async function CalendarPage() {
  const {user}=await requirePermission("calendar");
  const workshop=await readWorkshop();
  return <StudioShell active="calendar"><StudioCalendar initialMaker={user.id} today={todayInStudio(new Date(),workshop.timezone)} workshop={workshop} people={await calendarPeople()}/></StudioShell>;
}
