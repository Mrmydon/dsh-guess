// Concatenate the client sources into the single bundle DSH loads:
//   src/client.head.js  +  "\n;"  +  src/ghost.js  +  src/client.body.js
// The leading ";" guards the injected ghost layer against an unterminated
// previous statement. client.js is committed so users never need to build.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const read = (name) => readFileSync(join(root, name), 'utf8')

const head = read('src/client.head.js')
const ghost = read('src/ghost.js')
const body = read('src/client.body.js')
const out = head + '\n;' + ghost + body
writeFileSync(join(root, 'client.js'), out)
console.log(`client.js written: ${out.length} chars`)
