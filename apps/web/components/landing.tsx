import Image from 'next/image';
import Link from 'next/link';
import { ArrowDown, ArrowRight, ArrowUpRight, Building2, ClipboardList, FileCheck2, FileText, Layers3, ListChecks, Menu, PackageCheck, Receipt, ShieldCheck, Users, WalletCards, Workflow } from 'lucide-react';
import { Brand } from './brand';
import { PublicEnhancements } from './public-enhancements';
import './landing.css';

const sections = [
  { name: 'Workspace', href: '#workspace' },
  { name: 'Lifecycle', href: '#lifecycle' },
  { name: 'Teams', href: '#teams' }
];

const stages = [
  { name: 'Purchase request', detail: 'Capture what a team needs and why.', icon: ClipboardList },
  { name: 'Budget check', detail: 'Check available budget before commitment.', icon: WalletCards },
  { name: 'Approvals', detail: 'Route requests through the right reviewers.', icon: ListChecks },
  { name: 'Purchase order', detail: 'Turn an approved request into an order.', icon: FileText },
  { name: 'Goods receipt', detail: 'Record what arrived against the order.', icon: PackageCheck },
  { name: 'Invoice verification', detail: 'Review supplier invoice details.', icon: Receipt },
  { name: 'Three-way match', detail: 'Compare order, receipt, and invoice.', icon: FileCheck2 },
  { name: 'Supplier payment', detail: 'Simulate payment for a matched invoice.', icon: Workflow }
];

const capabilities = [
  { title: 'Organization workspaces', detail: 'Create an organization and switch between workspaces you belong to.', icon: Building2 },
  { title: 'People and departments', detail: 'Invite colleagues, assign departments, and find people in the employee directory.', icon: Users },
  { title: 'Role-based access', detail: 'Assign workspace roles and manage who can administer employees and settings.', icon: ShieldCheck }
];

const teams = [
  { title: 'Workspace administrators', available: 'Build the team directory and manage roles, departments, and invitations.', icon: ShieldCheck },
  { title: 'Procurement teams', available: 'Identify procurement officers and department managers in the workspace.', planned: 'Requests, approvals, and purchase orders.', icon: ClipboardList },
  { title: 'Finance and receiving teams', available: 'Assign finance and warehouse roles to the people responsible.', planned: 'Receiving, invoice matching, and simulated payments.', icon: PackageCheck }
];

function SiteLinks() {
  return sections.map(section => <a key={section.href} href={section.href}>{section.name}</a>);
}

function StartLink() {
  return <Link className="button button-primary marketing-primary" href="/register">Get started <ArrowUpRight size={16} aria-hidden="true" /></Link>;
}

export function Landing() {
  return <div className="marketing">
    <PublicEnhancements />
    <header className="site-header">
      <div className="site-header-inner site-width">
        <Link href="/" className="site-brand" aria-label="OpsFlow home"><Brand /></Link>
        <nav className="site-nav" aria-label="Primary"><SiteLinks /></nav>
        <div className="site-account">
          <Link className="site-sign-in" href="/login">Sign in</Link>
          <div className="desktop-start"><StartLink /></div>
          <details className="site-mobile-menu">
            <summary><Menu size={21} aria-hidden="true" /><span className="sr-only">Site navigation</span></summary>
            <nav aria-label="Mobile navigation"><SiteLinks /><StartLink /></nav>
          </details>
        </div>
      </div>
    </header>
    <main id="main">
      <section className="site-hero site-width" aria-labelledby="site-title">
        <div className="hero-copy">
          <p className="site-kicker"><Layers3 size={15} aria-hidden="true" /> Procure-to-pay platform</p>
          <h1 id="site-title">The workspace behind <span>every purchase.</span></h1>
          <p className="hero-intro">OpsFlow is building a single place for purchase requests, approvals, and supplier payments. Set up your organization, people, and permissions today.</p>
          <div className="hero-actions"><StartLink /><a className="button button-neutral marketing-secondary" href="#lifecycle">Explore the lifecycle <ArrowDown size={15} aria-hidden="true" /></a></div>
        </div>
        <figure className="hero-art">
          <div className="preview-window hero-window">
            <div className="preview-titlebar"><span><span className="preview-indicator" /> Workspace overview</span><small>Demo data</small></div>
            <div className="hero-image">
              <Image src="/previews/workspace-overview.png" alt="OpsFlow workspace showing the organization switcher, people and departments, and workspace roles" width={1440} height={1000} unoptimized preload />
            </div>
          </div>
          <figcaption>Available today <span>Organization workspace</span></figcaption>
        </figure>
      </section>

      <section id="workspace" className="site-section workspace-section">
        <div className="site-width workspace-grid" data-reveal>
          <div className="workspace-copy">
            <p className="site-kicker"><span className="preview-indicator" /> Available today</p>
            <h2>Set up your purchasing team.</h2>
            <p className="section-intro">Give your organization a shared directory and clear access before purchasing workflows arrive.</p>
            <ul className="capability-list">{capabilities.map(({ title, detail, icon: Icon }) => <li key={title}>
              <span className="site-icon"><Icon size={19} aria-hidden="true" /></span><div><h3>{title}</h3><p>{detail}</p></div>
            </li>)}</ul>
          </div>
          <figure className="directory-preview">
            <div className="preview-window">
              <div className="preview-titlebar"><span><span className="preview-indicator" /> Employee directory</span><small>Demo data</small></div>
              <div className="directory-image"><Image src="/previews/employee-directory.png" alt="OpsFlow employee directory with search, role filters, departments, and employee roles" width={820} height={1080} unoptimized /></div>
            </div>
          </figure>
        </div>
      </section>

      <section id="lifecycle" className="site-section lifecycle-section" aria-labelledby="lifecycle-title">
        <div className="site-width" data-reveal>
          <div className="section-heading">
            <div><p className="site-kicker"><Workflow size={16} aria-hidden="true" /> Planned workflow</p><h2 id="lifecycle-title">From request to supplier payment.</h2></div>
            <p className="section-intro">These procurement stages are on the roadmap. The organization workspace is available now.</p>
          </div>
          <ol className="lifecycle-track">{stages.map(({ name, detail, icon: Icon }, index) => <li key={name}>
            <div className="stage-marker"><span className="site-icon"><Icon size={20} aria-hidden="true" /></span><span className="stage-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span></div>
            <h3>{name}</h3><p>{detail}</p>
          </li>)}</ol>
        </div>
      </section>

      <section id="teams" className="site-section teams-section">
        <div className="site-width" data-reveal>
          <div className="section-heading"><div><p className="site-kicker"><Users size={16} aria-hidden="true" /> Teams</p><h2>Give each team a clear role.</h2></div></div>
          <ul className="team-list">{teams.map(({ title, available, planned, icon: Icon }) => <li key={title}>
            <Icon size={23} aria-hidden="true" /><h3>{title}</h3><p>{available}</p>
            {planned && <p className="team-planned"><strong>Planned</strong> {planned}</p>}
          </li>)}</ul>
        </div>
      </section>

      <section className="site-width site-close" aria-labelledby="site-close-title" data-reveal>
        <div><h2 id="site-close-title">Set up your OpsFlow workspace.</h2><p>Create an account, add an organization, and invite your team.</p></div>
        <StartLink />
      </section>
    </main>
    <footer className="site-footer">
      <div className="site-width site-footer-inner">
        <Link href="/" aria-label="OpsFlow home"><Brand /></Link>
        <nav aria-label="Footer"><SiteLinks /><Link href="/login">Sign in <ArrowRight size={14} aria-hidden="true" /></Link></nav>
      </div>
    </footer>
  </div>;
}
