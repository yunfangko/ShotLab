import { Children, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

type Props = { className: string; label: string; active: string | number; children: ReactNode }

export function SwipeRow({ className, label, active, children }: Props) {
  const row = useRef<HTMLDivElement>(null)
  const count = Children.count(children)
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null)
  const [edges, setEdges] = useState({ left: false, right: false })
  useLayoutEffect(() => {
    const el = row.current!
    function measure() {
      const overflow = el.scrollWidth > el.parentElement!.clientWidth + 1
      const left = overflow && el.scrollLeft > 1
      const right = overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 1
      setEdges((old) => (old.left === left && old.right === right ? old : { left, right }))
    }
    function reveal() {
      const button = el.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (button) {
        const bounds = el.getBoundingClientRect()
        const item = button.getBoundingClientRect()
        if (item.left < bounds.left || item.right > bounds.right)
          el.scrollLeft += item.left - bounds.left - (bounds.width - item.width) / 2
      }
      measure()
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    el.addEventListener('scroll', measure)
    reveal()
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [active, count])

  function slide(direction: number) {
    const el = row.current!
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: 'smooth' })
  }
  const overflow = edges.left || edges.right
  return (
    <div className={'swipeRow ' + className + 'Row'} role="group" aria-label={label}>
      {overflow && (
        <button
          className="slide"
          aria-label={label + '向左捲動'}
          disabled={!edges.left}
          onClick={() => slide(-1)}
        >
          <ChevronLeft />
        </button>
      )}
      <div
        className={className + ' swipeTrack'}
        ref={row}
        onPointerDown={(e) => {
          drag.current =
            overflow && e.pointerType === 'mouse' && e.button === 0
              ? { x: e.clientX, left: e.currentTarget.scrollLeft, moved: false }
              : null
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || !(e.buttons & 1)) return
          const dx = e.clientX - d.x
          if (!d.moved && Math.abs(dx) < 6) return
          d.moved = true
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.scrollLeft = d.left - dx
        }}
        onClickCapture={(e) => {
          if (drag.current?.moved && e.detail) e.stopPropagation()
          drag.current = null
        }}
      >
        {children}
      </div>
      {overflow && (
        <button
          className="slide"
          aria-label={label + '向右捲動'}
          disabled={!edges.right}
          onClick={() => slide(1)}
        >
          <ChevronRight />
        </button>
      )}
    </div>
  )
}
