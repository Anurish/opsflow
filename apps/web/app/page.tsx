import type { Metadata } from 'next';
import { Landing } from '../components/landing';

export const metadata: Metadata = {
  title: 'OpsFlow | The workspace for procure-to-pay',
  description: 'Set up the people, departments, and permissions behind purchasing today. Explore the planned OpsFlow procure-to-pay workflow.'
};

export default function Home() {
  return <Landing />;
}
