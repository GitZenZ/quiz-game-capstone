let audio: AudioContext | undefined

export function enableAudio() {
  if (typeof AudioContext === 'undefined') return
  audio ??= new AudioContext()
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined)
}

function chime(notes: number[], spacing: number, sustain: number) {
  if (!audio || audio.state !== 'running') return
  const now = audio.currentTime
  notes.forEach((pitch, index) => {
    const start = now + spacing * index
    const end = start + sustain
    const voice = audio!.createOscillator()
    const envelope = audio!.createGain()
    voice.frequency.value = pitch
    voice.type = 'sine'
    envelope.gain.setValueAtTime(.0001, start)
    envelope.gain.exponentialRampToValueAtTime(.055, start + .012)
    envelope.gain.exponentialRampToValueAtTime(.0001, end)
    voice.connect(envelope).connect(audio!.destination)
    voice.onended = () => { voice.disconnect(); envelope.disconnect() }
    voice.start(start)
    voice.stop(end)
  })
}

export function answerTone(outcome: 'correct' | 'wrong' | 'unattempted') {
  if (outcome === 'correct') chime([659, 880], .085, .23)
  else chime(outcome === 'wrong' ? [330, 277] : [392], .085, .16)
}

export function perfectScoreTone() {
  chime([523, 659, 784, 1047], .12, .40)
}
