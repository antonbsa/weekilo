import type { ReactNode } from "react"

import { Card } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/** The water card's frame. The glass takes the height the card gets beside the overview; once `tall`, the title and the buttons span the card above and below it. The loaded, loading and error cards all fill it, so none moves what is below when another replaces it. */
export function WaterCardLayout({
  actions,
  className,
  glass,
  ideal,
  pace,
  title,
  total,
}: {
  actions: ReactNode
  className?: string
  glass: ReactNode
  ideal: ReactNode
  pace: ReactNode
  title: ReactNode
  total: ReactNode
}) {
  return (
    <Card
      className={cn(
        "relative grid grid-cols-4 grid-rows-water-card gap-x-3 py-3 tall:grid-cols-water-card tall:gap-y-2 tall:py-4",
        className,
      )}
      data-slot="water-card"
    >
      <div className="relative row-span-3 mt-6 mb-1 min-h-water-glass tall:row-span-1 tall:row-start-2 tall:my-0 tall:min-h-0">
        {glass}
      </div>
      <div className="col-span-3 flex items-baseline justify-between gap-2 tall:col-span-2 tall:row-start-1 tall:pt-1">
        {title}
        {ideal}
      </div>
      <div className="col-span-3 min-w-0 self-center tall:col-span-1">
        {total}
        {pace}
      </div>
      {/* Positioned, so the buttons and their gaps stay above the title's card-wide tap area. */}
      <div className="relative col-span-3 mt-2 flex gap-2 tall:col-span-2 tall:mt-0">
        {actions}
      </div>
    </Card>
  )
}
