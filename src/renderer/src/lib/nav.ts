import { createContext, useContext } from 'react'

export type PageId = 'home' | 'video' | 'clipper' | 'seller' | 'queue' | 'templates' | 'license' | 'settings'

export const NavContext = createContext<(page: PageId) => void>(() => undefined)

export function useNav(): (page: PageId) => void {
  return useContext(NavContext)
}
