import { cn } from '@/lib/cn'

export interface SpinnerProps {
  size?: 'sm' | 'md'
  label?: string
}

const sizeStyles = {
  sm: 'w-3.5 h-3.5',
  md: 'w-5 h-5',
}

export function Spinner({ size = 'md', label = 'Loading' }: SpinnerProps) {
  return (
    <span 
      className={cn(
        'inline-block border-2 border-border-strong border-t-series-1 rounded-full animate-spin',
        sizeStyles[size]
      )} 
      role="status"
    >
      <span className="sr-only">{label}</span>
    </span>
  )
}
