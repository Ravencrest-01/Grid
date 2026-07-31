import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
  children: ReactNode
}

const variantStyles = {
  primary: 'text-primary-foreground bg-series-1 hover:brightness-110',
  ghost: 'text-muted-foreground bg-transparent border-border-strong hover:text-foreground hover:bg-surface-sunken',
  danger: 'text-status-critical bg-status-critical-wash hover:text-primary-foreground hover:bg-status-critical',
}

const sizeStyles = {
  sm: 'min-h-8 px-3 text-sm',
  md: 'min-h-10 px-4 text-base',
}

export function Button({
  variant = 'ghost',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex gap-2 items-center justify-center font-medium whitespace-nowrap border border-transparent rounded-md transition-colors duration-fast ease-gs disabled:cursor-not-allowed disabled:opacity-50',
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
}
