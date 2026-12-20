const MUTE_KEY = 'court_piece_muted'

let audioCtx: AudioContext | null = null
let noiseBuffer: AudioBuffer | null = null
let muted = loadInitialMuted()

function loadInitialMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export function isSoundMuted(): boolean {
  return muted
}

export function setSoundMuted(next: boolean): void {
  muted = next
  try {
    localStorage.setItem(MUTE_KEY, next ? '1' : '0')
  } catch {
    // ignore storage errors
  }
}

export function unlockAudio(): void {
  if (typeof window === 'undefined') return
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return
  if (!audioCtx) {
    audioCtx = new Ctx()
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume()
  }
}

function getContext(): AudioContext | null {
  if (muted) return null
  if (!audioCtx) {
    unlockAudio()
  }
  if (!audioCtx || audioCtx.state !== 'running') return null
  return audioCtx
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer
  }
  const length = Math.floor(ctx.sampleRate * 0.5)
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1
  }
  noiseBuffer = buffer
  return buffer
}

function playNoiseBurst(params: {
  ctx: AudioContext
  startTime: number
  duration: number
  filterFreq: number
  filterType?: BiquadFilterType
  q?: number
  gainPeak: number
}) {
  const { ctx, startTime, duration, filterFreq, filterType = 'bandpass', q = 1.6, gainPeak } = params
  const src = ctx.createBufferSource()
  src.buffer = getNoiseBuffer(ctx)

  const filter = ctx.createBiquadFilter()
  filter.type = filterType
  filter.frequency.setValueAtTime(filterFreq, startTime)
  filter.Q.setValueAtTime(q, startTime)

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(0.008, duration * 0.25))
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)

  src.connect(filter)
  filter.connect(gain)
  gain.connect(ctx.destination)

  src.start(startTime, Math.random() * 0.15, duration + 0.01)
  src.stop(startTime + duration + 0.02)
}

function playTone(params: {
  ctx: AudioContext
  startTime: number
  duration: number
  freq: number
  gainPeak: number
  type?: OscillatorType
}) {
  const { ctx, startTime, duration, freq, gainPeak, type = 'triangle' } = params
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(freq, startTime)

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)

  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(startTime)
  osc.stop(startTime + duration + 0.02)
}

/** Crisp paper card riffle shuffle sound (~0.55s) */
export function playShuffle(): void {
  const ctx = getContext()
  if (!ctx) return
  const base = ctx.currentTime
  const bursts = 14
  for (let i = 0; i < bursts; i++) {
    const t = base + i * 0.032 + Math.random() * 0.009
    const freq = 1800 + i * 95 + Math.random() * 260
    playNoiseBurst({
      ctx,
      startTime: t,
      duration: 0.028,
      filterFreq: freq,
      filterType: 'bandpass',
      q: 2.2,
      gainPeak: 0.11 + (i % 3) * 0.02,
    })
  }
  // Soft squared-up deck tap at the end
  playNoiseBurst({
    ctx,
    startTime: base + bursts * 0.032 + 0.06,
    duration: 0.055,
    filterFreq: 680,
    filterType: 'lowpass',
    q: 1.0,
    gainPeak: 0.14,
  })
}

/** Quick crisp snap for a dealt card flying to a player */
export function playDealCard(step = 0): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  const freq = 1950 + (step % 4) * 140 + (Math.random() * 140 - 70)
  playNoiseBurst({
    ctx,
    startTime: now,
    duration: 0.042,
    filterFreq: freq,
    filterType: 'bandpass',
    q: 2.1,
    gainPeak: 0.11,
  })
}

/** Snap + soft felt thud when throwing a card to the center */
export function playThrowCard(): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  playNoiseBurst({
    ctx,
    startTime: now,
    duration: 0.055,
    filterFreq: 2200 + Math.random() * 250,
    filterType: 'bandpass',
    q: 1.8,
    gainPeak: 0.18,
  })
  playTone({
    ctx,
    startTime: now + 0.01,
    duration: 0.075,
    freq: 145,
    gainPeak: 0.08,
    type: 'sine',
  })
}

/** Brush sweep + gentle ascending chime when a hand is won */
export function playWinHand(isMyTeam: boolean): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  playNoiseBurst({
    ctx,
    startTime: now + 0.35,
    duration: 0.18,
    filterFreq: 1300,
    filterType: 'bandpass',
    q: 1.2,
    gainPeak: 0.08,
  })
  const notes = isMyTeam ? [523.25, 659.25] : [392.0, 329.63]
  notes.forEach((freq, i) => {
    playTone({
      ctx,
      startTime: now + i * 0.085,
      duration: 0.24,
      freq,
      gainPeak: isMyTeam ? 0.07 : 0.045,
      type: 'sine',
    })
  })
}

/** Clean two-note confirmation when trump suit is selected */
export function playSelectTrump(): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  playTone({ ctx, startTime: now, duration: 0.22, freq: 440, gainPeak: 0.06, type: 'triangle' })
  playTone({ ctx, startTime: now + 0.09, duration: 0.32, freq: 587.33, gainPeak: 0.07, type: 'triangle' })
}

/** Minimal celebratory chord at end of game/series */
export function playWinGame(didWin: boolean): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  const chord = didWin ? [523.25, 659.25, 783.99] : [392.0, 349.23, 293.66]
  chord.forEach((freq, i) => {
    playTone({
      ctx,
      startTime: now + i * 0.1,
      duration: 0.45,
      freq,
      gainPeak: 0.06,
      type: 'sine',
    })
  })
}
