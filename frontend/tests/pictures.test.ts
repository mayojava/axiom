import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachTitle, MAX_PICTURES, MAX_PICTURE_MB, oneAtATime, openTurn, pastedPictures, PICTURE_TYPES, picturesAllowed, picturesNote, savePictures, sortPictures, type Attachment } from '../src/lib/pictures'
import type { ServerStatus } from '../src/lib/types'

const MB = 1024 * 1024
const model = (extra: Partial<ServerStatus> = {}): ServerStatus => ({ up: true, ms: 4, detail: 'Qwen4-35B-A3B', ...extra })
/** What the page knows of a file before it is uploaded: its name, the kind the browser gives it, and its size. */
const file = (name: string, type: string, size = 2 * MB) => ({ name, type, size })

// ---------- when pictures can be attached ----------

test('pictures are off only when the model server says the model is text only', () => {
  assert.deepEqual(picturesAllowed(model({ pictures: false })), {
    allowed: false,
    reason: 'Qwen4-35B-A3B is a text-only model, so it can’t take pictures.',
  })
})

test('pictures stay on when the model sees, when the server does not say, and when nothing is known', () => {
  const on = { allowed: true, reason: null }
  assert.deepEqual(picturesAllowed(model({ pictures: true })), on)
  assert.deepEqual(picturesAllowed(model({ pictures: null })), on)
  assert.deepEqual(picturesAllowed(model()), on, 'a model server that says nothing about pictures')
  assert.deepEqual(picturesAllowed({ up: false, ms: null, detail: 'ConnectError' }), on, 'a model server that is down')
  assert.deepEqual(picturesAllowed(undefined), on, 'before the first health check, or with the backend unreachable')
})

test('System status says what the model takes, when the model server says', () => {
  assert.equal(picturesNote(model({ pictures: true })), ' · sees pictures')
  assert.equal(picturesNote(model({ pictures: false })), ' · text only')
  assert.equal(picturesNote(model({ pictures: null })), '')
  assert.equal(picturesNote(model()), '')
  assert.equal(picturesNote(undefined), '')
})

test('the paperclip says what it does, or why it is off', () => {
  assert.equal(attachTitle(null), 'Attach up to 4 pictures. You can also paste one, or drop it on the message box.')
  assert.equal(attachTitle('Qwen4 is a text-only model, so it can’t take pictures.'), 'Qwen4 is a text-only model, so it can’t take pictures.')
})

// ---------- which files may be attached ----------

