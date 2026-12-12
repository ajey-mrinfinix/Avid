// Regenerate the original, offline soundtrack from the intro's score.
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { intro } from '../../web/src/intro/introConfig.ts'

const { sampleRate, bpm, chords, melody, rhythmFrom, liftFrom, resolveFrom } = intro.score
const beat = 60 / bpm
const seconds = intro.labels.end / 1000
const frames = Math.round(sampleRate * seconds)
const left = new Float32Array(frames)
const right = new Float32Array(frames)
const tau = 2 * Math.PI
const hz = midi => 440 * 2 ** ((midi - 69) / 12)
const smooth = x => Math.max(0, Math.min(1, x))

function voice(start, duration, pan, gain, signal) {
  const from = Math.round(start * sampleRate)
  const to = Math.min(frames, from + Math.ceil(duration * sampleRate))
  const l = gain * Math.sqrt((1 - pan) / 2)
  const r = gain * Math.sqrt((1 + pan) / 2)
  for (let i = from; i < to; i++) {
    const t = (i - from) / sampleRate
    const v = signal(t)
    left[i] += v * l
    right[i] += v * r
  }
}

function pad(note, start, duration, pan, gain) {
  const frequency = hz(note)
  voice(start, duration, pan, gain, t => {
    const phase = tau * frequency * t
    const envelope = smooth(t / .35) * smooth((duration - t) / .55)
    return envelope * (.66 * Math.sin(phase + .12 * Math.sin(t * 2.8)) +
      .22 * Math.sin(2.007 * phase) + .12 * Math.sin(3 * phase))
  })
}

function pluck(note, start, duration, gain, pan, decay = 2.5) {
  const frequency = hz(note)
  voice(start, duration, pan, gain, t => {
    const phase = tau * frequency * t
    const envelope = smooth(t / .012) * Math.exp(-t * decay) * smooth((duration - t) / .16)
    return envelope * (.65 * Math.sin(phase) + .22 * Math.sin(2.003 * phase) +
      .11 * Math.exp(-t * 3.2) * Math.sin(4.01 * phase) + .07 * Math.exp(-t * 8) * Math.sin(6.03 * phase))
  })
}

function pulse(start, gain) {
  voice(start, .24, 0, gain, t =>
    smooth(t / .009) * Math.exp(-t * 19) * Math.sin(tau * (45 * t + 2.6 * (1 - Math.exp(-t * 14)))))
}

chords.forEach((chord, bar) => {
  const start = bar * 4 * beat
  const lift = bar >= liftFrom && bar < resolveFrom
  for (const [index, note] of chord.entries()) {
    pad(note, start, beat * 4 + .45, (index - 2) * .31, bar < 2 ? .064 : lift ? .105 : .084)
  }
  if (bar >= rhythmFrom && bar < resolveFrom) {
    for (const [index, offset] of [0, .5, 1, 1.75, 2, 2.5, 3, 3.5].entries()) {
      const note = chord[[0, 2, 3, 1, 4, 2, 1, 3][index]] + (index % 3 === 1 ? 12 : 0)
      pluck(note, start + offset * beat, .68, lift ? .12 : .07, index % 2 ? .55 : -.56, 4.8)
    }
    for (const offset of [0, 2, 3.5]) {
      pluck(chord[0] - 12, start + offset * beat, .55, lift ? .26 : .18, 0, 4)
      pulse(start + offset * beat, lift ? .24 : .15)
    }
  }
  for (const [offset, note, length] of melody[bar]) {
    pluck(note, start + offset * beat, length * beat, lift ? .29 : .22, -.12)
    pluck(note, start + (offset + .55) * beat, length * beat, .06, .48, 4.2)
  }
})

const wav = Buffer.alloc(44 + frames * 4)
wav.write('RIFF', 0)
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(2, 22)
wav.writeUInt32LE(sampleRate, 24)
wav.writeUInt32LE(sampleRate * 4, 28)
wav.writeUInt16LE(4, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(frames * 4, 40)
for (let index = 0; index < frames; index++) {
  const time = index / sampleRate
  // Leave transient headroom for the separately mixed scene effects.
  const fade = smooth(time / .035) * smooth((seconds - time) / .08)
  wav.writeInt16LE(Math.round(28500 * Math.tanh(left[index] * 1.5) * fade), 44 + index * 4)
  wav.writeInt16LE(Math.round(28500 * Math.tanh(right[index] * 1.5) * fade), 46 + index * 4)
}
const output = fileURLToPath(new URL('../../web/public/audio/avid-intro.wav', import.meta.url))
await mkdir(dirname(output), { recursive: true })
await writeFile(output, wav)
console.log(`Wrote the ${seconds}-second original Avid score.`)
