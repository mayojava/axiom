import { useCallback, useEffect, useRef, useState } from 'react'
import { sortPictures, type Attachment } from '../lib/pictures'

/**
 * The pictures waiting in the message box.
 * - add(files): takes the ones Axiom can read, up to the limit, and says in `problem` why any was left out
 * - remove(...ids): takes pictures out, by the ✕ or because they went with a message, and
 *   clears `problem`
 * - clear(): empties the box
 * - saved(id, name): notes the name a picture was uploaded under, so it is not uploaded twice
 * - current(): the list as it is this instant, for an upload that starts between two renders
 * Each picture is shown through a URL the browser keeps alive until it is given back, so every
 * way out of the list gives it back.
 */
export function usePictures() {
  const [held, setHeld] = useState<Attachment[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const list = useRef<Attachment[]>([]) // what `held` will be after the next render
  const nextId = useRef(1)

  const keep = useCallback((next: Attachment[]) => {
    list.current = next
    setHeld(next)
  }, [])

  const add = useCallback((offered: File[]) => {
    const { take, problem: left } = sortPictures(offered, list.current.length)
    setProblem(left)
    if (take.length === 0) return
    keep([...list.current, ...take.map((file) => ({ id: nextId.current++, file, url: URL.createObjectURL(file) }))])
  }, [keep])

  const remove = useCallback((...ids: number[]) => {
    const out = list.current.filter((picture) => ids.includes(picture.id))
    for (const picture of out) URL.revokeObjectURL(picture.url)
    if (out.length > 0) keep(list.current.filter((picture) => !ids.includes(picture.id)))
    setProblem(null) // whatever was said about a picture was said about the box as it was
  }, [keep])

  const clear = useCallback(() => remove(...list.current.map((picture) => picture.id)), [remove])

  const saved = useCallback((id: number, name: string) => {
    keep(list.current.map((picture) => (picture.id === id ? { ...picture, saved: name } : picture)))
  }, [keep])

  const current = useCallback(() => list.current, [])

  // Whatever still waits when the page is left.
  useEffect(() => () => {
    for (const picture of list.current) URL.revokeObjectURL(picture.url)
  }, [])

  return { held, problem, setProblem, add, remove, clear, saved, current }
}
