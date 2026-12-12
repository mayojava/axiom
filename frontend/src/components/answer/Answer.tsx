import { useMemo } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { collectSources, normUrl, type Source } from '../../lib/citations'
import { asNode, elements, textOf } from '../../lib/hast'
import { isBlockLanguage, renderBlock } from './blocks'
import { DataTable, analyseTable } from './DataTable'
import { Sources } from './Sources'

type Props = { text: string; reads: { ok: Set<string>; failed: Set<string> } }

/** The agent's markdown answer, with citation chips, data tables and rich blocks. */
export function Answer({ text, reads }: Props) {
  const sources = useMemo(() => collectSources(text, reads), [text, reads])
  const byUrl = useMemo(() => new Map(sources.map((s) => [normUrl(s.url), s])), [sources])

  const components = useMemo<Components>(
    () => ({
      // Links: keep the text, add a numbered chip that jumps to the source list.
      a: ({ href, children }) => {
        const src: Source | undefined = href ? byUrl.get(normUrl(href)) : undefined
        const bare = typeof children === 'string' && children === href
        return (
          <>
            <a href={href} target="_blank" rel="noreferrer">
              {bare && src ? src.domain : children}
            </a>
            {src && (
              <a href={href} target="_blank" rel="noreferrer" className="cite" title={src.domain} aria-label={`Source ${src.n}`}>
                {src.n}
              </a>
            )}
          </>
        )
      },

      // Tables: numeric ones become a data grid; anything else stays a normal table.
      table: ({ node, children }) => {
        const data = analyseTable(asNode(node))
        return data ? <DataTable data={data} /> : <table>{children}</table>
      },

      // Fenced blocks: ```stat / ```compare / ```steps become widgets; the rest stay code.
      pre: ({ node, children }) => {
        const code = elements(asNode(node), 'code')[0]
        const classes = (code?.properties?.className as string[] | undefined) ?? []
        const lang = classes.find((c) => c.startsWith('language-'))?.slice('language-'.length) ?? ''
        if (isBlockLanguage(lang)) {
          const block = renderBlock(lang, textOf(code))
          if (block) return <>{block}</>
          // Broken JSON or the wrong shape: show the raw text, labelled, instead of nothing.
          return (
            <div>
              <div className="hud-label mb-1 text-warn">couldn't draw this {lang} block</div>
              <pre>{children}</pre>
            </div>
          )
        }
        return <pre>{children}</pre>
      },
    }),
    [byUrl],
  )

  return (
    <div className="mt-5">
      <div className="answer text-[15px] leading-relaxed break-words">
        <Markdown remarkPlugins={[remarkGfm]} components={components}>
          {text}
        </Markdown>
      </div>
      {sources.length > 0 && <Sources sources={sources} />}
    </div>
  )
}
