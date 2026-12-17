// Lets `node --test` load this project's TypeScript the way Vite does: the sources import
// each other without a file extension ('./detail'), which Node will not resolve on its own.
// Loaded with `node --import ./tests/resolve.mjs` (see the "test" script in package.json).
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (error) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../')
      if (relative && !/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(`${specifier}.ts`, context)
      throw error
    }
  },
})
