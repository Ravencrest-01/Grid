import {
  Select as ShadSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/imported/shadcn/ui/select'

export interface SelectOption<T extends string | number> {
  value: T
  label: string
}

export interface SelectProps<T extends string | number> {
  value: T | null
  options: SelectOption<T>[]
  onChange: (value: T) => void
  label?: string
  placeholder?: string
  disabled?: boolean
}

/**
 * Dropdown over Radix Select.
 *
 * Replaces the raw `<select>` in the cost panel. A native select cannot be
 * styled consistently across platforms — on Windows and Linux the popup ignores
 * page CSS entirely, so it rendered as a system widget in the middle of a themed
 * dashboard and stayed light while the rest of the page went dark.
 *
 * Values round-trip as strings through the DOM, so the original type is restored
 * from `options` on the way out and the caller keeps its numeric ids.
 */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  label,
  placeholder = 'Select…',
  disabled,
}: SelectProps<T>) {
  return (
    <div className="flex flex-col gap-2 w-full min-w-0">
      {label && <span className="text-sm font-medium text-secondary-foreground">{label}</span>}
      <ShadSelect
        value={value === null ? undefined : String(value)}
        disabled={disabled}
        onValueChange={(next) => {
          const match = options.find((o) => String(o.value) === next)
          if (match) onChange(match.value)
        }}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={String(o.value)} value={String(o.value)}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </ShadSelect>
    </div>
  )
}