test('the limits are the backend’s: four pictures, twenty megabytes each, four kinds', () => {
  assert.deepEqual([MAX_PICTURES, MAX_PICTURE_MB], [4, 20])
  assert.deepEqual(PICTURE_TYPES, ['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
})

test('the four kinds of picture are taken, in the order they were offered', () => {
  const offered = [file('a.png', 'image/png'), file('b.jpg', 'image/jpeg'), file('c.webp', 'image/webp'), file('d.gif', 'image/gif')]
  assert.deepEqual(sortPictures(offered, 0), { take: offered, problem: null })
  assert.deepEqual(sortPictures([], 0), { take: [], problem: null })
})

test('a file that is not a picture is left out, and named', () => {
  const picture = file('a.png', 'image/png')
  assert.deepEqual(sortPictures([file('report.pdf', 'application/pdf'), picture], 0), {
    take: [picture],
    problem: '“report.pdf” is not a picture Axiom can read. It takes PNG, JPEG, WebP or GIF.',
  })
  assert.equal(sortPictures([file('mystery', '')], 0).problem, '“mystery” is not a picture Axiom can read. It takes PNG, JPEG, WebP or GIF.')
  assert.equal(sortPictures([file('drawing.svg', 'image/svg+xml')], 0).take.length, 0)
})

test('an iPhone photo is left out, with what to do about it', () => {
  const told = '“IMG_0001.HEIC” is an iPhone HEIC photo, which Axiom can’t read yet. Export it as JPEG and attach that.'
  assert.deepEqual(sortPictures([file('IMG_0001.HEIC', 'image/heic')], 0), { take: [], problem: told })
  assert.equal(sortPictures([file('IMG_0001.HEIC', '')], 0).problem, told, 'some browsers give a HEIC no kind at all')
  assert.match(sortPictures([file('shot.heif', 'image/heif')], 0).problem ?? '', /HEIC photo/)
})

test('a picture of exactly twenty megabytes is taken, and a larger one is not', () => {
  const just = file('just.png', 'image/png', 20 * MB)
  assert.deepEqual(sortPictures([just], 0), { take: [just], problem: null })
  assert.deepEqual(sortPictures([file('big.png', 'image/png', 20 * MB + 1)], 0), { take: [], problem: '“big.png” is larger than 20 MB.' })
})

test('a message takes four pictures: the rest are left out', () => {
  const [a, b] = [file('a.png', 'image/png'), file('b.png', 'image/png')]
  assert.deepEqual(sortPictures([a, b], 3), { take: [a], problem: 'A message takes up to 4 pictures.' })
  assert.deepEqual(sortPictures([a], 4), { take: [], problem: 'A message takes up to 4 pictures.' })
  assert.deepEqual(sortPictures([a, b], 2), { take: [a, b], problem: null })
})

test('when several things are wrong, the first is the one said', () => {
  const offered = [file('notes.txt', 'text/plain'), file('big.png', 'image/png', 30 * MB), file('ok.png', 'image/png')]
  assert.deepEqual(sortPictures(offered, 3), {
    take: [offered[2]],
    problem: '“notes.txt” is not a picture Axiom can read. It takes PNG, JPEG, WebP or GIF.',
  })
  // A file that would be refused anyway does not use up one of the four places.
  assert.deepEqual(sortPictures([offered[1], offered[2]], 3).take, [offered[2]])
})

// ---------- uploading what waits in the message box ----------

const waiting = (id: number, name: string, saved?: string): Attachment => ({ id, file: new File(['x'], name, { type: 'image/png' }), url: `blob:${id}`, saved })

test('the pictures are uploaded in order, and each name is reported as it comes', async () => {
  const uploaded: string[] = []
  const reported: [number, string][] = []
  const names = await savePictures(
    [waiting(1, 'a.png'), waiting(2, 'b.png')],
    async (picture) => (uploaded.push(picture.name), `uploads/${picture.name}`),
    (id, name) => reported.push([id, name]),
  )
  assert.deepEqual(names, ['uploads/a.png', 'uploads/b.png'])
  assert.deepEqual(uploaded, ['a.png', 'b.png'])
  assert.deepEqual(reported, [[1, 'uploads/a.png'], [2, 'uploads/b.png']])
})

test('a picture that was uploaded already is not uploaded again', async () => {
  const uploaded: string[] = []
  const names = await savePictures(
    [waiting(1, 'a.png', 'uploads/a-1a2b3c.png'), waiting(2, 'b.png')],
    async (picture) => (uploaded.push(picture.name), `uploads/${picture.name}`),
    () => {},
  )
  assert.deepEqual(names, ['uploads/a-1a2b3c.png', 'uploads/b.png'])
  assert.deepEqual(uploaded, ['b.png'])
})

test('the first upload that fails stops the rest, and what was saved before it stays reported', async () => {
  const reported: number[] = []
  const tried: string[] = []
  await assert.rejects(
    savePictures(
      [waiting(1, 'a.png'), waiting(2, 'b.png'), waiting(3, 'c.png')],
      async (picture) => {
        tried.push(picture.name)
        if (picture.name === 'b.png') throw new Error('That picture is larger than 20 MB.')
        return `uploads/${picture.name}`
      },
      (id) => reported.push(id),
    ),
    { message: '“b.png”: That picture is larger than 20 MB.' },
  )
  assert.deepEqual(tried, ['a.png', 'b.png'])
  assert.deepEqual(reported, [1])
})

test('when one of several pictures is refused, the sentence says which', async () => {
  const refuse = async (picture: File) => {
    if (picture.name === 'notes.png') throw new Error('That file is not a picture Axiom can read. It takes PNG, JPEG, WebP or GIF.')
    return `uploads/${picture.name}`
  }
  await assert.rejects(savePictures([waiting(1, 'a.png'), waiting(2, 'notes.png')], refuse, () => {}), {
    message: '“notes.png”: That file is not a picture Axiom can read. It takes PNG, JPEG, WebP or GIF.',
  })
  // Alone, "that file" can only be the one.
  await assert.rejects(savePictures([waiting(2, 'notes.png')], refuse, () => {}), {
    message: 'That file is not a picture Axiom can read. It takes PNG, JPEG, WebP or GIF.',
  })
})

test('with nothing waiting, nothing is uploaded', async () => {
  assert.deepEqual(await savePictures([], async () => assert.fail('nothing to upload'), () => {}), [])
})

// ---------- what is pasted ----------

test('a pasted picture is attached: a screenshot, a picture copied from a page, a picture file copied in Finder', () => {
  const shot = { type: 'image/png' }
  assert.deepEqual(pastedPictures([shot], '', ''), [shot], 'a screenshot carries nothing else')
  assert.deepEqual(pastedPictures([shot], '', '<img src="https://example.com/a.png">'), [shot], 'a picture copied from a page carries its tag and no words')
  assert.deepEqual(pastedPictures([shot], 'garden.png', ''), [shot], 'a file copied in Finder carries its name')
  assert.deepEqual(pastedPictures([shot], 'https://example.com/a.png', '<meta charset="utf-8"><style>img { border: 0 }</style><img src="https://example.com/a.png">'), [shot], 'styling and an address are not words to paste')
})

test('a copy from a spreadsheet or a document pastes its words: the picture of them is left', () => {
  assert.deepEqual(pastedPictures([{ type: 'image/png' }], 'Lagos\t29', '<table><tr><td>Lagos</td><td>29</td></tr></table>'), [])
})

test('words alone, and files that are not pictures, attach nothing', () => {
  assert.deepEqual(pastedPictures([], 'hello', ''), [])
  assert.deepEqual(pastedPictures([{ type: 'application/pdf' }, { type: '' }], '', ''), [])
})

// ---------- the turn a message opens ----------

test('a message with words opens a turn exactly as before', () => {
  assert.deepEqual(openTurn('  hello  ', [], 5), { user: 'hello', events: [], started: 5 })
  assert.deepEqual(Object.keys(openTurn('hello', [], 5)!), ['user', 'events', 'started'])
})

test('a message with pictures opens a turn that holds them, with or without words', () => {
  assert.deepEqual(openTurn('What plant is this?', ['uploads/a.png'], 5), { user: 'What plant is this?', pictures: ['uploads/a.png'], events: [], started: 5 })
  assert.deepEqual(openTurn('   ', ['uploads/a.png', 'uploads/b.jpg'], 5), { user: '', pictures: ['uploads/a.png', 'uploads/b.jpg'], events: [], started: 5 })
})

test('with neither words nor pictures there is nothing to send', () => {
  assert.equal(openTurn('', [], 5), null)
  assert.equal(openTurn('  \n ', [], 5), null)
})

// ---------- one upload at a time ----------

test('while pictures are on their way, a second Enter starts nothing', () => {
  const gate = oneAtATime()
  assert.equal(gate.begin(), true)
  assert.equal(gate.begin(), false, 'the first upload is still under way')
  gate.end()
  assert.equal(gate.begin(), true, 'and once it is over the next message can go')
})
