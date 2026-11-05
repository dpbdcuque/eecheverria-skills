#!/usr/bin/env node
// Convierte documentos a Markdown con markitdown, junto al original y sin pisar nada.
//
//   node convertir.mjs "<archivo>" ["<archivo>" ...] [--imagenes]
//
// Por cada archivo escribe "<nombre>.md" en la misma carpeta y reporta líneas,
// diapositivas, tablas e imágenes referenciadas, para decidir cómo leerlo sin
// cargarlo entero. Si el .md ya existe, no lo toca.
//
// --imagenes extrae las imágenes de un .pptx, .docx o .xlsx a "<nombre>_imagenes/".
// markitdown no las convierte: solo deja ![alt](ImageN.jpg), con el nombre de la
// figura y no el del archivo. En un .pptx cada imagen sale con el número de la
// primera diapositiva donde aparece (d03-image5.png), contado en el orden de la
// presentación, el mismo de los <!-- Slide number: N --> del Markdown.
//
// Sin dependencias: Node 18+ y markitdown en el PATH (lo instala la skill con uv).

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'

const argumentos = process.argv.slice(2)
const conImagenes = argumentos.includes('--imagenes')
const archivos = argumentos.filter((a) => !a.startsWith('--'))

if (archivos.length === 0) {
  console.error('Uso: node convertir.mjs "<archivo>" ["<archivo>" ...] [--imagenes]')
  process.exit(1)
}

const version = spawnSync('markitdown', ['--version'], { encoding: 'utf8' })
if (version.error || version.status !== 0) {
  console.error(
    'No encuentro markitdown en el PATH. Instálalo con el paso 1 de la skill (uv tool install ...);\n' +
      'si ya lo instalaste, abre una terminal nueva o corre `uv tool update-shell`.'
  )
  process.exit(1)
}

const CARPETA_MEDIA = { '.pptx': 'ppt/media/', '.docx': 'word/media/', '.xlsx': 'xl/media/' }
const resumen = []
let huboErrores = false

for (const archivo of archivos) {
  const origen = resolve(archivo)
  const extension = extname(origen).toLowerCase()
  const salida = join(dirname(origen), `${basename(origen, extname(origen))}.md`)
  const fila = { archivo: basename(origen), salida: basename(salida), estado: '' }
  resumen.push(fila)

  if (!existsSync(origen)) {
    fila.estado = 'no existe'
    huboErrores = true
    continue
  }
  if (extension === '.md') {
    fila.estado = 'ya es Markdown'
    continue
  }

  if (existsSync(salida)) {
    fila.estado = 'el .md ya existía: no lo toqué'
  } else {
    const r = spawnSync('markitdown', [origen, '-o', salida], { encoding: 'utf8' })
    if (r.status !== 0 || !existsSync(salida)) {
      fila.estado = `falló: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`
      huboErrores = true
      continue
    }
    fila.estado = 'convertido'
  }

  Object.assign(fila, contar(readFileSync(salida, 'utf8')))
  if (fila.conTexto < 5) {
    fila.estado += extension === '.pdf' ? ' · casi vacío: ¿PDF escaneado?' : ' · casi vacío'
  }

  if (conImagenes && CARPETA_MEDIA[extension]) {
    try {
      fila.imagenes = extraerImagenes(origen, extension)
    } catch (error) {
      fila.imagenes = `no se pudieron extraer: ${error.message}`
      huboErrores = true
    }
  }
}

for (const f of resumen) {
  console.log(`\n${f.archivo} → ${f.salida}: ${f.estado}`)
  if (f.lineas !== undefined) {
    const partes = [`${f.lineas} líneas`]
    if (f.diapositivas) partes.push(`${f.diapositivas} diapositivas`)
    partes.push(`${f.tablas} tablas`, `${f.referencias} imágenes referenciadas`)
    console.log(`  ${partes.join(' · ')}`)
  }
  if (f.imagenes) console.log(`  ${f.imagenes}`)
}

process.exit(huboErrores ? 2 : 0)

