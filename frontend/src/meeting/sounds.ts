/**
 * Subtle Teams-style synthesized join/end chimes using the Web Audio API.
 * Uses no external audio files and fails silently if audio is blocked or unavailable.
 */

let audioCtx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new Ctor()
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined)
  }
  return audioCtx
}

function playTone(ctx: AudioContext, freq: number, startOffset: number, duration: number, peakGain = 0.065) {
  const now = ctx.currentTime + startOffset
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()

  osc.type = 'sine'
  osc.frequency.setValueAtTime(freq, now)

  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.018)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)

  osc.connect(gain)
  gain.connect(ctx.destination)

  osc.start(now)
  osc.stop(now + duration + 0.02)
}

/** Light ascending two-note chime when joining a meeting call. */
export function playJoinSound(): void {
  try {
    const ctx = getCtx()
    if (!ctx) return
    playTone(ctx, 523.25, 0, 0.16, 0.06) // C5
    playTone(ctx, 659.25, 0.11, 0.22, 0.07) // E5
  } catch {
    // Ignore audio context restrictions
  }
}

/** Light descending two-note chime when leaving or ending a meeting call. */
export function playEndSound(): void {
  try {
    const ctx = getCtx()
    if (!ctx) return
    playTone(ctx, 493.88, 0, 0.16, 0.06) // B4
    playTone(ctx, 392.0, 0.12, 0.24, 0.055) // G4
  } catch {
    // Ignore audio context restrictions
  }
}

/** Very soft, low-volume pulse when a participant or connection starts reconnecting. */
export function playReconnectSound(): void {
  try {
    const ctx = getCtx()
    if (!ctx) return
    playTone(ctx, 329.63, 0, 0.14, 0.03) // E4 (soft)
    playTone(ctx, 369.99, 0.16, 0.18, 0.032) // F#4 (soft)
  } catch {
    // Ignore audio context restrictions
  }
}
