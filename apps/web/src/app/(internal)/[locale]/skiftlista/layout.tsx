"use client"

import { type ReactNode, useLayoutEffect, useRef } from "react"

// History can restore a resolved proposal without asking the server, even
// after logout. Keep this boundary mounted across Weeks and access notices.
export default function SkiftlistaLayout({
  children,
}: {
  children: ReactNode
}) {
  const content = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = content.current
    if (!element) return

    function conceal() {
      if (!element) return
      element.inert = true
      element.hidden = true
    }

    function restore(event: PopStateEvent) {
      // Run before the router can replay a cached page. A document reload
      // discards client selections and checks the destination with Personal.
      event.stopImmediatePropagation()
      conceal()
      window.location.reload()
    }

    function resume(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload()
    }

    window.addEventListener("popstate", restore, true)
    // Conceal before the browser takes a back/forward cache snapshot.
    window.addEventListener("pagehide", conceal)
    window.addEventListener("pageshow", resume)
    return () => {
      window.removeEventListener("popstate", restore, true)
      window.removeEventListener("pagehide", conceal)
      window.removeEventListener("pageshow", resume)
    }
  }, [])

  return (
    <div ref={content} className="w-full">
      {children}
    </div>
  )
}
