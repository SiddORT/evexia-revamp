import { useRef } from 'react';
import { Link } from 'wouter';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronRight, MoreHorizontal } from 'lucide-react';
import { useAdminPreferences } from './adminPreferences.js';
import './rowActions.css';

// Descriptors are explicit: callers resolve permission/status visibility before
// passing them here. A document submenu is one rendered control, not N choices.
export function inlineRowAction(action) {
  if (!action) return null;
  if (action.inline) return action.inline;
  const { key, label, ariaLabel, icon: Icon, href, state, onSelect, disabled, className, testId, title, inlineText, inlineIconSize = 16, ref } = action;
  const content = <><Icon size={inlineIconSize} aria-hidden="true" />{inlineText}</>;
  const accessibleLabel = ariaLabel || label;
  const props = { className: className || 'admin-icon-button', 'aria-label': accessibleLabel, title: title || accessibleLabel, 'data-testid': testId, ref };
  return href
    ? <Link key={key || label} {...props} href={href} state={state}>{content}</Link>
    : <button key={key || label} {...props} type="button" disabled={disabled} onClick={onSelect}>{content}</button>;
}

export default function RowActions({ actions, recordLabel, className = 'admin-table__actions', disabled = false, inlineIconSize = 16, alwaysDropdown = false }) {
  const { theme, appearance } = useAdminPreferences();
  const trigger = useRef(null), pending = useRef(null);
  const visible = actions.filter(Boolean);
  if (!visible.length || (!alwaysDropdown && visible.length <= 3)) return <div className={className}>{visible.map(action => inlineRowAction({ inlineIconSize, ...action, disabled: disabled || action.disabled }))}</div>;
  const menuProps = {
    className: 'admin-dropdown__menu row-actions__menu',
    'data-admin-theme': theme, 'data-admin-appearance': appearance,
    sideOffset: 6, collisionPadding: 12,
  };
  function item(action) {
    const Icon = action.icon;
    const text = action.menuLabel || action.label;
    const content = <><Icon size={16} aria-hidden="true" /><span>{text}</span></>;
    if (action.items) return <DropdownMenu.Sub key={action.key || action.label}>
      <DropdownMenu.SubTrigger className="admin-dropdown__item" disabled={disabled || action.disabled} textValue={text} title={action.menuTitle}>{content}<ChevronRight size={14} aria-hidden="true" /></DropdownMenu.SubTrigger>
      <DropdownMenu.Portal><DropdownMenu.SubContent {...menuProps}>{action.items.map(item)}</DropdownMenu.SubContent></DropdownMenu.Portal>
    </DropdownMenu.Sub>;
    return <DropdownMenu.Item key={action.key || action.label} asChild={Boolean(action.href)}
      className="admin-dropdown__item" disabled={disabled || action.disabled} textValue={text}
      title={action.menuTitle}
      data-testid={action.testId}
      onSelect={action.href ? undefined : () => { pending.current = action; }}>
      {action.href ? <Link href={action.href} state={action.state}>{content}</Link> : content}
    </DropdownMenu.Item>;
  }
  return <div className={className}><DropdownMenu.Root>
    <DropdownMenu.Trigger asChild><button type="button" ref={trigger} className="admin-button admin-button--secondary row-actions__trigger row-actions__trigger--icon-only"
      disabled={disabled} aria-label={`Actions for ${recordLabel}`}><MoreHorizontal size={16} aria-hidden="true" /></button></DropdownMenu.Trigger>
    <DropdownMenu.Portal><DropdownMenu.Content {...menuProps} align="end" aria-label={`Actions for ${recordLabel}`}
      onCloseAutoFocus={(event) => {
        const action = pending.current;
        pending.current = null;
        if (!action || !trigger.current?.isConnected || trigger.current.disabled) return;
        // Close the menu's focus scope before mounting a dialog. Existing
        // handlers receive the persistent row trigger, never a removed item.
        event.preventDefault();
        trigger.current?.focus();
        action.onSelect?.({ currentTarget: trigger.current }, trigger);
      }}>{visible.map(item)}</DropdownMenu.Content></DropdownMenu.Portal>
  </DropdownMenu.Root></div>;
}
