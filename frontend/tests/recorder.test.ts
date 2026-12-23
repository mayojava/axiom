import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { createRecorder, type Fate, type RecorderBrowser, type RecorderView } from '../src/lib/voice/recorder'

// The recorder with the browser handed in: a stand-in microphone, MediaRecorder, level meter and
// WAV encoder, and a clock the test moves. Every way a recording can end is checked here.

const TICK = 50 // ms between level readings, as the meter takes them
const QUIET = 0.04
const VOICE = 0.7

afterEach(() => mock.timers.reset())

type Options = {
  mic?: 'ok' | 'NotAllowedError' | 'NotFoundError' | 'other' | 'none' // what asking for the microphone does
  holdMic?: boolean // the browser's answer waits until the test gives it
  holdStop?: boolean // a stopped recording is delivered when the test says, not at once
  holdEncode?: boolean // a recording is made into a WAV file when the test says, not at once
  noRecorder?: boolean // the browser has no MediaRecorder
  breaks?: 'new' | 'start' // MediaRecorder throws when made, or when started
  meter?: boolean // false: no level readings ever come
  encode?: (sound: string) => string // what the encoder makes of a recording; it may throw
}

function rig(options: Options = {}) {
  mock.timers.enable({ apis: ['setInterval'] })
  let at = 10_000
  const streams: { id: number; stopped: number }[] = []
  const recorders: FakeRecorder[] = []
  const watchers: { stream: unknown; onLevel: (level: number, loudness: number) => void; stopped: boolean }[] = []
  const handed: (() => void)[] = [] // microphones the browser has yet to hand over
  const encodes: (() => void)[] = [] // recordings waiting to be made into WAV files
  const views: RecorderView[] = []
  const recorded: { sound: string; fate: Fate }[] = []
  const errors: string[] = []
  const levels: number[] = []
  let silences = 0

  class FakeRecorder {
    state: 'inactive' | 'recording' = 'inactive'
    mimeType = 'audio/webm'
    ondataavailable: ((event: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    sound: string
    stream: { id: number }
    constructor(stream: { id: number }) {
      if (options.breaks === 'new') throw new Error('not supported')
      this.stream = stream
      this.sound = `sound ${stream.id}`
      recorders.push(this)
    }
    start() {
      if (options.breaks === 'start') throw new Error('could not start')
      this.state = 'recording'
    }
    stop() {
      if (this.state !== 'recording') throw new Error('InvalidStateError')
      this.state = 'inactive'
      if (!options.holdStop) queueMicrotask(() => this.deliver())
    }
    /** The browser hands over what was recorded, and says the recording has stopped. */
    deliver() {
      this.ondataavailable?.({ data: new Blob([this.sound]) })
      this.onstop?.()
    }
  }

  const stream = () => {
    const made = { id: streams.length + 1, stopped: 0, getTracks: () => [{ stop: () => void made.stopped++ }] }
    streams.push(made)
    return made as unknown as MediaStream
  }
  const browser: RecorderBrowser = {
    getStream:
      options.mic === 'none'
        ? undefined
        : () => {
            if (options.mic && options.mic !== 'ok') return Promise.reject(options.mic === 'other' ? new Error('busy') : new DOMException('no', options.mic))
            if (!options.holdMic) return Promise.resolve(stream())
            return new Promise<MediaStream>((resolve) => handed.push(() => resolve(stream())))
          },
    Recorder: options.noRecorder ? undefined : (FakeRecorder as unknown as typeof MediaRecorder),
    watch: (given, onLevel) => {
      const watcher = { stream: given, onLevel, stopped: false }
      watchers.push(watcher)
      return () => {
        if (watcher.stopped) return
        watcher.stopped = true
        onLevel(0, 0)
      }
    },
    canWatch: options.meter !== false,
    encode: async (recording) => {
      const sound = await recording.text()
      if (options.holdEncode) await new Promise<void>((resolve) => encodes.push(resolve))
      return new Blob([options.encode ? options.encode(sound) : `${sound} as wav`])
    },
    now: () => at,
    visible: () => true,
  }
  const recorder = createRecorder(
    {
      onView: (view) => void views.push(view),
      onRecorded: (wav, fate) => void wav.text().then((sound) => recorded.push({ sound, fate })),
      onError: (message) => void errors.push(message),
      onLevel: (level) => void levels.push(level),
      onSilence: () => void silences++,
    },
    browser,
  )
  /** Lets promises and queued deliveries run. */
  const settle = async () => {
    for (let turn = 0; turn < 6; turn++) await new Promise((resolve) => setImmediate(resolve))
  }
  const self = {
    recorder,
    streams,
    recorders,
    watchers,
    views,
    recorded,
    errors,
    levels,
    settle,
    silences: () => silences,
    view: () => views.at(-1)!,
    /** The WAV file of the oldest recording that is waiting for one gets made. */
    async encode() {
      await settle()
      encodes.shift()!()
      await settle()
    },
    /** The browser hands over the microphone it was asked for. */
    async handOver() {
      handed.shift()!()
      await settle()
    },
    /** `ms` goes by, with a level reading every tick unless there is no meter. */
    hears(level: number, ms: number) {
      for (let passed = 0; passed < ms; passed += TICK) {
        at += TICK
        mock.timers.tick(TICK)
        if (options.meter !== false) watchers.findLast((watcher) => !watcher.stopped)?.onLevel(level, level)
      }
      return self
    },
    /** A recording that is under way, with a voice in it: quiet, a sentence, and a moment of quiet. */
    async speaking(given?: { silenceMs?: number }) {
      await recorder.start(given)
      self.hears(QUIET, 500).hears(VOICE, 800).hears(QUIET, 300)
    },
  }
  return self
}

// ---------- starting ----------

test('start asks for the microphone once and records', async () => {
  const r = rig()
  assert.deepEqual(r.views, [], 'nothing is shown until something happens')
  await r.recorder.start()
  assert.equal(r.streams.length, 1)
  assert.equal(r.recorders[0].state, 'recording')
  assert.deepEqual(r.view(), { state: 'recording', seconds: 0, countdown: null, sendsOnPause: true })
  assert.equal(r.recorder.live(), true)
})

test('a second start while the browser is still handing over the microphone does nothing', async () => {
  const r = rig({ holdMic: true })
  void r.recorder.start()
  void r.recorder.start()
  assert.equal(r.recorder.live(), true, 'live from the moment it is asked for')
  await r.handOver()
  assert.equal(r.streams.length, 1)
  assert.equal(r.recorders.length, 1)
})

test('a second start while recording does nothing', async () => {
  const r = rig()
  await r.recorder.start()
  await r.recorder.start()
  assert.equal(r.streams.length, 1)
})

for (const [mic, message] of [
  ['NotAllowedError', 'Microphone access is blocked. Allow it for this site in your browser settings.'],
  ['NotFoundError', 'No microphone found.'],
  ['other', 'Couldn’t start the microphone.'],
] as const) {
  test(`a microphone the browser will not hand over (${mic}) is explained, and nothing is live`, async () => {
    const r = rig({ mic })
    await r.recorder.start()
    assert.deepEqual(r.errors, [message])
    assert.equal(r.recorder.live(), false)
    assert.equal(r.views.some((view) => view.state !== 'idle'), false)
    await r.recorder.start()
    assert.equal(r.errors.length, 2, 'and it can be tried again')
  })
}

test('a browser that cannot record says so', async () => {
  for (const options of [{ mic: 'none' }, { noRecorder: true }] as const) {
    const r = rig(options)
    await r.recorder.start()
    assert.deepEqual(r.errors, ['This browser can’t record audio.'])
    assert.equal(r.recorder.live(), false)
    mock.timers.reset()
  }
})

for (const breaks of ['new', 'start'] as const) {
  test(`a recorder that breaks as it is ${breaks === 'new' ? 'made' : 'started'} lets go of the microphone`, async () => {
    const r = rig({ breaks })
    await r.recorder.start()
    assert.deepEqual(r.errors, ['Couldn’t start the microphone.'])
    assert.equal(r.streams[0].stopped, 1, 'the microphone is released')
    assert.equal(r.recorder.live(), false)
    assert.equal(r.view()?.state ?? 'idle', 'idle')
    assert.equal(r.watchers.every((watcher) => watcher.stopped), true)
  })
}

// ---------- Stop, a pause and the time limit send ----------

test('stop sends the recording, whatever was heard, and lets go of the microphone', async () => {
  const r = rig()
  await r.recorder.start()
  r.hears(QUIET, 1000)
  r.recorder.stop()
  assert.equal(r.recorders[0].state, 'inactive')
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'send' }])
  assert.equal(r.streams[0].stopped, 1)
  assert.equal(r.watchers[0].stopped, true)
  assert.equal(r.levels.at(-1), 0, 'the level ends at nothing')
  assert.deepEqual(r.view(), { state: 'idle', seconds: 1, countdown: null, sendsOnPause: true })
  assert.equal(r.recorder.live(), false)
  assert.ok(r.views.some((view) => view.state === 'processing'), 'it shows as being worked on in between')
})

