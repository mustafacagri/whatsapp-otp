import qualityGate from 'ai-quality-gate/src/eslint/config.mjs'
import * as vocabulary from './src/meta/vocabulary.ts'
import * as constants from './src/shared/constants.ts'

/** Where words get their names. */
const DEFINITIONS = ['src/shared/constants.ts', 'src/meta/vocabulary.ts', 'src/storage/schema.ts']
const SOURCE = 'src/**/*.ts'
const TESTS = 'tests/**/*.ts'
const EXAMPLES = 'examples/**/*.js'
const CONFIG = '*.config.*'
const EVERYWHERE = [SOURCE, TESTS, EXAMPLES, CONFIG]
const EXPRESSIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression'])
const FUNCTIONS = new Set([...EXPRESSIONS, 'FunctionDeclaration', 'MethodDefinition'])
const WRAPPERS = new Set(['TSAsExpression', 'TSSatisfiesExpression'])
const TYPES = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration'])
const BLOCK = 'block-like'

/** A guard on one line is a block to the reader as well. */
const BLOCKS = [BLOCK, 'do', 'for', 'if', 'switch', 'throw', 'try', 'while']
const MULTILINE = [BLOCK, 'multiline-const', 'multiline-expression', 'multiline-let']
const SENTENCE = /\s/
const TOO_COMMON = /^(?:.?|\d\d)$/

/** The texts of the panel, by their keys. */
const TEXTS = new Set(['en', 'tr'])

/** Long lists of names that have no order of their own. */
const ALPHABETICAL = new Set(['COLUMN', 'HEADER', 'ICON', 'SHARED_OPTIONS'])

const isTypeofCheck = ({ parent }) =>
  parent.type === 'BinaryExpression' &&
  [parent.left, parent.right].some(side => side.type === 'UnaryExpression' && side.operator === 'typeof')

/** A translation key is the name of a text, and an unknown one does not compile. */
const isTranslationKey = ({ parent }) =>
  (parent.type === 'CallExpression' && (parent.callee.name ?? parent.callee.property?.name) === 't') ||
  (parent.type === 'MemberExpression' && TEXTS.has(parent.object.name))

const isInType = ancestors => ancestors.some(({ type }) => type.startsWith('TS') && type.endsWith('Type'))

/** Words that name nothing of ours. */
const isExempt = (node, { sourceCode }) =>
  isTypeofCheck(node) || isTranslationKey(node) || isInType(sourceCode.getAncestors(node))

/** Inside a function, a word must be a named constant. Sentences for people and `typeof` checks are not magic. */
const noMagicStrings = {
  meta: { type: 'suggestion', schema: [], messages: { magic: 'Magic string {{raw}}: give it a name.' } },
  create: context => ({
    Literal(node) {
      if (typeof node.value !== 'string' || node.value === '' || SENTENCE.test(node.value)) return

      const ancestors = context.sourceCode.getAncestors(node)

      if (!ancestors.some(({ type }) => FUNCTIONS.has(type))) return

      if (node.parent.type === 'ImportExpression') return

      if (isExempt(node, context)) return

      context.report({ node, messageId: 'magic', data: { raw: node.raw } })
    }
  })
}

/** A test may show a value where it is used. One that it needs twice has a meaning, and so gets a name. */
const noRepeatedStrings = {
  meta: { type: 'suggestion', schema: [], messages: { repeated: '{{raw}} is here more than once: give it a name.' } },
  create: context => {
    const places = new Map()

    return {
      Literal(node) {
        const { value, parent } = node

        if (typeof value !== 'string' || value === '' || parent.type === 'ImportDeclaration') return

        if (isExempt(node, context)) return

        const nodes = places.get(value)

        if (nodes) nodes.push(node)
        else places.set(value, [node])
      },
      'Program:exit'() {
        for (const nodes of places.values())
          if (nodes.length > 1)
            for (const node of nodes) context.report({ node, messageId: 'repeated', data: { raw: node.raw } })
      }
    }
  }
}

const textsIn = value => {
  if (value instanceof Set) return [...value]

  return value !== null && typeof value === 'object' ? Object.values(value).flatMap(item => textsIn(item)) : value
}

/** Every word named in constants.ts or vocabulary.ts. One letter, or a number below a hundred, could mean anything. */
const NAMED = new Set(
  textsIn({ constants, vocabulary }).filter(value => typeof value === 'string' && !TOO_COMMON.test(value))
)

/** A word named in one of those files must not be typed again, anywhere, tests included. */
const useConstant = {
  meta: { type: 'suggestion', schema: [], messages: { named: '{{raw}} has a named constant: use it.' } },
  create: context => ({
    Literal(node) {
      if (!NAMED.has(node.value) || isExempt(node, context)) return

      context.report({ node, messageId: 'named', data: { raw: node.raw } })
    }
  })
}

/** What an `export` holds, or the statement itself. */
const heldBy = statement => statement.declaration ?? statement

const unwrapped = node => (WRAPPERS.has(node?.type) ? unwrapped(node.expression) : node)

const variablesOf = node => (node.type === 'VariableDeclaration' ? node.declarations.filter(({ init }) => init) : [])

const isFunction = ({ init }) => EXPRESSIONS.has(unwrapped(init).type)

const isDefinition = node => TYPES.has(node.type) || variablesOf(node).length > 0

const namesIn = node => [node, ...variablesOf(node)].flatMap(({ id }) => id?.name ?? [])

