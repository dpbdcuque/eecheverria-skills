---
name: markitdown
description: >-
  Convierte documentos (Word .docx, PowerPoint .pptx, Excel .xlsx, PDF, HTML, CSV) a Markdown con
  markitdown de Microsoft, en local, para leerlos sin gastar contexto: requerimientos, DERCAS,
  presentaciones, mockups, actas. Instala la herramienta aislada con uv y la cuarentena de 7 días,
  convierte junto al original sin pisar nada, reporta diapositivas, tablas e imágenes, y extrae las
  imágenes cuando importan. Actívate SIEMPRE que el usuario comparta o mencione un .docx, .pptx,
  .xlsx o .pdf para leerlo, resumirlo o sacar requerimientos, o diga "transforma estos documentos",
  "lee este Word/PowerPoint", "pásalo a markdown" o "usa markitdown". Lo convertido alimenta a
  eecheverria-idea-refine y eecheverria-write-user-story. No la uses para crear ni editar documentos
  de Office.
---

# Documentos a Markdown (markitdown)

Un `.pptx` o un `.docx` no se puede leer directo, y abrirlo a pedazos gasta contexto sin mostrar su
estructura. [markitdown](https://github.com/microsoft/markitdown) lo convierte en local a Markdown:
títulos, listas, tablas y una marca por diapositiva. Así se lee por partes y se busca con `Grep`
como cualquier archivo de texto.

## Skill viva — no te auto-edites

Documento vivo del usuario Erick Echeverría (personal `erickecheverria77@outlook.com`; trabajo `eecheverria@paloblanco.com`). Si detectas algo que mejoraría la skill, propónselo y pregúntale antes de editarla. Aplicarla al trabajo del usuario es tu tarea normal y no requiere preguntar.

## Cuándo NO usarla

- **Crear o editar** un Word, PowerPoint o Excel: eso es de las skills de documentos de Office.
- **El diseño importa más que el texto** (maquetación, colores, una pantalla dibujada como imagen):
  mira las imágenes (paso 4) o el documento original.
- **Un PDF escaneado** (imágenes sin texto): markitdown no hace OCR en local. Dilo; no lo mandes a un
  servicio externo para resolverlo (regla 1).

## Reglas

1. **Todo en local.** markitdown puede mandar el documento a Azure Document Intelligence (`-d`),
   a Content Understanding (`--use-cu`) o a plugins con un LLM (`-p`). No uses esas opciones sin
   permiso explícito del usuario: los documentos de trabajo suelen ser confidenciales y salen de la
   máquina.
2. **No pises nada.** El Markdown va junto al original, con el mismo nombre y `.md`. Si ya existe, no
   se sobrescribe: el script lo salta y lo dice.
3. **No cargues el documento entero de oficio.** Mira primero el resumen del script (líneas,
   diapositivas, tablas). Saca el índice con `Grep` (`^#`, `^<!-- Slide number`) y lee por partes con
   `offset`/`limit`. Para varios documentos o uno muy largo (más de ~1,500 líneas), lanza un subagente
   con una pregunta concreta y quédate con su respuesta.
4. **Las imágenes no se convierten.** markitdown solo deja `![alt](ImageN.jpg)`, con el nombre de la
   figura y no el del archivo. Si importan (mockups, diagramas, capturas), extráelas (paso 4) y mira
   solo las que hagan falta.
5. **Reporta lo que salió.** Si una conversión falla o queda casi vacía, dilo; no la des por buena.

## Paso 1 · Instalar (una vez por computadora)

`markitdown --version` dice si ya está. Si no:

1. **Elige la versión.** Que sea la última publicada hace **7 días o más**
   (https://pypi.org/project/markitdown/#history). Es la cuarentena anti-supply-chain del equipo.
2. **Instálala aislada con `uv`**, sin tocar el Python del sistema:

   ```bash
   uv tool install "markitdown[docx,pptx,xlsx,pdf]==[versión]" --exclude-newer [fecha de hoy menos 7 días, AAAA-MM-DD]
   ```

   `--exclude-newer` aplica la misma cuarentena a sus dependencias. Agrega extras solo si hacen falta:
   `xls` (Excel viejo) u `outlook` (`.msg`). Evita `all`, que trae los conectores de Azure, audio y
   YouTube.
3. **Si el comando no aparece**, abre una terminal nueva o corre `uv tool update-shell`: `uv` deja el
   ejecutable en `~/.local/bin`.

Si no hay `uv`, dilo y propón instalarlo (https://docs.astral.sh/uv/getting-started/installation/);
no lo instales sin confirmación. Para actualizar markitdown, repite el paso con la versión nueva.

## Paso 2 · Convertir

El script vive en el directorio base de esta skill. Pásale los archivos con comillas, porque es
habitual que los nombres tengan espacios:

```bash
node "[base-de-la-skill]/scripts/convertir.mjs" "[archivo1.pptx]" "[archivo2.docx]"
```

Por cada archivo escribe `[nombre].md` en la misma carpeta y reporta líneas, diapositivas, tablas e
imágenes referenciadas. Termina con código 2 si alguno falló. Sin el script, el equivalente es
`markitdown "[archivo]" -o "[archivo].md"`.

Para encontrar lo que el usuario acaba de recibir, busca por fecha de modificación en `Downloads`,
`Desktop` y `Documents`, y confirma la lista antes de convertir si no es obvia.

## Paso 3 · Leer

- **PowerPoint:** cada diapositiva abre con `<!-- Slide number: N -->` y las notas del orador van en
  `### Notes:`. Un mockup dibujado con formas sale como texto suelto, en el orden de las formas.
- **Word:** los títulos salen como `#` y las tablas como tablas Markdown. Las tablas anchas inflan el
  archivo: un documento de requerimientos con decenas de tablas pasa fácil de 100 KB.
- **Excel:** una sección `##` por hoja, cada una como tabla.
- **Índice primero:** `Grep` con `^#` o `^<!-- Slide number` muestra la estructura; después se lee
  la sección que importa.

## Paso 4 · Imágenes (cuando importan)

```bash
node "[base-de-la-skill]/scripts/convertir.mjs" "[archivo.pptx]" --imagenes
```

Extrae las imágenes de un `.pptx`, `.docx` o `.xlsx` a `[nombre]_imagenes/`, sin pisar una carpeta
que ya exista. En un `.pptx`, cada archivo lleva adelante la primera diapositiva donde aparece
(`d05-image-5-1.png`), contada en el orden de la presentación: el mismo número que el
`<!-- Slide number -->` del Markdown. Mira con `Read` solo las de las diapositivas que necesitas.
Muchas son logos o fondos repetidos.

`Read` no abre `.emf` ni `.wmf`, los dibujos vectoriales de Office. Si una pantalla importante viene
así, pídele al usuario una captura o el PDF.
