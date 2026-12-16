// FASTA in code blocks (```fasta): the language list of the editor's code blocks, source mode and
// exports is CodeMirror's language-data plus this one, so all three color it the same way.
import { languages } from '@codemirror/language-data'
import { LanguageDescription, LanguageSupport, StreamLanguage } from '@codemirror/language'
import { baseTags } from './codestyle.js'

// Nucleotides and IUPAC ambiguity codes. A record whose first sequence line has only these is
// read as DNA/RNA and its bases get colors; anything else (protein) stays plain, since twenty
// amino acid colors would only be noise.
const NUCLEOTIDE = /^[ACGTUNRYKMSWBDHV\-.*\s]*$/i
// one color per base (codestyle.js baseTags): green A, blue C, gold G, purple T/U in Paper, each
// theme's own shades of those token colors elsewhere
const BASE = { a: 'baseA', c: 'baseC', g: 'baseG', t: 'baseT', u: 'baseT' }

const fasta = StreamLanguage.define({
  name: 'fasta',
  startState: () => ({ kind: null, header: null }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (stream.sol()) {
      state.header = null
      const c = stream.peek()
      if (c === '>') {
        stream.next()
        state.header = 'id'
        state.kind = null // a new record decides its kind again
        return 'operator'
      }
      if (c === ';') {
        // old-style comment line
        stream.skipToEnd()
        return 'comment'
      }
      if (state.kind == null && /\S/.test(stream.string)) state.kind = NUCLEOTIDE.test(stream.string) ? 'nt' : 'aa'
    }
    if (state.header === 'id') {
      state.header = 'desc'
      if (stream.match(/^\S+/)) return 'variableName.function'
    }
    if (state.header === 'desc') {
      if (stream.eatSpace()) return null
      stream.skipToEnd()
      return 'comment'
    }
    if (stream.eatSpace()) return null
    const ch = stream.next()
    if (ch === '-' || ch === '.' || ch === '*') {
      stream.eatWhile(/[-.*]/)
      return 'operator'
    }
    if (!/[A-Za-z]/.test(ch)) {
      stream.eatWhile(/[^A-Za-z\s\-.*]/)
      return 'invalid'
    }
    if (state.kind !== 'nt') {
      stream.eatWhile(/[A-Za-z]/)
      return null
    }
    // a run of the same base is one token, so long sequences stay cheap to highlight
    const lower = ch.toLowerCase()
    stream.eatWhile((c) => c.toLowerCase() === lower)
    return BASE[lower] || null // N and other ambiguity codes stay plain
  },
  tokenTable: { baseA: baseTags.a, baseC: baseTags.c, baseG: baseTags.g, baseT: baseTags.t },
  languageData: { commentTokens: { line: ';' } },
})

export const fastaLanguage = LanguageDescription.of({
  name: 'FASTA',
  alias: ['fasta', 'fa', 'fas', 'fna', 'ffn', 'faa', 'frn', 'mpfa'],
  extensions: ['fasta', 'fa', 'fas', 'fna', 'ffn', 'faa', 'frn', 'mpfa'],
  support: new LanguageSupport(fasta),
})

export const codeLanguages = [...languages, fastaLanguage]
