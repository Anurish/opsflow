import { notFound } from 'next/navigation';
import { Application } from '../../components/application';

const routes = ['login', 'register', 'verify', 'forgot', 'reset', 'invite', 'onboarding', 'employees', 'departments', 'invitations', 'roles', 'profile', 'settings'];
export default async function Page({ params }: { params: Promise<{ route?: string[] }> }) {
  const { route = [] } = await params;
  if (route.length > 1 || (route[0] && !routes.includes(route[0]))) notFound();
  return <Application route={route[0] ?? 'dashboard'} />;
}