/** Constants come first, then types, then functions. A constant that is made with the help of a function follows it. */
const definitionsFirst = {
  meta: {
    type: 'layout',
    schema: [],
    messages: { late: '{{name}} belongs above the functions.', type: '{{name}} belongs above the types.' }
  },
  create: context => {
    const helpers = new Set()

    const usesHelper = ({ init }) =>
      context.sourceCode.getTokens(init).some(({ type, value }) => type === 'Identifier' && helpers.has(value))

    /** Whether it has to stay among the functions. */
    const isWorking = node =>
      node.type === 'ClassDeclaration' || variablesOf(node).some(item => isFunction(item) || usesHelper(item))

    return {
      Program({ body }) {
        const nodes = body.map(statement => heldBy(statement))
        const firstType = nodes.findIndex(({ type }) => TYPES.has(type))

        for (const [index, node] of nodes.entries()) {
          const names = namesIn(node)
          const data = { name: names.join(', ') }

          if (isWorking(node)) for (const name of names) helpers.add(name)
          else if (helpers.size > 0 && isDefinition(node)) context.report({ node, messageId: 'late', data })
          else if (firstType !== -1 && index > firstType && variablesOf(node).length > 0)
            context.report({ node, messageId: 'type', data })
        }
      }
    }
  }
}

const isOneLine = ({ loc }) => loc.start.line === loc.end.line

const isShortConstant = statement => heldBy(statement).type === 'VariableDeclaration' && isOneLine(statement)

const holdsFunction = statement => variablesOf(heldBy(statement)).some(item => isFunction(item))

/** A module's lines of one statement each that are no declarations: imports and what is passed on. */
const isPassedOn = ({ source }) => Boolean(source)

/**
 * Constants of one line stand together; a function, or one with a comment of its own, begins a new paragraph. At the top
 * of a file every other declaration is a paragraph too.
 */
const paragraphs = {
  meta: {
    type: 'layout',
    fixable: 'whitespace',
    schema: [],
    messages: { apart: 'Begin a new paragraph here.', together: 'These belong together.' }
  },
  create: context => {
    const { sourceCode } = context

    const compare = (previous, next, isTop) => {
      const areShort = [previous, next].every(statement => isShortConstant(statement))

      if (!areShort && (!isTop || [previous, next].every(statement => isPassedOn(statement)))) return

      const comment = sourceCode.getCommentsBefore(next).find(({ loc }) => loc.start.line > previous.loc.end.line)
      const start = comment ?? next
      const isApart = start.loc.start.line - previous.loc.end.line > 1

      const shouldBeApart =
        !areShort || comment !== undefined || [previous, next].some(statement => holdsFunction(statement))

      if (isApart === shouldBeApart) return

      const indent = ' '.repeat(start.loc.start.column)
      const end = sourceCode.getTokenBefore(start, { includeComments: true }).range[1]

      context.report({
        node: next,
        messageId: shouldBeApart ? 'apart' : 'together',
        fix: fixer => fixer.replaceTextRange([end, start.range[0]], `${shouldBeApart ? '\n\n' : '\n'}${indent}`)
      })
    }

    const visit = ({ type, body }) => {
      for (const [index, statement] of body.entries())
        if (index > 0) compare(body[index - 1], statement, type === 'Program')
    }

    return { Program: visit, BlockStatement: visit }
  }
}

const sortedNames = {
  meta: { type: 'layout', schema: [], messages: { order: '{{name}} comes too late in {{list}}.' } },
  create: context => ({
    VariableDeclarator({ id, init }) {
      const { type, properties } = unwrapped(init) ?? {}

      if (!ALPHABETICAL.has(id.name) || type !== 'ObjectExpression') return

      // A quoted name is a value, and a spread has none.
      const names = properties.map(({ key }) => key?.name ?? key?.value)

      for (const [index, name] of names.entries())
        if (names[index - 1] > name)
          context.report({ node: properties[index], messageId: 'order', data: { name, list: id.name } })
    }
  })
}

export default [
  ...qualityGate,
  {
    files: [SOURCE, TESTS],
    ignores: DEFINITIONS,
    plugins: { named: { rules: { 'use-constant': useConstant } } },
    rules: { 'named/use-constant': 'error' }
  },
  {
    files: EVERYWHERE,
    rules: {
      'import/first': 'error',
      'import/newline-after-import': 'error',
      'import/order': [
        'error',
        {
          groups: ['builtin', 'external', 'parent', ['sibling', 'index']],
          alphabetize: { order: 'asc', caseInsensitive: true },
          named: { enabled: true, types: 'types-last' },
          'newlines-between': 'never'
        }
      ],
      'func-style': ['error', 'expression'],
      'padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: '*', next: ['return', ...BLOCKS] },
        { blankLine: 'always', prev: [...BLOCKS, 'const', 'let'], next: '*' },
        { blankLine: 'any', prev: ['const', 'let', 'export'], next: ['const', 'let', 'export'] },
        { blankLine: 'always', prev: 'expression', next: ['const', 'let'] },
        { blankLine: 'always', prev: MULTILINE, next: '*' },
        { blankLine: 'always', prev: '*', next: MULTILINE }
      ]
    }
  },
  {
    files: EVERYWHERE,
    plugins: { layout: { rules: { 'definitions-first': definitionsFirst, paragraphs, 'sorted-names': sortedNames } } },
    rules: { 'layout/paragraphs': 'error', 'layout/sorted-names': 'error' }
  },
  {
    files: [SOURCE, TESTS, CONFIG],
    rules: { 'layout/definitions-first': 'error' }
  },
  {
    files: [SOURCE],
    plugins: { local: { rules: { 'no-magic-strings': noMagicStrings } } },
    rules: { 'local/no-magic-strings': 'error' }
  },
  {
    files: [TESTS],
    plugins: { local: { rules: { 'no-repeated-strings': noRepeatedStrings } } },
    rules: { 'local/no-repeated-strings': 'error' }
  }
]
