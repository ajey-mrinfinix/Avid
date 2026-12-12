import { intro } from './introConfig'
import type { audioCues } from './introConfig'

export type IntroCue = typeof audioCues[number][0]
const { effects } = intro
const patches = {
  'ink-drop': effects.ink, 'light-sweep': effects.sweep, shockwave: effects.shock,
  'logo-lock-in': effects.lock, 'final-glow': effects.glow,
} satisfies Record<IntroCue, readonly object[]>

export function createIntroSound() {
  let context: AudioContext | undefined
  let master: GainNode | undefined
  let noise: AudioBuffer | undefined
  const sources = new Set<AudioScheduledSourceNode>()
  let enabled = false

  function resume() {
    try {
      context ??= new AudioContext()
      if (!master) {
        master = context.createGain()
        master.gain.value = effects.volume
        master.connect(context.destination)
      }
      enabled = true
      void context.resume().catch(() => {})
      return true
    } catch { return false }
  }

  function stopVoices() {
    const end = (context?.currentTime ?? 0) + effects.stopFade / 1000
    for (const source of sources) source.stop(end)
  }

  function play(cue: IntroCue) {
    if (!enabled || !context || !master) return
    const audio = context
    const destination = master
    for (const layer of patches[cue]) {
      const start = audio.currentTime + layer.offset / 1000
      const end = start + layer.length / 1000
      const envelope = audio.createGain()
      envelope.gain.setValueAtTime(effects.silence, start)
      envelope.gain.exponentialRampToValueAtTime(layer.volume, start + effects.attack / 1000)
      envelope.gain.exponentialRampToValueAtTime(effects.silence, end)
      envelope.connect(destination)
      let source: AudioScheduledSourceNode
      let filter: BiquadFilterNode | undefined
      if (layer.wave === 'noise') {
        if (!noise) {
          noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * effects.noiseLength / 1000), audio.sampleRate)
          const buffer = noise.getChannelData(0)
          for (let index = 0; index < buffer.length; index++) buffer[index] = Math.random() * 2 - 1
        }
        const sample = audio.createBufferSource()
        sample.buffer = noise
        filter = audio.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.setValueAtTime(layer.from, start)
        filter.frequency.exponentialRampToValueAtTime(layer.to, end)
        sample.connect(filter).connect(envelope)
        source = sample
      } else {
        const oscillator = audio.createOscillator()
        oscillator.type = layer.wave
        oscillator.frequency.setValueAtTime(layer.from, start)
        oscillator.frequency.exponentialRampToValueAtTime(layer.to, end)
        oscillator.connect(envelope)
        source = oscillator
      }
      sources.add(source)
      source.onended = () => {
        sources.delete(source)
        source.disconnect()
        envelope.disconnect()
        filter?.disconnect()
      }
      source.start(start)
      source.stop(end)
    }
  }
  return {
    play, resume, stopVoices,
    mute() { enabled = false; stopVoices() },
    dispose() { enabled = false; stopVoices(); void context?.close().catch(() => {}) },
  }
}
