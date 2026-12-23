import type { ReactNode } from 'react';

interface BentoCardProps {
  as?: 'div' | 'section';
  className?: string;
  children: ReactNode;
}

export function BentoCard({
  as = 'div',
  className = '',
  children,
}: BentoCardProps) {
  const Tag = as;
  return (
    <Tag className={className ? `bento-surface ${className}` : 'bento-surface'}>
      {children}
    </Tag>
  );
}
