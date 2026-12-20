// Pictures attached to a message: when they can be, which files are taken, and how they are
// uploaded. The backend holds the same limits and checks every file again by its first bytes
// (backend/app/pictures.py); what is here keeps a refusal from needing a round trip.
import type { ServerStatus, Turn } from './types'

/** How many pictures one message takes, and how large each may be. */
export const MAX_PICTURES = 4
export const MAX_PICTURE_MB = 20
/** The kinds of picture Axiom takes, as a browser names them. */
export const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']

/** A picture waiting in the message box. `url` shows it; `saved` is its name in the workspace once it is uploaded. */
export type Attachment = { id: number; file: File; url: string; saved?: string }

/**
 * Whether pictures can be attached. They are off only when the model server says the model is
 * text only: a server that doesn't say, is down, or hasn't answered yet leaves them on.
 */
export function picturesAllowed(model: ServerStatus | undefined): { allowed: boolean; reason: string | null } {
  if (model?.pictures === false) return { allowed: false, reason: `${model.detail} is a text-only model, so it can’t take pictures.` }
  return { allowed: true, reason: null }
}

/** What System status adds beside the chat model, when the model server says what it takes. */
export function picturesNote(model: ServerStatus | undefined): string {
  if (model?.pictures === true) return ' · sees pictures'
  if (model?.pictures === false) return ' · text only'
  return ''
}

/** The paperclip's name, and what its tooltip says: what it does, or why it is off. */
export const ATTACH_NAME = 'Attach pictures'
export function attachTitle(reason: string | null): string {
  return reason ?? `Attach up to ${MAX_PICTURES} pictures. You can also paste one, or drop it on the message box.`
}

const isHeic = (file: { name: string; type: string }) => /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name)

/**
 * Sorts the files offered into those to attach and a sentence about the rest; when several
 * things are wrong, the sentence is about the first. `held` is how many are attached already.
 */
export function sortPictures<F extends { name: string; type: string; size: number }>(offered: F[], held: number): { take: F[]; problem: string | null } {
  const take: F[] = []
  let problem: string | null = null
  const refuse = (sentence: string) => {
    problem ??= sentence
  }
  for (const file of offered) {
    if (isHeic(file)) refuse(`“${file.name}” is an iPhone HEIC photo, which Axiom can’t read yet. Export it as JPEG and attach that.`)
    else if (!PICTURE_TYPES.includes(file.type)) refuse(`“${file.name}” is not a picture Axiom can read. It takes PNG, JPEG, WebP or GIF.`)
    else if (file.size > MAX_PICTURE_MB * 1024 * 1024) refuse(`“${file.name}” is larger than ${MAX_PICTURE_MB} MB.`)
    else if (held + take.length >= MAX_PICTURES) refuse(`A message takes up to ${MAX_PICTURES} pictures.`)
    else take.push(file)
  }
  return { take, problem }
}

/**
 * Uploads the pictures that are not saved yet, in order, and gives every picture's name in the
 * workspace. Each new name is reported through `saved` as it comes, so that after a failure the
 * next try uploads only what is still missing. The first failure stops the rest; with several
 * pictures waiting, its sentence is given the name of the one it is about.
 */
export async function savePictures(held: Attachment[], upload: (picture: File) => Promise<string>, saved: (id: number, name: string) => void): Promise<string[]> {
  const names: string[] = []
  for (const picture of held) {
    let name = picture.saved
    if (!name) {
      try {
        name = await upload(picture.file)
      } catch (error) {
        const why = error instanceof Error ? error.message : 'The picture couldn’t be uploaded.'
        throw new Error(held.length > 1 ? `“${picture.file.name}”: ${why}` : why)
      }
      saved(picture.id, name)
    }
    names.push(name)
  }
  return names
}

/**
 * The pictures in what was pasted, or none when the words are what should be pasted.
 * A copy from a spreadsheet or a document carries its words, formatted, and a picture of them:
 * there the words are wanted. A screenshot carries only itself, a picture copied from a page
 * carries its tag, and a file copied in Finder carries its name: those are attached.
 */
export function pastedPictures<F extends { type: string }>(files: F[], text: string, html: string): F[] {
  const formattedWords = html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, '').trim()
  if (text.trim() && formattedWords) return []
  return files.filter((file) => file.type.startsWith('image/'))
}

/** The turn a message opens on screen, or null when it has neither words nor pictures. */
export function openTurn(text: string, pictures: string[], now: number): Turn | null {
  const user = text.trim()
  if (!user && pictures.length === 0) return null
  return pictures.length > 0 ? { user, pictures, events: [], started: now } : { user, events: [], started: now }
}

/** Lets one thing run at a time: begin() says whether it may start, and end() lets the next one in. */
export function oneAtATime() {
  let running = false
  return {
    begin: () => {
      if (running) return false
      running = true
      return true
    },
    end: () => {
      running = false
    },
  }
}