function contar(markdown) {
  const lineas = markdown.split('\n')
  return {
    lineas: lineas.length,
    conTexto: lineas.filter((l) => l.trim()).length,
    diapositivas: lineas.filter((l) => /^<!-- Slide number: \d+ -->/.test(l)).length,
    // Una fila separadora (|---|---|) por tabla.
    tablas: lineas.filter((l) => /^\|(\s*:?-{3,}:?\s*\|)+\s*$/.test(l)).length,
    referencias: (markdown.match(/!\[/g) ?? []).length,
  }
}

function extraerImagenes(origen, extension) {
  const destino = join(dirname(origen), `${basename(origen, extname(origen))}_imagenes`)
  if (existsSync(destino)) return `la carpeta ${basename(destino)} ya existía: no la toqué`

  const zip = leerZip(readFileSync(origen))
  const prefijo = CARPETA_MEDIA[extension]
  const medios = zip.nombres.filter((n) => n.startsWith(prefijo) && !n.endsWith('/'))
  if (medios.length === 0) return 'no trae imágenes'

  const diapositivas = extension === '.pptx' ? diapositivasPorImagen(zip) : new Map()
  mkdirSync(destino)
  let repetidas = 0
  for (const nombre of medios) {
    const archivo = nombre.slice(prefijo.length)
    const lista = diapositivas.get(archivo) ?? []
    if (lista.length > 1) repetidas++
    const final = lista.length ? `d${String(lista[0]).padStart(2, '0')}-${archivo}` : archivo
    writeFileSync(join(destino, final), zip.leer(nombre))
  }
  let texto = `${medios.length} imágenes en ${basename(destino)}/`
  if (repetidas) texto += ` (${repetidas} se repiten en varias diapositivas: logos o fondos)`
  return texto
}

// Imagen de ppt/media → diapositivas donde aparece, en el orden de la presentación.
function diapositivasPorImagen(zip) {
  const relaciones = (ruta) => {
    const xml = zip.leer(ruta)?.toString('utf8') ?? ''
    const mapa = new Map()
    for (const [elemento] of xml.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = elemento.match(/\bId="([^"]+)"/)?.[1]
      const destino = elemento.match(/\bTarget="([^"]+)"/)?.[1]
      if (id && destino) mapa.set(id, destino)
    }
    return mapa
  }

  const presentacion = zip.leer('ppt/presentation.xml')?.toString('utf8') ?? ''
  const relPresentacion = relaciones('ppt/_rels/presentation.xml.rels')
  const orden = [...presentacion.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
    .map(([, id]) => relPresentacion.get(id))
    .filter(Boolean)
    .map((destino) => destino.replace(/^\/?(ppt\/)?/, ''))

  const resultado = new Map()
  orden.forEach((diapositiva, i) => {
    const rels = `ppt/${dirname(diapositiva)}/_rels/${basename(diapositiva)}.rels`
    for (const destino of relaciones(rels).values()) {
      const media = destino.match(/media\/([^/]+)$/)?.[1]
      if (!media) continue
      const lista = resultado.get(media) ?? []
      if (!lista.includes(i + 1)) lista.push(i + 1)
      resultado.set(media, lista)
    }
  })
  return resultado
}

// Lector mínimo de zip (los .docx, .pptx y .xlsx lo son): directorio central,
// entradas guardadas (0) o comprimidas con deflate (8). Sin zip64.
function leerZip(buffer) {
  let fin = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      fin = i
      break
    }
  }
  if (fin < 0) throw new Error('no es un archivo zip')

  const total = buffer.readUInt16LE(fin + 10)
  let p = buffer.readUInt32LE(fin + 16)
  if (total === 0xffff || p === 0xffffffff) throw new Error('zip64 no soportado')

  const entradas = new Map()
  for (let n = 0; n < total; n++) {
    if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error('directorio central dañado')
    const largoNombre = buffer.readUInt16LE(p + 28)
    entradas.set(buffer.toString('utf8', p + 46, p + 46 + largoNombre), {
      metodo: buffer.readUInt16LE(p + 10),
      comprimido: buffer.readUInt32LE(p + 20),
      local: buffer.readUInt32LE(p + 42),
    })
    p += 46 + largoNombre + buffer.readUInt16LE(p + 30) + buffer.readUInt16LE(p + 32)
  }

  return {
    nombres: [...entradas.keys()],
    leer(nombre) {
      const e = entradas.get(nombre)
      if (!e) return null
      if (buffer.readUInt32LE(e.local) !== 0x04034b50) throw new Error(`entrada dañada: ${nombre}`)
      const inicio = e.local + 30 + buffer.readUInt16LE(e.local + 26) + buffer.readUInt16LE(e.local + 28)
      const datos = buffer.subarray(inicio, inicio + e.comprimido)
      if (e.metodo === 0) return datos
      if (e.metodo === 8) return inflateRawSync(datos)
      throw new Error(`compresión ${e.metodo} no soportada en ${nombre}`)
    },
  }
}