test('stop when nothing is recording does nothing', () => {
  const r = rig()
  r.recorder.stop()
  r.recorder.end()
  r.recorder.cancel()
  assert.deepEqual([r.views, r.errors, r.recorded], [[], [], []])
})

test('a pause after your voice counts down and sends', async () => {
  const r = rig()
  await r.speaking()
  r.hears(QUIET, 1700)
  assert.equal(r.view().countdown, 2)
  r.hears(QUIET, 1000)
  assert.equal(r.view().countdown, 1)
  r.hears(QUIET, 1100)
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'send' }])
  assert.equal(r.view().countdown, null)
  assert.equal(r.view().state, 'idle')
})

test('the seconds count up while recording', async () => {
  const r = rig()
  await r.recorder.start()
  r.hears(VOICE, 3300)
  assert.equal(r.view().seconds, 3)
})

test('the level readings reach the listener', async () => {
  const r = rig()
  await r.recorder.start()
  r.hears(VOICE, 200)
  assert.deepEqual(r.levels, [VOICE, VOICE, VOICE, VOICE])
})

test('a browser with nothing to read the level with cannot hear a pause: the view says so from the start', async () => {
  const r = rig({ meter: false })
  await r.recorder.start()
  assert.equal(r.view().sendsOnPause, false)
})

