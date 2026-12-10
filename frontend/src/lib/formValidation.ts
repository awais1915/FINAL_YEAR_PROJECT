/**
 * Field-level validation feedback for every form in the app (alpha-testing fix F-01).
 *
 * The forms already describe their rules with HTML attributes (required, type="email", minLength, maxLength, min,
 * max, pattern). The browser blocks submission when one of them fails, but it only showed a small native tooltip on
 * the first bad field and accepted text made only of spaces. This module:
 *  - treats text that is only spaces as empty, and checks minLength against the trimmed text;
 *  - shows a clear message under the field and a red outline as soon as the user leaves a bad field (blur),
 *    and on every field when a submit is attempted;
 *  - removes the message as soon as the value becomes valid;
 *  - keeps all other entered values (nothing is reset), and the submit handler never runs while a field is invalid.
 * A form can opt out with `noValidate` (it then validates itself).
 */

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

const MSG_CLASS = 'field-error-msg'
const messages = new WeakMap<Field, HTMLElement>()
const touched = new WeakSet<Field>()

function isField(el: EventTarget | null): el is Field {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
}

function participates(el: Field): boolean {
  if (el.disabled || (el as HTMLInputElement).readOnly) return false
  if (el instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'reset', 'image'].includes(el.type)) return false
  const form = el.form
  return !!form && !form.noValidate
}

function label(el: Field): string {
  const own = el.getAttribute('data-label') || el.getAttribute('aria-label')
  if (own) return own
  const lab = el.closest('label')?.childNodes[0]?.textContent || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent) || ''
  return lab.replace(/\*/g, '').trim()
}

/** Custom rules the browser does not apply on its own. */
function applyCustomRules(el: Field) {
  if (el instanceof HTMLSelectElement) return
  if (el instanceof HTMLInputElement && !['text', 'email', 'search', 'tel', 'url', 'password', ''].includes(el.type)) return
  let msg = ''
  const raw = el.value
  const trimmed = el instanceof HTMLInputElement && el.type === 'password' ? raw : raw.trim()
  if (el.required && raw.length > 0 && trimmed.length === 0) msg = 'This field cannot be only spaces.'
  else if (el.minLength > 0 && raw.length > 0 && trimmed.length < el.minLength) msg = `Enter at least ${el.minLength} characters.`
  el.setCustomValidity(msg)
}

function messageFor(el: Field): string {
  const v = el.validity
  const custom = el.getAttribute('data-error')
  if (v.customError) return el.validationMessage
  if (v.valueMissing) {
    if (el instanceof HTMLSelectElement) return 'Please choose an option.'
    const name = label(el)
    return name ? `${name} is required.` : 'This field is required.'
  }
  if (v.typeMismatch) {
    if ((el as HTMLInputElement).type === 'email') return 'Enter a valid email address (for example name@example.com).'
    if ((el as HTMLInputElement).type === 'url') return 'Enter a valid web address starting with https://'
    return custom || 'Enter a valid value.'
  }
  if (v.patternMismatch) return custom || (el as HTMLInputElement).title || 'The value is not in the expected format.'
  if (v.tooShort) return `Enter at least ${el instanceof HTMLSelectElement ? 0 : el.minLength} characters.`
  if (v.tooLong) return `Enter at most ${el instanceof HTMLSelectElement ? 0 : el.maxLength} characters.`
  if (v.rangeUnderflow) return custom || `The value must be ${(el as HTMLInputElement).min} or more.`
  if (v.rangeOverflow) return custom || `The value must be ${(el as HTMLInputElement).max} or less.`
  if (v.stepMismatch) return custom || 'Enter a whole number.'
  if (v.badInput) return custom || 'Enter a number.'
  return el.validationMessage || 'This value is not valid.'
}

function anchorOf(el: Field): Element {
  // keep icons that are positioned inside a relative wrapper (e.g. the password eye) aligned
  const p = el.parentElement
  if (p && p !== el.closest('label') && getComputedStyle(p).position === 'relative') return p
  return el
}

