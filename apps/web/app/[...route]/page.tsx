import { notFound, redirect } from 'next/navigation';
import { Application } from '../../components/application';
import { procurementSections, workspacePath, workspaceSections } from '../../components/routes';

const accountRoutes = ['login', 'register', 'verify', 'forgot', 'reset', 'invite'];
type SearchParams = Record<string, string | string[] | undefined>;

export default async function Page({ params, searchParams }: {
  params: Promise<{ route: string[] }>;
  searchParams: Promise<SearchParams>;
}) {
  const { route } = await params;
  const [first, second] = route;
  if (first === 'app' && route.length <= 2 && (!second || workspaceSections.includes(second))) {
    if (second && procurementSections.includes(second)) {
      const query = await searchParams;
      const id = typeof query.id === 'string' && /^[0-9a-f-]{36}$/i.test(query.id) ? query.id : undefined;
      return <Application route={second} id={id} creating={query.new === '1'} />;
    }
    return <Application route={second ?? 'dashboard'} />;
  }
  if (route.length === 1) {
    if (accountRoutes.includes(first)) return <Application route={first} />;
    if (workspaceSections.includes(first)) {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(await searchParams)) {
        for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(name, item);
      }
      redirect(workspacePath(first) + (query.size ? '?' + query : ''));
    }
  }
  notFound();
}