test('a meter that should work and gives nothing is declared not working after two seconds', async () => {
  const r = rig()
  await r.recorder.start()
  r.watchers[0].stopped = true // the test's `hears` now gives no readings, as a broken meter would
  r.hears(QUIET, 1900)
  assert.equal(r.view().sendsOnPause, true)
  r.hears(QUIET, 200)
  assert.equal(r.view().sendsOnPause, false)
})

test('a recording stops by itself at 120 seconds, and is sent', async () => {
  const r = rig()
  await r.recorder.start()
  r.hears(VOICE, 119_900)
  assert.equal(r.recorders[0].state, 'recording')
  r.hears(VOICE, 200)
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'send' }])
})

test('a recording that cannot be used gives its reason, and the recorder is ready again', async () => {
  const r = rig({
    encode: () => {
      throw new Error('That was too short. Hold on a moment longer.')
    },
  })
  await r.recorder.start()
  r.recorder.stop()
  await r.settle()
  assert.deepEqual(r.errors, ['That was too short. Hold on a moment longer.'])
  assert.deepEqual(r.recorded, [])
  assert.equal(r.view().state, 'idle')
  await r.recorder.start()
  assert.equal(r.streams.length, 2)
})

// ---------- ending without sending ----------

test('end keeps a recording that has your voice in it', async () => {
  const r = rig()
  await r.speaking()
  r.recorder.end()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'keep' }])
  assert.equal(r.streams[0].stopped, 1)
})

test('end keeps what someone was in the middle of saying', async () => {
  const r = rig()
  await r.recorder.start()
  r.hears(QUIET, 500).hears(VOICE, 600) // still talking
  r.recorder.end()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'keep' }])
})

test('end drops a recording in which the meter heard no voice: it goes nowhere', async () => {
  const r = rig()
  await r.recorder.start()
  r.hears(QUIET, 3000)
  r.recorder.end()
  await r.settle()
  assert.deepEqual(r.recorded, [])
  assert.deepEqual(r.errors, [])
  assert.equal(r.streams[0].stopped, 1, 'the microphone is released')
  assert.equal(r.view().state, 'idle')
  assert.equal(r.views.some((view) => view.state === 'processing'), false, 'it is not even worked on')
  assert.equal(r.recorder.live(), false)
})

test('without a level meter, every recording counts as having your voice in it', async () => {
  const r = rig({ meter: false })
  await r.recorder.start()
  r.hears(QUIET, 3000)
  r.recorder.end()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'keep' }])
})

