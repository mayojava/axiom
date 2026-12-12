// react-markdown hands each custom component the syntax-tree node it came from ("hast").
// These helpers read text and children from that tree without pulling in its type package.

export type HNode = {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HNode[]
}

export const asNode = (n: unknown) => n as HNode | undefined

/** All text inside a node, flattened. */
export function textOf(n?: HNode): string {
  if (!n) return ''
  if (n.type === 'text') return n.value ?? ''
  return (n.children ?? []).map(textOf).join('')
}

/** Direct child elements, optionally only those with a given tag. */
export function elements(n: HNode | undefined, tag?: string): HNode[] {
  return (n?.children ?? []).filter((c) => c.type === 'element' && (!tag || c.tagName === tag))
}
