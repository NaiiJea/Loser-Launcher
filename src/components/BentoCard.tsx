import type { MouseEventHandler, ReactNode } from 'react';

interface BentoCardProps {
  as?: 'div' | 'section' | 'aside' | 'nav';
  active?: boolean;
  interactive?: boolean;
  className?: string;
  id?: string;
  onClick?: MouseEventHandler<HTMLElement>;
  children: ReactNode;
}

export function BentoCard({
  as = 'div',
  active = false,
  interactive = false,
  className = '',
  id,
  onClick,
  children,
}: BentoCardProps) {
  const Tag = as;
  const classes = [
    'bento-surface',
    active ? 'bento-surface-active' : '',
    interactive ? 'bento-surface-interactive' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Tag id={id} className={classes} onClick={onClick}>
      {children}
    </Tag>
  );
}