function show(el: Field) {
  const text = messageFor(el)
  let node = messages.get(el)
  if (!node || !node.isConnected) {
    node = document.createElement('p')
    node.className = MSG_CLASS
    node.setAttribute('role', 'alert')
    node.id = `${el.id || el.name || 'field'}-error-${Math.random().toString(36).slice(2, 7)}`
    anchorOf(el).insertAdjacentElement('afterend', node)
    messages.set(el, node)
  }
  node.textContent = text
  el.setAttribute('aria-invalid', 'true')
  el.setAttribute('aria-describedby', node.id)
  el.classList.add('field-invalid')
}

function clear(el: Field) {
  const node = messages.get(el)
  if (node) node.remove()
  messages.delete(el)
  el.removeAttribute('aria-invalid')
  el.classList.remove('field-invalid')
}

function check(el: Field, reveal: boolean) {
  if (!participates(el)) return clear(el)
  applyCustomRules(el)
  // validity.valid (not checkValidity) so that no "invalid" event fires: that event is kept for real submit attempts
  if (el.validity.valid) clear(el)
  else if (reveal || messages.has(el)) show(el)
}

let installed = false
export function installFormValidation() {
  if (installed || typeof document === 'undefined') return
  installed = true

  document.addEventListener('input', (e) => {
    if (!isField(e.target)) return
    applyCustomRules(e.target)
    if (messages.has(e.target) || touched.has(e.target)) check(e.target, touched.has(e.target))
  }, true)
  document.addEventListener('change', (e) => { if (isField(e.target)) check(e.target, true) }, true)
  document.addEventListener('focusout', (e) => {
    if (!isField(e.target)) return
    if (e.target.value !== '' || messages.has(e.target)) touched.add(e.target)
    if (touched.has(e.target)) check(e.target, true)
  }, true)
  // the browser fires "invalid" for every bad field when a submit is attempted: show all messages, focus the first
  let firstThisRound = true
  document.addEventListener('invalid', (e) => {
    if (!isField(e.target) || !participates(e.target)) return
    e.preventDefault() // replace the native tooltip with the inline message
    touched.add(e.target)
    show(e.target)
    if (firstThisRound) {
      firstThisRound = false
      e.target.focus({ preventScroll: false })
      queueMicrotask(() => { firstThisRound = true })
    }
  }, true)
  // spaces-only / trimmed-length rules must be applied before the browser decides whether the form is valid
  document.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest?.('button, input[type=submit]') as HTMLButtonElement | null
    const form = btn?.form
    if (!form || form.noValidate || (btn!.type && btn!.type !== 'submit')) return
    for (const el of Array.from(form.elements)) if (isField(el)) applyCustomRules(el)
  }, true)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !isField(e.target) || !e.target.form || e.target instanceof HTMLTextAreaElement) return
    for (const el of Array.from(e.target.form.elements)) if (isField(el)) applyCustomRules(el)
  }, true)
  // remove messages whose field has gone (dialog closed, page changed)
  new MutationObserver(() => {
    document.querySelectorAll(`.${MSG_CLASS}`).forEach((n) => {
      const prev = n.previousElementSibling
      const field = prev && (isField(prev) ? prev : prev.querySelector('input, textarea, select'))
      if (!field || !field.isConnected) n.remove()
    })
  }).observe(document.body, { childList: true, subtree: true })
  // a reset form clears its messages too
  document.addEventListener('reset', (e) => {
    const form = e.target as HTMLFormElement
    for (const el of Array.from(form.elements)) if (isField(el)) { clear(el); touched.delete(el); el.setCustomValidity('') }
  }, true)
}

/** Current local time in the format of <input type="datetime-local">, for its `min` attribute. */
export function nowLocalInput(): string {
  const d = new Date()
  d.setSeconds(0, 0)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
