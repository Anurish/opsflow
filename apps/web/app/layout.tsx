import type { Metadata } from 'next';
import { GeistSans } from 'geist/font/sans';
import './globals.css';

export const metadata: Metadata = {
  title: 'OpsFlow | Workspace',
  description: 'Manage your OpsFlow organization, people, and access.'
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.theme=localStorage.getItem('opsflow-theme')||'system'}catch{}" }} /></head>
    <body className={GeistSans.className}><a className="skip-link" href="#main">Skip to content</a>{children}</body>
  </html>;
}
