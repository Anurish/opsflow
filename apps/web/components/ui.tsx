'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { ArrowUpDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { allRoles, initials, roleInfo, type Role } from './data';

// Application variants of the shadcn button and Radix dialog primitives.
const buttonVariants = cva('button', {
  variants: {
    variant: { neutral: 'button-neutral', primary: 'button-primary', ghost: 'button-ghost', danger: 'button-danger' }
  },
  defaultVariants: { variant: 'neutral' }
});

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { asChild?: boolean }>(
  function Button({ className, variant, type = 'button', asChild, ...props }, ref) {
    const Component = asChild ? Slot : 'button';
    return <Component ref={ref} className={buttonVariants({ variant, className })} type={asChild ? undefined : type} {...props} />;
  }
);
export function Brand() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M3.5 8 12 3.5 20.5 8 12 12.5 3.5 8Z" fill="currentColor"/><path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round"/></svg></span><strong>OpsFlow</strong></span>;
}
export function Avatar({ name, square = false }: { name: string; square?: boolean }) {
  return <span className={'avatar' + (square ? ' avatar-square' : '')} aria-hidden="true">{initials(name)}</span>;
}
export function RoleTags({ roles }: { roles: Role[] }) {
  return <span className="role-tags">{roles.map(role => <span className="role-tag" key={role}>{roleInfo[role][0]}</span>)}</span>;
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function ErrorBox({ message }: { message?: string }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}
export function Empty({ title, detail }: { title: string; detail: string }) {
  return <div className="empty"><span className="empty-icon"><Search size={17} aria-hidden="true" /></span><strong>{title}</strong><p>{detail}</p></div>;
}
export function Skeleton() {
  return <div className="skeleton-group" role="status" aria-label="Loading">{Array.from({ length: 4 }, (_, index) => <div key={index} />)}</div>;
}
export function Modal({ title, detail, children, onClose, side = false }: { title: string; detail: string; children: ReactNode; onClose: () => void; side?: boolean }) {
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay" /><Dialog.Content className={'dialog ' + (side ? 'side-dialog' : '')} onCloseAutoFocus={event => {
      const trigger = document.querySelector<HTMLElement>('[data-dialog-trigger=true]');
      if (trigger) { event.preventDefault(); trigger.focus(); trigger.removeAttribute('data-dialog-trigger'); }
    }}>
      <div className="dialog-head"><Dialog.Title>{title}</Dialog.Title><Dialog.Close asChild><Button variant="ghost" className="icon-button" aria-label="Close dialog"><X size={18} /></Button></Dialog.Close></div>
      <Dialog.Description className="muted">{detail}</Dialog.Description>
      {children}
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
export function markDialogTrigger(element: HTMLElement) {
  document.querySelector('[data-dialog-trigger=true]')?.removeAttribute('data-dialog-trigger');
  element.setAttribute('data-dialog-trigger', 'true');
}
export function SortHeading({ label, order, onSort }: { label: string; order: string; onSort: () => void }) {
  return <th scope="col" aria-sort={order === 'asc' ? 'ascending' : 'descending'}><button type="button" className="sort-button" onClick={onSort}>{label}<ArrowUpDown size={13} aria-hidden="true" /></button></th>;
}
export function Pagination({ page, total, limit, change }: { page: number; total: number; limit: number; change: (page: number) => void }) {
  const from = total ? (page - 1) * limit + 1 : 0;
  return <div className="pagination"><span>{from}–{Math.min(page * limit, total)} of {total}</span><div>
    <Button className="icon-button" onClick={() => change(page - 1)} disabled={page <= 1} aria-label="Previous page"><ChevronLeft size={16} /></Button>
    <Button className="icon-button" onClick={() => change(page + 1)} disabled={page * limit >= total} aria-label="Next page"><ChevronRight size={16} /></Button>
  </div></div>;
}
export function RoleField({ selected, change, owner }: { selected: Role[]; change: (roles: Role[]) => void; owner: boolean }) {
  return <fieldset className="role-field"><legend>Roles</legend>{allRoles.filter(role => role !== 'OWNER' && (owner || role !== 'ADMIN')).map(role =>
    <label key={role}><input type="checkbox" checked={selected.includes(role)} onChange={event => change(event.target.checked ? [...selected, role] : selected.filter(value => value !== role))} />{roleInfo[role][0]}</label>)}</fieldset>;
}
