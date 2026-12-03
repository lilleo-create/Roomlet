import Link from 'next/link';
import {PageHeading} from '@/components/ui';
import {readProjects} from '@/features/projects/data';
import {ProjectsWorkspace} from '@/features/projects/ProjectsWorkspace';
export default async function Page({searchParams}:{searchParams:Promise<{project?:string;terms?:string}>}){const query=await searchParams;return <section className="store-page store-narrow"><Link className="store-back" href="/profile">← Мой профиль</Link><PageHeading title="Мои проекты" description="Ваши идеи и договорённости с мастерской."/><ProjectsWorkspace {...await readProjects(false,query.project)} changesFor={query.terms==="changes"?query.project:undefined}/></section>;}
