import React from 'react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => {
  return (
    <div className={`px-5 py-10 text-center space-y-2 ${className}`}>
      {icon && (
        <div className="text-ink-muted inline-flex items-center justify-center" aria-hidden="true">
          {icon}
        </div>
      )}
      <div className="text-sm font-semibold text-ink-primary">{title}</div>
      {description && (
        <p className="text-[13px] text-ink-muted leading-relaxed max-w-sm mx-auto">
          {description}
        </p>
      )}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
};