test('end within the first moments drops the recording, meter or no meter: it is too short to hold any words', async () => {
  for (const meter of [true, false]) {
    const r = rig({ meter, holdStop: true })
    await r.recorder.start()
    r.recorder.end() // before the meter has read anything
    assert.equal(r.recorder.pending(), false, 'nothing is on its way, so Voice can be pressed again at once')
    r.recorders[0].deliver()
    await r.settle()
    assert.deepEqual(r.recorded, [])
    assert.deepEqual(r.errors, [], 'and it is not reported as too short: nobody asked for it to be sent')
    assert.equal(r.streams[0].stopped, 1)
    mock.timers.reset()
  }
  const r = rig({ meter: false })
  await r.recorder.start()
  r.hears(QUIET, 250)
  r.recorder.end()
  await r.settle()
  assert.deepEqual(r.recorded, [], 'a quarter of a second is still too short')
})

test('end after the first moments keeps a recording that has no meter to say otherwise', async () => {
  const r = rig({ meter: false })
  await r.recorder.start()
  r.hears(QUIET, 350)
  r.recorder.end()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'keep' }])
})

test('cancel throws the recording away, voice or no voice', async () => {
  const r = rig()
  await r.speaking()
  r.recorder.cancel()
  await r.settle()
  assert.deepEqual(r.recorded, [])
  assert.equal(r.streams[0].stopped, 1)
  assert.equal(r.view().state, 'idle')
})

for (const way of ['end', 'cancel'] as const) {
  test(`${way} while the browser is still handing over the microphone calls the start off`, async () => {
    const r = rig({ holdMic: true })
    void r.recorder.start()
    r.recorder[way]()
    assert.equal(r.recorder.live(), false)
    await r.handOver()
    assert.equal(r.streams[0].stopped, 1, 'the microphone that arrives is let go at once')
    assert.equal(r.recorders.length, 0, 'and nothing records')
    assert.deepEqual([r.recorded, r.errors], [[], []])
    assert.equal(r.views.some((view) => view.state === 'recording'), false)
  })
}

test('a start that was called off does not block the next one', async () => {
  const r = rig({ holdMic: true })
  void r.recorder.start()
  r.recorder.cancel()
  void r.recorder.start()
  await r.handOver() // the first request: called off
  await r.handOver() // the second: the one that records
  assert.equal(r.streams[0].stopped, 1)
  assert.equal(r.streams[1].stopped, 0)
  assert.equal(r.recorders.length, 1)
  assert.equal(r.recorders[0].stream.id, 2)
  assert.equal(r.view().state, 'recording')
})

test('cancel, then start at once: the new recording keeps its microphone and the cancelled one is never delivered', async () => {
  const r = rig({ holdStop: true })
  await r.speaking()
  r.recorder.cancel()
  await r.recorder.start() // before the browser has said the first one stopped
  assert.equal(r.recorders.length, 2)
  r.recorders[0].deliver()
  await r.settle()
  assert.equal(r.streams[1].stopped, 0, 'the second microphone is still open')
  assert.equal(r.watchers[1].stopped, false, 'and so is its level meter')
  assert.equal(r.recorders[1].state, 'recording')
  assert.equal(r.view().state, 'recording')
  assert.deepEqual(r.recorded, [])
  r.recorder.stop()
  r.recorders[1].deliver()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 2 as wav', fate: 'send' }])
  assert.equal(r.streams[0].stopped, 1)
  assert.equal(r.streams[1].stopped, 1)
})

test('stop, then start before the first has been delivered: both arrive, each with its own sound', async () => {
  const r = rig({ holdStop: true })
  await r.recorder.start()
  r.hears(VOICE, 500)
  r.recorder.stop()
  await r.recorder.start()
  r.hears(VOICE, 500)
  r.recorders[0].deliver()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'send' }])
  assert.equal(r.view().state, 'recording', 'the second is still recording')
  assert.equal(r.view().countdown, null)
  r.recorder.stop()
  r.recorders[1].deliver()
  await r.settle()
  assert.deepEqual(r.recorded.map((one) => one.sound), ['sound 1 as wav', 'sound 2 as wav'])
  assert.equal(r.view().state, 'idle')
})

test('a recording the browser stops by itself is sent, as it was before', async () => {
  const r = rig({ holdStop: true })
  await r.recorder.start()
  r.recorders[0].state = 'inactive'
  r.recorders[0].deliver()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'send' }])
})

// ---------- a window Axiom reopened ----------

test('eight seconds without a voice is reported once, and the recording is left for the listener to end', async () => {
  const r = rig()
  await r.recorder.start({ silenceMs: 8000 })
  r.hears(QUIET, 7900)
  assert.equal(r.silences(), 0)
  r.hears(QUIET, 200)
  assert.equal(r.silences(), 1)
  r.hears(QUIET, 2000)
  assert.equal(r.silences(), 1)
  assert.equal(r.recorders[0].state, 'recording')
})

