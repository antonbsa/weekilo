import { Outlet } from "react-router"

import { Sidebar } from "@/components/shell/sidebar"
import { useIsWideScreen } from "@/hooks/use-is-wide-screen"
import { scrollDocumentToTop } from "@/lib/scroll"
import { cn } from "@/lib/utils"

/** The frame of a page that is a long form: the phone's column, or the sidebar and a wide column from 1024px. The document scrolls in both. */
export function FormPageLayout() {
  const isWide = useIsWideScreen()

  return (
    <div className={cn(isWide && "flex items-start")}>
      {isWide ? (
        <div className="sticky top-0 flex h-screen-below-strip flex-none">
          <Sidebar onActiveItemClick={scrollDocumentToTop} />
        </div>
      ) : null}
      {/* The sidebar sits beside this so crossing the width limit keeps the screen mounted, with its unsaved edits. */}
      <div
        className={cn(
          "relative min-h-screen-below-strip bg-background text-foreground",
          isWide
            ? "ml-4 max-w-content min-w-0 flex-1"
            : "mx-auto w-full max-w-form",
        )}
      >
        <Outlet />
      </div>
    </div>
  )
}
