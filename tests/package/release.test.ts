import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { SCHEMA, SCHEMA_VERSION } from '../../src/storage/schema.ts'

const SOURCE = path.join(import.meta.dirname, '../../src')
const ENTRIES = ['index.ts', 'node.ts', 'send.ts', 'testing.ts']

/** What each entry of the package exports, types included. */
const exportsOf = (entries: readonly string[]): Record<string, string[]> => {
  const files = entries.map(entry => path.join(SOURCE, entry))
  const options = { allowImportingTsExtensions: true, module: ts.ModuleKind.NodeNext, noEmit: true }
  const program = ts.createProgram(files, options)
  const checker = program.getTypeChecker()

  return Object.fromEntries(
    entries.map((entry, index) => {
      const source = program.getSourceFile(files[index] ?? '')
      const module = source && checker.getSymbolAtLocation(source)
      const names = module ? checker.getExportsOfModule(module).map(({ name }) => name) : []

      return [entry, names.toSorted((one, other) => (one < other ? -1 : 1))]
    })
  )
}

/** A difference here is a decision: `vitest --update` accepts it, and the changelog tells of it. */
describe('what a release promises', () => {
  it('is these names', async () => {
    await expect(JSON.stringify(exportsOf(ENTRIES), null, 2)).toMatchFileSnapshot('../snapshots/exports.json')
  })

  it('is this database, which a later version has to bring along', async () => {
    await expect(SCHEMA).toMatchFileSnapshot(`../snapshots/schema-v${SCHEMA_VERSION}.sql`)
  })
})
