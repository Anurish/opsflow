import { notFound, redirect } from 'next/navigation';
import { Application } from '../../components/application';
import { payablesSections, procurementSections, purchasingSections, workspacePath, workspaceSections } from '../../components/routes';

const accountRoutes = ['login', 'register', 'verify', 'forgot', 'reset', 'invite'];
type SearchParams = Record<string, string | string[] | undefined>;
const uuidParam = (value: SearchParams[string]) => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : undefined;

export default async function Page({ params, searchParams }: {
  params: Promise<{ route: string[] }>;
  searchParams: Promise<SearchParams>;
}) {
  const { route } = await params;
  const [first, second] = route;
  if (first === 'app' && route.length <= 2 && (!second || workspaceSections.includes(second))) {
    if (second && payablesSections.includes(second)) {
      const query = await searchParams;
      return <Application route={second} id={uuidParam(query.id)} creating={query.new === '1'} overdue={query.overdue === '1'} />;
    }
    if (second && purchasingSections.includes(second)) {
      const query = await searchParams;
      return <Application route={second} id={uuidParam(query.id)} creating={query.new === '1'} purchasingQuery={{
        supplierId: uuidParam(query.supplier), warehouseId: uuidParam(query.warehouse), itemId: uuidParam(query.item), low: query.low === '1'
      }} />;
    }
    if (second && procurementSections.includes(second)) {
      const query = await searchParams;
      const id = uuidParam(query.id);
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
