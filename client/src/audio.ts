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
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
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
  const length = Math.floor(ctx.sampleRate * 0.6)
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
  const {
    ctx,
    startTime,
    duration,
    filterFreq,
    filterType = 'bandpass',
    q = 1.6,
    gainPeak,
  } = params
  const src = ctx.createBufferSource()
  src.buffer = getNoiseBuffer(ctx)

  const filter = ctx.createBiquadFilter()
  filter.type = filterType
  filter.frequency.setValueAtTime(filterFreq, startTime)
  filter.Q.setValueAtTime(q, startTime)

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.linearRampToValueAtTime(gainPeak, startTime + Math.min(0.007, duration * 0.22))
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)

  src.connect(filter)
  filter.connect(gain)
  gain.connect(ctx.destination)

  src.start(startTime, Math.random() * 0.2, duration + 0.015)
  src.stop(startTime + duration + 0.025)
}

function playTone(params: {
  ctx: AudioContext
  startTime: number
  duration: number
  freq: number
  gainPeak: number
  type?: OscillatorType
  endFreq?: number
}) {
  const { ctx, startTime, duration, freq, gainPeak, type = 'sine', endFreq } = params
  const osc = ctx.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(freq, startTime)
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration)
  }

  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, startTime)
  gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.014)
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration)

  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(startTime)
  osc.stop(startTime + duration + 0.025)
}

/** Layered riffle shuffle + soft squared deck tap */
export function playShuffle(): void {
  const ctx = getContext()
  if (!ctx) return
  const base = ctx.currentTime
  const bursts = 16
  for (let i = 0; i < bursts; i++) {
    const t = base + i * 0.028 + Math.random() * 0.008
    const freq = 1650 + i * 105 + Math.random() * 220
    playNoiseBurst({
      ctx,
      startTime: t,
      duration: 0.026,
      filterFreq: freq,
      filterType: 'bandpass',
      q: 2.4,
      gainPeak: 0.1 + (i % 3) * 0.02,
    })
  }
  // Soft leather/felt deck square-up
  const tapAt = base + bursts * 0.028 + 0.06
  playNoiseBurst({
    ctx,
    startTime: tapAt,
    duration: 0.065,
    filterFreq: 520,
    filterType: 'lowpass',
    q: 0.9,
    gainPeak: 0.16,
  })
  playTone({
    ctx,
    startTime: tapAt,
    duration: 0.065,
    freq: 115,
    endFreq: 75,
    gainPeak: 0.07,
    type: 'sine',
  })
}

/** Airy card-slide + crisp paper snap when dealing a card */
export function playDealCard(step = 0): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  const freq = 1850 + (step % 4) * 160 + (Math.random() * 120 - 60)
  playNoiseBurst({
    ctx,
    startTime: now,
    duration: 0.048,
    filterFreq: freq,
    filterType: 'bandpass',
    q: 1.9,
    gainPeak: 0.11,
  })
}

/** Crisp snap + warm matte-baize thud when throwing a card */
export function playThrowCard(): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  playNoiseBurst({
    ctx,
    startTime: now,
    duration: 0.052,
    filterFreq: 2350 + Math.random() * 250,
    filterType: 'bandpass',
    q: 1.7,
    gainPeak: 0.19,
  })
  playTone({
    ctx,
    startTime: now + 0.008,
    duration: 0.085,
    freq: 155,
    endFreq: 88,
    gainPeak: 0.09,
    type: 'sine',
  })
}

/** Warm acoustic chime when trump is selected */
export function playSelectTrump(): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  const notes = [440, 554.37, 659.25]
  notes.forEach((freq, i) => {
    playTone({
      ctx,
      startTime: now + i * 0.07,
      duration: 0.34,
      freq,
      gainPeak: 0.055,
      type: 'triangle',
    })
  })
}

/** Card sweep brush + warm harmonic interval on hand win */
export function playWinHand(isMyTeam: boolean): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  playNoiseBurst({
    ctx,
    startTime: now + 0.38,
    duration: 0.22,
    filterFreq: 1150,
    filterType: 'bandpass',
    q: 1.1,
    gainPeak: 0.09,
  })
  const notes = isMyTeam ? [523.25, 659.25] : [392.0, 329.63]
  notes.forEach((freq, i) => {
    playTone({
      ctx,
      startTime: now + i * 0.09,
      duration: 0.28,
      freq,
      gainPeak: isMyTeam ? 0.065 : 0.04,
      type: 'sine',
    })
  })
}

/** Rich 4-note chord at end of game/series */
export function playWinGame(didWin: boolean): void {
  const ctx = getContext()
  if (!ctx) return
  const now = ctx.currentTime
  const chord = didWin ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 349.23, 293.66]
  chord.forEach((freq, i) => {
    playTone({
      ctx,
      startTime: now + i * 0.09,
      duration: 0.55,
      freq,
      gainPeak: 0.055,
      type: 'sine',
    })
  })
}
