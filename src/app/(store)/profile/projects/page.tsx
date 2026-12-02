import Link from 'next/link';
import {PageHeading} from '@/components/ui';
import {readProjects} from '@/features/projects/data';
import {ProjectsWorkspace} from '@/features/projects/ProjectsWorkspace';
export default async function Page(){return <section className="store-page store-narrow"><Link className="store-back" href="/profile">← Мой профиль</Link><PageHeading title="Мои проекты" description="Ваши идеи и договорённости с мастерской."/><ProjectsWorkspace {...await readProjects()}/></section>;}