test('a voice within the eight seconds means no report, and the pause sends as usual', async () => {
  const r = rig()
  await r.speaking({ silenceMs: 8000 })
  r.hears(QUIET, 4500)
  await r.settle()
  assert.equal(r.silences(), 0)
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'send' }])
})

test('with no level readings at all, the eight seconds run by the clock', async () => {
  const r = rig({ meter: false })
  await r.recorder.start({ silenceMs: 8000 })
  r.hears(QUIET, 7900)
  assert.equal(r.silences(), 0)
  r.hears(QUIET, 400)
  assert.equal(r.silences(), 1)
})

test('a window you opened with a click has no such limit', async () => {
  const r = rig()
  await r.recorder.start()
  r.hears(QUIET, 20_000)
  assert.equal(r.silences(), 0)
  assert.equal(r.recorders[0].state, 'recording')
})

// ---------- going away ----------

test('disposing lets go of the microphone at once, delivers nothing and shows nothing more', async () => {
  const r = rig({ holdStop: true })
  await r.speaking()
  const shown = r.views.length
  r.recorder.dispose()
  assert.equal(r.streams[0].stopped, 1)
  assert.equal(r.watchers[0].stopped, true)
  r.recorders[0].deliver()
  await r.settle()
  assert.deepEqual(r.recorded, [])
  assert.equal(r.views.length, shown)
  await r.recorder.start()
  assert.equal(r.streams.length, 1, 'and it records nothing more')
})

test('a recording that was sent but not yet delivered when the recorder is put away is not delivered', async () => {
  const r = rig({ holdStop: true })
  await r.speaking()
  r.recorder.stop()
  r.recorder.dispose()
  r.recorders[0].deliver()
  await r.settle()
  assert.deepEqual(r.recorded, [])
  assert.equal(r.streams[0].stopped, 1)
})

test('from Stop until the recording is delivered, the view reads "processing", never "idle"', async () => {
  const r = rig({ holdStop: true })
  await r.speaking()
  r.recorder.stop()
  assert.equal(r.view().state, 'processing')
  assert.equal(r.recorder.live(), false)
  r.recorders[0].deliver()
  await r.settle()
  assert.deepEqual(r.views.slice(-2).map((view) => view.state), ['processing', 'idle'])
})

// ---------- words that are already on their way ----------

test('a recording that was sent and has not arrived yet is held back: it arrives as kept', async () => {
  const r = rig({ holdStop: true })
  await r.speaking()
  r.recorder.stop()
  r.recorder.hold()
  r.recorders[0].deliver()
  await r.settle()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'keep' }])
})

test('holding back reaches a recording that is already being made into a file', async () => {
  const r = rig({ holdEncode: true })
  await r.speaking()
  r.recorder.stop()
  await r.settle()
  r.recorder.hold()
  await r.encode()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'keep' }])
})

test('holding back does not touch the recording under way, or one that has arrived', async () => {
  const r = rig()
  await r.speaking()
  r.recorder.hold()
  assert.equal(r.recorders[0].state, 'recording')
  r.recorder.stop()
  await r.settle()
  r.recorder.hold()
  assert.deepEqual(r.recorded, [{ sound: 'sound 1 as wav', fate: 'send' }])
})

test('a recording is pending from the moment it is ended until it arrives', async () => {
  const r = rig({ holdStop: true, holdEncode: true })
  assert.equal(r.recorder.pending(), false)
  await r.speaking()
  assert.equal(r.recorder.pending(), false, 'one under way is live, not pending')
  r.recorder.stop()
  assert.deepEqual([r.recorder.live(), r.recorder.pending()], [false, true])
  r.recorders[0].deliver()
  await r.settle()
  assert.equal(r.recorder.pending(), true, 'while its file is made')
  await r.encode()
  assert.equal(r.recorder.pending(), false)
})

test('a recording that was dropped is not pending', async () => {
  const r = rig({ holdStop: true })
  await r.speaking()
  r.recorder.cancel()
  assert.equal(r.recorder.pending(), false)
})

test('a recording that is being made into a file when the recorder is put away is not delivered', async () => {
  const r = rig({ holdEncode: true })
  await r.speaking()
  r.recorder.stop()
  await r.settle()
  r.recorder.dispose()
  await r.encode()
  assert.deepEqual([r.recorded, r.errors], [[], []])
})
