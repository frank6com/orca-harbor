// Focus-Preserving & IME-Safe DOM Render Controller for Harbor HTML Panel.
// Prevents background `harbor.stateChanged` polling updates from clobbering active typing,
// IME composition, cursor selection ranges (`selectionStart`/`End`), or scroll position.

export interface CapturedFocusSnapshot {
  selector: string | null
  selectionStart: number | null
  selectionEnd: number | null
  scrollY: number
}

function buildElementSelector(el: Element): string | null {
  if (el.id) return `#${CSS.escape(el.id)}`
  const htmlEl = el as HTMLElement
  for (const attr of [
    'data-gate-comment',
    'data-gate-agent',
    'data-group-release',
    'data-group-custom-wf',
    'data-slot-agent',
    'data-slot-model-select',
    'data-slot-effort'
  ]) {
    const val = htmlEl.getAttribute(attr)
    if (val) return `[${attr}="${CSS.escape(val)}"]`
  }
  return null
}

export function isUserActivelyEditingForm(composingNow: boolean): boolean {
  if (composingNow) return true
  const active = document.activeElement
  if (!active) return false
  const tag = active.tagName.toLowerCase()
  return tag === 'input' || tag === 'textarea' || tag === 'select'
}

export function captureFocusAndScroll(): CapturedFocusSnapshot {
  const active = document.activeElement
  const selector = active ? buildElementSelector(active) : null
  let selectionStart: number | null = null
  let selectionEnd: number | null = null

  if (
    active &&
    (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement)
  ) {
    try {
      selectionStart = active.selectionStart
      selectionEnd = active.selectionEnd
    } catch {
      // password or non-selectable input type
    }
  }

  return {
    selector,
    selectionStart,
    selectionEnd,
    scrollY: window.scrollY
  }
}

export function restoreFocusAndScroll(root: ParentNode, snap: CapturedFocusSnapshot): void {
  if (snap.selector) {
    const target = root.querySelector<HTMLElement>(snap.selector)
    if (target) {
      target.focus({ preventScroll: true })
      if (
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        snap.selectionStart !== null &&
        snap.selectionEnd !== null
      ) {
        try {
          target.setSelectionRange(snap.selectionStart, snap.selectionEnd)
        } catch {
          // ignore
        }
      }
    }
  }
}
