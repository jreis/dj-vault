import { useCallback, useEffect, useRef } from "react"

/**
 * Write an element's border-box height to a CSS variable on <html>.
 * The variable is removed when the node unmounts, so sticky offsets that
 * add it up fall back to zero.
 */
export function useCssHeight(name: `--${string}`) {
  const observer = useRef<ResizeObserver | null>(null)

  const ref = useCallback(
    (node: HTMLElement | null) => {
      observer.current?.disconnect()
      observer.current = null
      if (!node) {
        document.documentElement.style.removeProperty(name)
        return
      }
      const apply = () => {
        document.documentElement.style.setProperty(
          name,
          `${node.getBoundingClientRect().height}px`,
        )
      }
      apply()
      const next = new ResizeObserver(apply)
      next.observe(node)
      observer.current = next
    },
    [name],
  )

  useEffect(
    () => () => {
      observer.current?.disconnect()
      document.documentElement.style.removeProperty(name)
    },
    [name],
  )

  return ref
}
