import React from 'react';

export interface SectionHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  as?: 'h1' | 'h2' | 'h3';
  size?: 'page' | 'section';
  className?: string;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  badge,
  actions,
  as = 'h2',
  size = 'section',
  className = '',
}) => {
  const Tag = as;
  const titleClass =
    size === 'page'
      ? 'text-xl font-semibold text-ink-primary leading-snug'
      : 'text-base font-semibold text-ink-primary leading-snug';

  return (
    <div className={`flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 ${className}`}>
      <div className="min-w-0 space-y-0.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Tag className={titleClass}>{title}</Tag>
          {badge}
        </div>
        {subtitle && (
          <p className="text-[13px] text-ink-muted leading-relaxed">{subtitle}</p>
        )}
      </div>

      {actions && (
        <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>
      )}
    </div>
  );
};
