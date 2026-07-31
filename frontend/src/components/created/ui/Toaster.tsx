import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import type { Theme } from "@/lib/theme"

export interface ToasterPropsExt extends ToasterProps {
  theme?: Theme;
}

const Toaster = ({ theme = "light", ...props }: ToasterPropsExt) => {
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--gs-surface-raised)",
          "--normal-text": "var(--gs-text-primary)",
          "--normal-border": "var(--gs-border)",
          "--border-radius": "var(--gs-radius-md)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
