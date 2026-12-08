/**
 * image-annotate — click any image in a Hermes Desktop chat, draw on it with a
 * mouse, trackpad, touch screen or pen, write what each numbered region needs,
 * and send the annotated image + a numbered legend in one turn.
 *
 * Package: unified Hermes plugin (`plugin.yaml` + `__init__.py` + this desktop
 * half). The desktop half is plain ESM loaded by the app — no build step.
 */
import {
  Button,
  Codicon,
  COMPOSER_AREAS,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  PALETTE_AREA,
  STATUSBAR_AREAS,
  host,
  randomUuid,
  usePluginI18n
} from '@hermes/plugin-sdk'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'image-annotate'
/** Longest edge of the editing canvas. Screenshots larger than this are
 *  downscaled once; coordinates in the legend are converted back to the
 *  ORIGINAL image pixels so an agent can crop/edit precisely. */
const MAX_EDGE = 4096
/** A staged annotation attaches to the next send only while the legend it
 *  inserted is still in the draft, and only for this long. */
const PENDING_TTL = 30 * 60 * 1000
/** Invisible-in-spirit marker the composer middleware looks for. It is what
 *  ties an attachment to the draft the user is actually sending. */
const MARKER = '[image-annotate]'

const COLORS = [
  { id: 'red', hex: '#ff3b30' },
  { id: 'amber', hex: '#ffb300' },
  { id: 'green', hex: '#30d158' },
  { id: 'cyan', hex: '#00c7ff' },
  { id: 'magenta', hex: '#ff2d92' },
  { id: 'white', hex: '#ffffff' }
]

const TOOLS = ['pen', 'rect', 'ellipse', 'arrow', 'note']
const INTENTS = ['edit', 'remove', 'keep', 'ask', 'other']

const EN = {
  chip: 'Annotate',
  chipTip: 'Annotate an image — click one in the chat, or open an image here',
  palette: 'Annotate an image…',
  title: 'Annotate image',
  desc: 'Draw regions, number them, and say what each one needs. The image and your notes go to the model together.',
  emptyTitle: 'Drop an image here',
  emptyHint: 'Paste with ⌘V, drop a file, or choose an image from disk.',
  choose: 'Choose image…',
  loading: 'Loading image…',
  loadFailed: 'This image could not be loaded for annotation.',
  tainted: 'This image is protected by its source site. Save it first, then drag it in.',
  noBridge: 'Saving annotated images is unavailable in this build.',
  tool: 'Tool',
  'tool.pen': 'Pen',
  'tool.rect': 'Box',
  'tool.ellipse': 'Ellipse',
  'tool.arrow': 'Arrow',
  'tool.note': 'Note',
  color: 'Colour',
  width: 'Line width',
  thin: 'Thin',
  medium: 'Medium',
  thick: 'Thick',
  undo: 'Undo',
  redo: 'Redo',
  clear: 'Clear all',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  resetZoom: 'Reset zoom',
  regions: 'Regions',
  expand: 'Show notes',
  collapse: 'Hide notes',
  noRegions: 'Draw on the image — every shape becomes a numbered region.',
  notePlaceholder: 'What should happen in this region?',
  delete: 'Remove region',
  'intent.edit': 'Edit',
  'intent.remove': 'Remove',
  'intent.keep': 'Keep',
  'intent.ask': 'Ask',
  'intent.other': 'Other',
  overall: 'Overall request (optional)',
  overallPlaceholder: 'e.g. only change the marked parts; keep the style.',
  send: 'Put in message',
  sending: 'Preparing…',
  cancel: 'Cancel',
  close: 'Close',
  sent: 'Annotated image added to the message. Add any instruction, then send.',
  sendFailed: 'Could not prepare the annotated image.',
  legendIntro: 'Numbered regions in the attached image:',
  legendOverall: 'Overall request:',
  legendData: 'Region data (original pixels, top-left origin):',
  unnamed: '(no note)',
  region: 'Region'
}

const ZH = {
  chip: '标注',
  chipTip: '标注图片 — 点会话里的图片，或在这里打开一张',
  palette: '标注图片…',
  title: '标注图片',
  desc: '在图上圈出区域、编号并写清每个区域要做什么；图片和说明会一起发给模型。',
  emptyTitle: '把图片拖到这里',
  emptyHint: '按 ⌘V 粘贴、拖入文件，或从磁盘选一张。',
  choose: '选择图片…',
  loading: '正在载入图片…',
  loadFailed: '这张图无法载入标注。',
  tainted: '这张图受来源站点保护。请先另存，再拖进来。',
  noBridge: '当前版本无法保存标注图。',
  tool: '工具',
  'tool.pen': '画笔',
  'tool.rect': '矩形',
  'tool.ellipse': '椭圆',
  'tool.arrow': '箭头',
  'tool.note': '点注',
  color: '颜色',
  width: '线宽',
  thin: '细',
  medium: '中',
  thick: '粗',
  undo: '撤销',
  redo: '重做',
  clear: '全部清除',
  zoomIn: '放大',
  zoomOut: '缩小',
  resetZoom: '复位',
  regions: '区域',
  expand: '展开说明',
  collapse: '收起说明',
  noRegions: '在图上画一笔，每一笔都会成为一个编号区域。',
  notePlaceholder: '这个区域要做什么？',
  delete: '删除区域',
  'intent.edit': '修改',
  'intent.remove': '移除',
  'intent.keep': '保留',
  'intent.ask': '提问',
  'intent.other': '其他',
  overall: '整体要求（可选）',
  overallPlaceholder: '例如：只改标注的地方，保持原有风格。',
  send: '放入输入框',
  sending: '正在准备…',
  cancel: '取消',
  close: '关闭',
  sent: '标注图已放入输入框；补充一句要求后回车发送。',
  sendFailed: '标注图准备失败。',
  legendIntro: '附图里标了以下区域（编号与图上的圆点一致）：',
  legendOverall: '整体要求：',
  legendData: '区域数据（原图像素，左上原点）：',
  unnamed: '（未写说明）',
  region: '区域'
}

const LOCALES = { en: EN, zh: ZH }

// ── tiny external store ──────────────────────────────────────────────────────

function createStore(initial) {
  let state = initial
  const listeners = new Set()

  return {
    get: () => state,
    set: next => {
      state = typeof next === 'function' ? next(state) : next
      for (const listener of listeners) listener()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  }
}

function useStore(store) {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

const $editor = createStore({ open: false, source: null, sessionId: null, storedId: null })

function openEditor(payload) {
  $editor.set({ open: true, source: null, sessionId: null, storedId: null, ...payload })
}

function closeEditor() {
  $editor.set({ open: false, source: null, sessionId: null, storedId: null })
}

/** Staged annotated image waiting for the next send of this session. */
let pending = null

// ── geometry / paint helpers ─────────────────────────────────────────────────

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value))

// ctrl/meta + wheel = trackpad pinch (zoom); plain wheel = pan (native scroll).
const wheelIntent = event => (event && (event.ctrlKey || event.metaKey) ? 'zoom' : 'pan')

function pointsBBox(points) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const point of points) {
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }

  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) }
}

function shapeBBox(shape) {
  if (shape.type === 'pen') return pointsBBox(shape.points)
  if (shape.type === 'note') return { x: shape.x, y: shape.y, w: 1, h: 1 }

  const x = Math.min(shape.x1, shape.x2)
  const y = Math.min(shape.y1, shape.y2)

  return { x, y, w: Math.max(1, Math.abs(shape.x2 - shape.x1)), h: Math.max(1, Math.abs(shape.y2 - shape.y1)) }
}

function shapeAnchor(shape) {
  if (shape.type === 'note') return { x: shape.x, y: shape.y }

  const box = shapeBBox(shape)

  return { x: box.x, y: box.y }
}

function badgeRadius(canvas) {
  return Math.max(11, Math.min(canvas.width, canvas.height) / 46)
}

function paintPath(g, shape) {
  g.beginPath()

  if (shape.type === 'rect') {
    g.rect(shape.x1, shape.y1, shape.x2 - shape.x1, shape.y2 - shape.y1)
    return
  }

  if (shape.type === 'ellipse') {
    const box = shapeBBox(shape)

    g.ellipse(box.x + box.w / 2, box.y + box.h / 2, box.w / 2, box.h / 2, 0, 0, Math.PI * 2)
    return
  }

  if (shape.type === 'arrow') {
    g.moveTo(shape.x1, shape.y1)
    g.lineTo(shape.x2, shape.y2)
  }
}

function paintPen(g, shape, color, extra) {
  const points = shape.points

  if (!points || points.length < 2) return

  g.lineCap = 'round'
  g.lineJoin = 'round'

  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1]
    const b = points[index]
    const pressure = b.pressure > 0 ? b.pressure : 0.5

    g.beginPath()
    g.strokeStyle = color
    g.lineWidth = Math.max(1.5, shape.width * (0.45 + pressure * 0.9)) + extra
    g.moveTo(a.x, a.y)
    g.lineTo(b.x, b.y)
    g.stroke()
  }
}

function paintArrowHead(g, shape, color, extra) {
  const angle = Math.atan2(shape.y2 - shape.y1, shape.x2 - shape.x1)
  const size = Math.max(14, shape.width * 4.5)
  const tipX = shape.x2
  const tipY = shape.y2
  const leftX = tipX - size * Math.cos(angle - Math.PI / 7)
  const leftY = tipY - size * Math.sin(angle - Math.PI / 7)
  const rightX = tipX - size * Math.cos(angle + Math.PI / 7)
  const rightY = tipY - size * Math.sin(angle + Math.PI / 7)

  g.beginPath()
  g.moveTo(tipX, tipY)
  g.lineTo(leftX, leftY)
  g.lineTo(rightX, rightY)
  g.closePath()
  g.fillStyle = color
  g.strokeStyle = color
  g.lineWidth = extra
  g.fill()
  g.stroke()
}

function paintShape(g, shape, withHalo = true) {
  const halo = withHalo ? Math.max(2, shape.width * 0.9 + 2) : 0

  if (shape.type === 'pen') {
    if (withHalo) paintPen(g, shape, 'rgba(255,255,255,0.92)', halo)
    paintPen(g, shape, shape.color, 0)

    return
  }

  if (shape.type === 'note') return

  if (withHalo) {
    paintPath(g, shape)
    g.strokeStyle = 'rgba(255,255,255,0.92)'
    g.lineWidth = shape.width + halo
    g.lineJoin = 'round'
    g.lineCap = 'round'
    g.stroke()
  }

  paintPath(g, shape)
  g.strokeStyle = shape.color
  g.lineWidth = shape.width
  g.lineJoin = 'round'
  g.lineCap = 'round'
  g.stroke()

  if (shape.type === 'arrow') paintArrowHead(g, shape, shape.color, withHalo ? 2 : 0)
}

function paintBadges(g, shapes, canvas) {
  if (!shapes.length) return

  const radius = badgeRadius(canvas)
  const fontSize = Math.round(radius * 1.15)

  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif`

  shapes.forEach((shape, index) => {
    const anchor = shapeAnchor(shape)
    const x = clamp(anchor.x, radius, canvas.width - radius)
    const y = clamp(anchor.y, radius, canvas.height - radius)

    if (shape.type === 'note') {
      g.beginPath()
      g.arc(x, y, radius * 1.15, 0, Math.PI * 2)
      g.fillStyle = shape.color
      g.fill()
      g.lineWidth = Math.max(2, radius * 0.16)
      g.strokeStyle = 'rgba(255,255,255,0.95)'
      g.stroke()
    } else {
      g.beginPath()
      g.arc(x, y, radius, 0, Math.PI * 2)
      g.fillStyle = shape.color
      g.fill()
      g.lineWidth = Math.max(2, radius * 0.18)
      g.strokeStyle = 'rgba(255,255,255,0.95)'
      g.stroke()
    }

    g.fillStyle = shape.color === '#ffffff' ? '#111111' : '#ffffff'
    g.fillText(String(index + 1), x, y + 0.5)
  })
}

function paintCanvas(canvas, image, shapes, draft) {
  const g = canvas.getContext('2d')

  if (!g) return

  g.clearRect(0, 0, canvas.width, canvas.height)
  g.drawImage(image, 0, 0, canvas.width, canvas.height)

  for (const shape of shapes) paintShape(g, shape)
  if (draft) paintShape(g, draft)
  paintBadges(g, shapes, canvas)
}

function dataUrlBytes(dataUrl) {
  const base64 = String(dataUrl).split(',')[1] || ''
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)

  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)

  return bytes
}

function stamp() {
  const now = new Date()

  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    '-',
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0')
  ].join('')
}

async function loadImageSource(src) {
  let finalSrc = src

  // Remote images: ask the desktop's own gateway proxy for bytes so the canvas
  // is never tainted by a cross-origin paint. Local files already arrive as
  // data: URLs from the transcript renderer.
  if (/^https?:/i.test(src) && window.hermesDesktop?.api) {
    try {
      const answer = await window.hermesDesktop.api({
        path: `/api/media/proxy?url=${encodeURIComponent(src)}`
      })
      const dataUrl = typeof answer === 'string' ? answer : answer?.dataUrl

      if (dataUrl) finalSrc = dataUrl
    } catch {
      // fall through to the direct source; export may then refuse with tainted
    }
  }

  return new Promise((resolve, reject) => {
    const image = new Image()

    image.onload = () =>
      resolve({ image, src: finalSrc, width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => reject(new Error('image-load-failed'))
    image.src = finalSrc
  })
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()

    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('read-failed'))
    reader.readAsDataURL(file)
  })
}

function isImageFile(file) {
  return Boolean(file) && (/^image\//i.test(file.type || '') || /\.(png|jpe?g|webp|gif|bmp|heic|avif)$/i.test(file.name || ''))
}

// ── editor UI ────────────────────────────────────────────────────────────────

function ToolButton({ active, label, icon, onClick }) {
  return jsx(Button, {
    'aria-label': label,
    'aria-pressed': active,
    className: 'h-8 min-w-8 px-2',
    onClick,
    title: label,
    type: 'button',
    variant: active ? 'secondary' : 'ghost',
    children: jsx(Codicon, { name: icon, size: '0.9rem' })
  })
}

function ColorDot({ hex, active, onClick, label }) {
  return jsx('button', {
    'aria-label': label,
    'aria-pressed': active,
    className: `size-5 shrink-0 rounded-full border transition-transform ${
      active ? 'scale-110 border-white shadow-[0_0_0_1px_rgba(255,255,255,0.9)]' : 'border-white/40'
    }`,
    onClick,
    style: { backgroundColor: hex },
    title: label,
    type: 'button'
  })
}

function EmptyPicker({ t, onFiles, inputRef, choose }) {
  const [over, setOver] = useState(false)

  return jsxs('div', {
    className: 'flex h-full min-h-0 flex-col items-center justify-center gap-4 p-8',
    children: [
      jsx('input', {
        accept: 'image/*',
        className: 'hidden',
        onChange: event => onFiles(event.target.files),
        ref: inputRef,
        type: 'file'
      }),
      jsxs('div', {
        className: `flex w-full max-w-xl flex-col items-center gap-3 rounded-xl border border-dashed px-8 py-12 text-center transition-colors ${
          over ? 'border-(--ui-accent) bg-(--ui-accent)/5' : 'border-(--ui-stroke-secondary)'
        }`,
        onDragLeave: () => setOver(false),
        onDragOver: event => {
          event.preventDefault()
          setOver(true)
        },
        onDrop: event => {
          event.preventDefault()
          setOver(false)
          void onFiles(event.dataTransfer?.files)
        },
        children: [
          jsx(Codicon, { className: 'text-(--ui-text-tertiary)', name: 'image', size: '2rem' }),
          jsx('div', { className: 'text-sm font-medium', children: t('emptyTitle') }),
          jsx('div', { className: 'text-xs text-(--ui-text-tertiary)', children: t('emptyHint') }),
          jsx(Button, {
            className: 'mt-2',
            onClick: choose,
            type: 'button',
            variant: 'secondary',
            children: t('choose')
          })
        ]
      })
    ]
  })
}

function RegionRow({ t, shape, index, onChange, onDelete, selected, onSelect, registerRef }) {
  const intent = INTENTS.includes(shape.intent) ? shape.intent : 'edit'

  return jsxs('div', {
    className: `flex gap-2 rounded-lg border p-2 ${
      selected ? 'border-(--ui-accent)/60 bg-(--ui-accent)/5' : 'border-(--ui-border)'
    }`,
    onClick: onSelect,
    children: [
      jsx('span', {
        className: 'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-semibold text-white',
        style: { backgroundColor: shape.color },
        children: index + 1
      }),
      jsxs('div', {
        className: 'flex min-w-0 flex-1 flex-col gap-1.5',
        children: [
          jsx('select', {
            'aria-label': t('regions'),
            className:
              'h-7 w-fit max-w-full rounded border border-(--ui-border) bg-(--ui-bg-secondary) px-1.5 text-xs text-(--ui-text-primary) outline-none focus:border-(--ui-accent)',
            onChange: event => onChange({ intent: event.target.value }),
            onClick: event => event.stopPropagation(),
            value: intent,
            children: INTENTS.map(value => jsx('option', { value, children: t(`intent.${value}`) }, value))
          }),
          jsx('textarea', {
            className:
              'h-14 w-full resize-none rounded border border-(--ui-border) bg-(--ui-bg-secondary) px-2 py-1 text-xs leading-5 text-(--ui-text-primary) outline-none placeholder:text-(--ui-text-quaternary) focus:border-(--ui-accent)',
            onChange: event => onChange({ note: event.target.value }),
            onClick: event => event.stopPropagation(),
            onFocus: onSelect,
            placeholder: t('notePlaceholder'),
            ref: element => registerRef(shape.id, element),
            value: shape.note
          })
        ]
      }),
      jsx(Button, {
        'aria-label': t('delete'),
        className: 'h-7 w-7 shrink-0 self-start px-0',
        onClick: event => {
          event.stopPropagation()
          onDelete()
        },
        title: t('delete'),
        type: 'button',
        variant: 'ghost',
        children: jsx(Codicon, { name: 'close', size: '0.8rem' })
      })
    ]
  })
}

function Editor({ ctx, initialSource, sessionId, storedId }) {
  const t = usePluginI18n(ID)
  const [source, setSource] = useState(initialSource || null)
  const [phase, setPhase] = useState(initialSource?.src ? 'loading' : 'empty')
  const [errorKey, setErrorKey] = useState('')
  const [base, setBase] = useState(null)
  const [shapes, setShapes] = useState([])
  const [redoStack, setRedoStack] = useState([])
  const [selected, setSelected] = useState(null)
  const [overall, setOverall] = useState('')
  const [busy, setBusy] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [fit, setFit] = useState(1)
  const [pinching, setPinching] = useState(false)
  const [clearArmed, setClearArmed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [tool, setTool] = useState(() => {
    const stored = ctx?.storage?.get?.('tool', 'pen')

    return TOOLS.includes(stored) ? stored : 'pen'
  })
  const [color, setColor] = useState(() => {
    const stored = ctx?.storage?.get?.('color', '#ff3b30')

    return COLORS.some(entry => entry.hex === stored) ? stored : '#ff3b30'
  })
  const [lineWidth, setLineWidth] = useState(() => {
    const stored = Number(ctx?.storage?.get?.('width', 4))

    return Number.isFinite(stored) && stored > 0 ? stored : 4
  })

  const canvasRef = useRef(null)
  const stageRef = useRef(null)
  const stageFrameRef = useRef(null)
  const inputRef = useRef(null)
  const imageRef = useRef(null)
  const draftRef = useRef(null)
  const shapesRef = useRef(shapes)
  const fitRef = useRef(1)
  const noteRefs = useRef(new Map())
  const toolRef = useRef(tool)
  const colorRef = useRef(color)
  const widthRef = useRef(lineWidth)
  const zoomRef = useRef(1)
  const anchorRef = useRef(null)
  const phaseRef = useRef(phase)
  const baseRef = useRef(base)

  shapesRef.current = shapes
  toolRef.current = tool
  colorRef.current = color
  widthRef.current = lineWidth
  zoomRef.current = zoom
  phaseRef.current = phase
  baseRef.current = base

  useEffect(() => {
    ctx?.storage?.set?.('tool', tool)
  }, [ctx, tool])
  useEffect(() => {
    ctx?.storage?.set?.('color', color)
  }, [ctx, color])
  useEffect(() => {
    ctx?.storage?.set?.('width', lineWidth)
  }, [ctx, lineWidth])

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const image = imageRef.current

    if (!canvas || !image) return

    paintCanvas(canvas, image, shapesRef.current, draftRef.current)
  }, [])

  // Load one image: size the canvas once, then every repaint is cheap.
  useEffect(() => {
    if (!source?.src) {
      setPhase('empty')

      return undefined
    }

    let alive = true

    setPhase('loading')
    setErrorKey('')

    loadImageSource(source.src)
      .then(result => {
        if (!alive) return

        const scale = Math.min(1, MAX_EDGE / Math.max(result.width, result.height))
        const width = Math.max(1, Math.round(result.width * scale))
        const height = Math.max(1, Math.round(result.height * scale))
        const canvas = canvasRef.current

        if (!canvas) return

        canvas.width = width
        canvas.height = height
        imageRef.current = result.image
        draftRef.current = null
        shapesRef.current = []
        setShapes([])
        setRedoStack([])
        setSelected(null)
        setOverall('')
        setZoom(1)
        setBase({ w: width, h: height, scale })
        setPhase('ready')
        paintCanvas(canvas, result.image, [], null)
      })
      .catch(() => {
        if (!alive) return

        setPhase('error')
        setErrorKey('loadFailed')
      })

    return () => {
      alive = false
    }
  }, [source?.src])

  // Fit the image to a frame whose size does NOT depend on the image itself.
  // Measuring the scroll container made fit feed back into scrollbar presence
  // and ratchet the picture smaller on every observer tick.
  useLayoutEffect(() => {
    if (!base) return undefined

    const frame = stageFrameRef.current

    if (!frame) return undefined

    const compute = () => {
      const availableW = Math.max(160, frame.clientWidth - 24)
      const availableH = Math.max(120, frame.clientHeight - 24)
      const next = Math.min(1, availableW / base.w, availableH / base.h)

      if (Math.abs(next - fitRef.current) < 0.002) return

      fitRef.current = next
      setFit(next)
    }

    compute()

    const observer = new ResizeObserver(compute)

    observer.observe(frame)

    return () => observer.disconnect()
  }, [base])

  useEffect(() => {
    redraw()
  }, [redraw, shapes])

  // After a shape lands, put the caret in its note so "draw → type" is one move.
  useEffect(() => {
    if (!selected) return

    const element = noteRefs.current.get(selected)

    if (element) requestAnimationFrame(() => element.focus())
  }, [selected, shapes.length])

  const undo = useCallback(() => {
    if (!shapesRef.current.length) return

    const last = shapesRef.current[shapesRef.current.length - 1]

    setShapes(previous => previous.slice(0, -1))
    setRedoStack(previous => [...previous, last])
    setSelected(null)
  }, [])

  const redo = useCallback(() => {
    if (!redoStack.length) return

    const last = redoStack[redoStack.length - 1]

    setRedoStack(previous => previous.slice(0, -1))
    setShapes(previous => [...previous, last])
    setSelected(last.id)
  }, [redoStack])

  const clearAll = useCallback(() => {
    if (!shapesRef.current.length) return

    if (!clearArmed) {
      setClearArmed(true)
      setTimeout(() => setClearArmed(false), 3000)

      return
    }

    setShapes([])
    setRedoStack([])
    setSelected(null)
    setClearArmed(false)
    draftRef.current = null
    redraw()
  }, [clearArmed, redraw])

  useEffect(() => {
    const onKey = event => {
      const tag = event.target?.tagName

      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return

      event.preventDefault()
      event.stopPropagation()

      if (event.shiftKey) redo()
      else undo()
    }

    window.addEventListener('keydown', onKey, true)

    return () => window.removeEventListener('keydown', onKey, true)
  }, [redo, undo])

  // Paste an image anywhere while the picker is up.
  useEffect(() => {
    if (source) return undefined

    const onPaste = event => {
      const items = event.clipboardData?.items || []

      for (const item of items) {
        if (!String(item.type || '').startsWith('image/')) continue

        const file = item.getAsFile()

        if (!file) continue

        event.preventDefault()
        event.stopPropagation()
        void fileToDataUrl(file).then(src => setSource({ src, alt: file.name || 'pasted-image.png' }))

        return
      }
    }

    window.addEventListener('paste', onPaste, true)

    return () => window.removeEventListener('paste', onPaste, true)
  }, [source])

  // Trackpad pinch zooms the stage about the pointer. macOS synthesises the
  // gesture as wheel + ctrlKey, and only a native listener can preventDefault
  // it (the React wheel prop is passive). Mounted once; live values ride refs.
  useEffect(() => {
    const stage = stageRef.current

    if (!stage) return undefined

    let pinchTimer = 0

    const handleWheel = event => {
      if (wheelIntent(event) !== 'zoom') return
      if (phaseRef.current !== 'ready' || !baseRef.current) return

      event.preventDefault()

      setPinching(true)
      clearTimeout(pinchTimer)
      pinchTimer = setTimeout(() => setPinching(false), 200)

      const factor = Math.exp(-event.deltaY * 0.01)
      const next = clamp(zoomRef.current * factor, 0.25, 4)

      if (next === zoomRef.current) return

      const canvas = canvasRef.current

      if (canvas) {
        const rect = canvas.getBoundingClientRect()
        const nx = (event.clientX - rect.left) / rect.width
        const ny = (event.clientY - rect.top) / rect.height

        anchorRef.current = { nx, ny, clientX: event.clientX, clientY: event.clientY }
      }

      setZoom(next)
    }

    stage.addEventListener('wheel', handleWheel, { passive: false })

    return () => {
      stage.removeEventListener('wheel', handleWheel)
      clearTimeout(pinchTimer)
    }
  }, [])

  // Put the pinched ratio point back under the pointer after the zoom render.
  // React writes style before layout effects run, so this rect is the
  // post-zoom one; the browser clamps scrollLeft/scrollTop by itself.
  useLayoutEffect(() => {
    const anchor = anchorRef.current

    if (!anchor) return

    anchorRef.current = null

    const canvas = canvasRef.current
    const stage = stageRef.current

    if (!canvas || !stage) return

    const r = canvas.getBoundingClientRect()

    stage.scrollLeft += r.left + anchor.nx * r.width - anchor.clientX
    stage.scrollTop += r.top + anchor.ny * r.height - anchor.clientY
  }, [zoom])

  const onFiles = useCallback(files => {
    const list = Array.from(files || [])

    for (const file of list) {
      if (!isImageFile(file)) continue

      void fileToDataUrl(file).then(src => setSource({ src, alt: file.name || 'image.png' }))

      return
    }
  }, [])

  // Open the file dialog from the empty-state Choose button.
  const choose = useCallback(() => {
    inputRef.current?.click()
  }, [])

  const toCanvasPoint = event => {
    const canvas = canvasRef.current
    const rect = canvas.getBoundingClientRect()

    return {
      x: ((event.clientX - rect.left) * canvas.width) / Math.max(1, rect.width),
      y: ((event.clientY - rect.top) * canvas.height) / Math.max(1, rect.height)
    }
  }

  const onPointerDown = event => {
    if (phase !== 'ready' || event.button !== 0) return

    const canvas = canvasRef.current

    if (!canvas) return

    canvas.setPointerCapture?.(event.pointerId)
    event.preventDefault()

    const point = toCanvasPoint(event)
    const activeTool = toolRef.current
    const id = randomUuid()
    const strokeWidth = Math.max(1, widthRef.current / Math.max(0.05, fitRef.current))
    const activeColor = colorRef.current

    if (activeTool === 'note') {
      setShapes(previous => [
        ...previous,
        { id, type: 'note', color: activeColor, width: strokeWidth, x: point.x, y: point.y, note: '', intent: 'edit' }
      ])
      setRedoStack([])
      setSelected(id)
      setDrawerOpen(true)

      return
    }

    if (activeTool === 'pen') {
      draftRef.current = {
        id,
        type: 'pen',
        color: activeColor,
        width: strokeWidth,
        points: [{ x: point.x, y: point.y, pressure: event.pressure || 0.5 }]
      }
    } else {
      draftRef.current = {
        id,
        type: activeTool,
        color: activeColor,
        width: strokeWidth,
        x1: point.x,
        y1: point.y,
        x2: point.x,
        y2: point.y
      }
    }

    redraw()
  }

  const onPointerMove = event => {
    const draft = draftRef.current

    if (!draft) return

    const point = toCanvasPoint(event)

    if (draft.type === 'pen') {
      const last = draft.points[draft.points.length - 1]

      if (Math.hypot(point.x - last.x, point.y - last.y) < 1.2) return

      draft.points.push({ x: point.x, y: point.y, pressure: event.pressure || 0.5 })
    } else {
      draft.x2 = point.x
      draft.y2 = point.y
    }

    redraw()
  }

  const onPointerUp = () => {
    const draft = draftRef.current

    draftRef.current = null

    if (!draft) return

    if (draft.type === 'pen') {
      if (draft.points.length < 2) {
        redraw()

        return
      }
    } else if (Math.abs(draft.x2 - draft.x1) < 3 && Math.abs(draft.y2 - draft.y1) < 3) {
      redraw()

      return
    }

    setShapes(previous => [...previous, draft])
    setRedoStack([])
    setSelected(draft.id)
    setDrawerOpen(true)
    redraw()
  }

  const updateShape = (id, patch) => {
    setShapes(previous => previous.map(shape => (shape.id === id ? { ...shape, ...patch } : shape)))
  }

  const deleteShape = id => {
    setShapes(previous => previous.filter(shape => shape.id !== id))
    setSelected(current => (current === id ? null : current))
    noteRefs.current.delete(id)
  }

  const buildLegend = () => {
    const scale = base?.scale || 1
    const rows = shapes.map((shape, index) => {
      const box = shapeBBox(shape)

      return {
        n: index + 1,
        intent: shape.intent,
        box: [
          Math.round(box.x / scale),
          Math.round(box.y / scale),
          Math.round(box.w / scale),
          Math.round(box.h / scale)
        ],
        note: String(shape.note || '').trim()
      }
    })

    const lines = rows.map(row => {
      const note = row.note || t('unnamed')
      const intent = t(`intent.${INTENTS.includes(row.intent) ? row.intent : 'edit'}`)

      return `${row.n}. [${intent}] ${note}`
    })

    const data = rows.map(row => ({ n: row.n, intent: row.intent, box: row.box, note: row.note }))

    return [
      MARKER,
      t('legendIntro'),
      ...lines,
      overall.trim() ? `${t('legendOverall')} ${overall.trim()}` : '',
      `${t('legendData')} ${JSON.stringify(data)}`
    ]
      .filter(Boolean)
      .join('\n')
  }

  const send = async () => {
    if (busy || phase !== 'ready' || !base) return

    setBusy(true)
    setErrorKey('')

    try {
      const canvas = canvasRef.current
      let dataUrl

      try {
        dataUrl = canvas.toDataURL('image/png')
      } catch {
        setErrorKey('tainted')
        setBusy(false)

        return
      }

      const bytes = dataUrlBytes(dataUrl)
      const filename = `annotated-${stamp()}.png`
      const bridge = window.hermesDesktop
      let path = ''

      if (bridge?.saveImageBuffer) path = await bridge.saveImageBuffer(bytes, 'png', filename)

      if (!path) {
        setErrorKey('noBridge')
        setBusy(false)

        return
      }

      const block = buildLegend()
      const target = sessionId ?? storedId ?? null
      let current = ''

      try {
        current = (await host.composer.getDraft(target)) || ''
      } catch {
        current = ''
      }

      const next = current.trim() ? `${current.trimEnd()}\n\n${block}` : block
      let staged = false

      try {
        staged = await host.composer.setDraft(target, next)
      } catch {
        staged = false
      }

      if (!staged) {
        try {
          staged = await host.composer.setDraft(null, next)
        } catch {
          staged = false
        }
      }

      if (!staged) {
        setErrorKey('sendFailed')
        setBusy(false)

        return
      }

      pending = {
        expires: Date.now() + PENDING_TTL,
        label: filename,
        marker: MARKER,
        path,
        storedId: storedId || null
      }

      closeEditor()
      host.notify({ kind: 'success', message: t('sent') })
    } catch {
      setErrorKey('sendFailed')
    } finally {
      setBusy(false)
    }
  }

  const title = source?.alt ? source.alt : t('title')
  const scaleLine = base
    ? `${Math.max(1, Math.round(base.w * fit * zoom))} × ${Math.max(1, Math.round(base.h * fit * zoom))}`
    : ''

  return jsxs('div', {
    className: 'flex min-h-0 flex-col bg-(--ui-bg-primary)',
    style: { fontSize: 12, height: 'calc(85vh - 7rem)', lineHeight: 1.45 },
    children: [
      jsxs('div', {
        className: 'flex shrink-0 items-center gap-2 border-b border-(--ui-border) px-3',
        style: { height: 40 },
        children: [
          jsx(Codicon, { className: 'shrink-0 text-(--ui-text-tertiary)', name: 'edit', size: '0.9rem' }),
          jsx(DialogTitle, { className: 'min-w-0 truncate text-[0.8125rem] font-medium', children: title }),
          jsx(DialogDescription, {
            className: 'hidden min-w-0 flex-1 truncate text-[0.6875rem] text-(--ui-text-quaternary) md:block',
            children: t('desc')
          }),
          jsx('span', { className: 'min-w-2 flex-1 md:hidden' }),
          errorKey
            ? jsx('span', {
                className: 'max-w-[28ch] shrink-0 truncate text-[0.6875rem] text-destructive',
                children: t(errorKey)
              })
            : null,
          jsx(Button, {
            className: 'h-7 shrink-0',
            onClick: closeEditor,
            type: 'button',
            variant: 'ghost',
            children: t('cancel')
          }),
          jsx(Button, {
            className: 'h-7 shrink-0',
            disabled: busy || phase !== 'ready',
            onClick: () => void send(),
            type: 'button',
            children: busy ? t('sending') : t('send')
          })
        ]
      }),
      jsxs('div', {
        className: 'flex shrink-0 flex-wrap items-center gap-1 border-b border-(--ui-border) px-2 py-1',
        style: { minHeight: 44 },
        children: [
          TOOLS.map(value =>
            jsx(
              ToolButton,
              {
                active: tool === value,
                icon:
                  value === 'pen'
                    ? 'pencil'
                    : value === 'rect'
                      ? 'square'
                      : value === 'ellipse'
                        ? 'circle'
                        : value === 'arrow'
                          ? 'arrow-right'
                          : 'comment',
                label: t(`tool.${value}`),
                onClick: () => setTool(value)
              },
              value
            )
          ),
          jsx('span', { className: 'mx-1 h-5 w-px bg-(--ui-border)' }),
          COLORS.map(entry =>
            jsx(ColorDot, {
              active: color === entry.hex,
              hex: entry.hex,
              label: entry.id,
              onClick: () => setColor(entry.hex)
            })
          ),
          jsx('span', { className: 'mx-1 h-5 w-px bg-(--ui-border)' }),
          [2, 4, 7].map(value =>
            jsx(
              Button,
              {
                className: 'h-7 px-1.5 text-[0.6875rem]',
                onClick: () => setLineWidth(value),
                type: 'button',
                variant: lineWidth === value ? 'secondary' : 'ghost',
                children: value === 2 ? t('thin') : value === 4 ? t('medium') : t('thick')
              },
              value
            )
          ),
          jsx('span', { className: 'min-w-2 flex-1' }),
          jsx(ToolButton, {
            active: false,
            icon: 'zoom-out',
            label: t('zoomOut'),
            onClick: () => setZoom(value => Math.max(0.25, Math.round((value - 0.25) * 100) / 100))
          }),
          jsx('button', {
            className:
              'min-w-12 rounded px-1 text-center text-[0.6875rem] tabular-nums text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover)',
            onClick: () => setZoom(1),
            title: t('resetZoom'),
            type: 'button',
            children: `${Math.round(fit * zoom * 100)}%`
          }),
          jsx(ToolButton, {
            active: false,
            icon: 'zoom-in',
            label: t('zoomIn'),
            onClick: () => setZoom(value => Math.min(4, Math.round((value + 0.25) * 100) / 100))
          }),
          jsx('button', {
            className: 'h-7 rounded px-1.5 text-[0.625rem] text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover)',
            onClick: () => setZoom(Math.min(4, Math.max(0.25, 1 / Math.max(0.05, fit)))),
            title: t('resetZoom'),
            type: 'button',
            children: '1:1'
          }),
          jsx('span', { className: 'mx-1 h-5 w-px bg-(--ui-border)' }),
          jsx(ToolButton, { active: false, icon: 'discard', label: t('undo'), onClick: undo }),
          jsx(ToolButton, { active: false, icon: 'redo', label: t('redo'), onClick: redo }),
          jsx(Button, {
            className: 'h-7 px-1.5 text-[0.6875rem]',
            onClick: clearAll,
            type: 'button',
            variant: clearArmed ? 'destructive' : 'ghost',
            children: clearArmed ? `${t('clear')} ✓` : t('clear')
          }),
          jsx('span', { className: 'mx-1 h-5 w-px bg-(--ui-border)' }),
          jsx(ToolButton, {
            active: drawerOpen,
            icon: drawerOpen ? 'chevron-down' : 'chevron-up',
            label: t(drawerOpen ? 'collapse' : 'expand'),
            onClick: () => setDrawerOpen(value => !value)
          })
        ]
      }),
      jsx('div', {
        className: 'relative min-h-0 flex-1',
        ref: stageFrameRef,
        children: jsxs('div', {
          className: 'absolute inset-0 overflow-auto bg-black/25',
          onDragOver: event => event.preventDefault(),
          onDrop: event => {
            event.preventDefault()
            void onFiles(event.dataTransfer?.files)
          },
          ref: stageRef,
          children: [
          phase === 'loading' &&
            jsx('div', {
              className:
                'absolute inset-0 z-10 grid place-items-center bg-(--ui-bg-primary)/60 text-xs text-(--ui-text-tertiary)',
              children: t('loading')
            }),
          phase === 'error' &&
            jsxs('div', {
              className: 'flex h-full flex-col items-center justify-center gap-2 p-6 text-center',
              children: [
                jsx(Codicon, { className: 'text-(--ui-text-tertiary)', name: 'warning', size: '1.5rem' }),
                jsx('div', { className: 'text-xs text-(--ui-text-secondary)', children: t(errorKey || 'loadFailed') }),
                jsx(Button, {
                  className: 'mt-1',
                  onClick: () => {
                    setSource(null)
                    setBase(null)
                  },
                  type: 'button',
                  variant: 'secondary',
                  children: t('choose')
                })
              ]
            }),
          phase === 'empty' &&
            jsx(EmptyPicker, { t, onFiles, inputRef, choose }),
          phase !== 'error' &&
            jsx('div', {
              className: 'mx-auto my-3',
              style: base
                ? {
                    height: Math.max(1, base.h * fit * zoom),
                    transition: pinching ? 'none' : 'width 140ms ease, height 140ms ease',
                    width: Math.max(1, base.w * fit * zoom)
                  }
                : { display: 'none' },
              children: jsx('canvas', {
                className: 'block size-full cursor-crosshair touch-none rounded shadow-lg',
                onPointerCancel: onPointerUp,
                onPointerDown,
                onPointerMove,
                onPointerUp,
                ref: canvasRef
              })
            })
          ]
        })
      }),
      jsxs('div', {
        className: 'shrink-0 border-t border-(--ui-border) bg-(--ui-bg-primary)',
        children: [
          jsxs('button', {
            className:
              'flex w-full items-center gap-2 px-3 text-left text-xs text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover)',
            style: { height: 32 },
            onClick: () => setDrawerOpen(value => !value),
            type: 'button',
            children: [
              jsx(Codicon, { name: drawerOpen ? 'chevron-down' : 'chevron-up', size: '0.75rem' }),
              jsx('span', { children: `${t('regions')} · ${shapes.length}` }),
              jsx('span', { className: 'flex-1' }),
              jsx('span', {
                className: 'hidden truncate tabular-nums text-(--ui-text-quaternary) sm:block',
                children: scaleLine
              }),
              jsx('span', { className: 'ml-2 shrink-0', children: t(drawerOpen ? 'collapse' : 'expand') })
            ]
          }),
          drawerOpen &&
            jsxs('div', {
              className: 'flex items-stretch gap-2 px-2 pb-2',
              style: { height: 118 },
              children: [
                jsx('div', {
                  className: 'flex min-w-0 flex-1 gap-2 overflow-x-auto',
                  children:
                    shapes.length > 0
                      ? shapes.map((shape, index) =>
                          jsx(
                            'div',
                            {
                              className: 'shrink-0',
                              style: { width: 236 },
                              children: jsx(RegionRow, {
                                index,
                                onChange: patch => updateShape(shape.id, patch),
                                onDelete: () => deleteShape(shape.id),
                                onSelect: () => setSelected(shape.id),
                                registerRef: (id, element) => {
                                  if (element) noteRefs.current.set(id, element)
                                  else noteRefs.current.delete(id)
                                },
                                selected: selected === shape.id,
                                shape,
                                t
                              })
                            },
                            shape.id
                          )
                        )
                      : jsx('div', {
                          className: 'flex items-center px-2 text-[0.6875rem] text-(--ui-text-tertiary)',
                          children: t('noRegions')
                        })
                }),
                jsxs('div', {
                  className: 'flex shrink-0 flex-col gap-1',
                  style: { width: 240 },
                  children: [
                    jsx('textarea', {
                      className:
                        'h-[72px] w-full resize-none rounded border border-(--ui-border) bg-(--ui-bg-secondary) px-2 py-1.5 text-xs leading-5 text-(--ui-text-primary) outline-none placeholder:text-(--ui-text-quaternary) focus:border-(--ui-accent)',
                      onChange: event => setOverall(event.target.value),
                      placeholder: t('overall'),
                      value: overall
                    }),
                    jsx('div', {
                      className: 'text-[0.625rem] leading-4 text-(--ui-text-quaternary)',
                      children: t('overallPlaceholder')
                    })
                  ]
                })
              ]
            })
        ]
      })
    ]
  })
}

// ── host + registration ──────────────────────────────────────────────────────

/** Only one mounted host renders the dialog, even though both the composer
 *  underside and the status-bar chip carry one (either may be unmounted). */
let activeHost = null

function EditorHost({ ctx }) {
  const tokenRef = useRef(null)

  if (!tokenRef.current) tokenRef.current = {}
  const [owner, setOwner] = useState(false)

  useEffect(() => {
    if (!activeHost) {
      activeHost = tokenRef.current
      setOwner(true)
    }

    return () => {
      if (activeHost === tokenRef.current) {
        activeHost = null
        setOwner(false)
      }
    }
  }, [])

  const state = useStore($editor)

  if (!owner || !state.open) return null

  return jsx(Dialog, {
    onOpenChange: open => {
      if (!open) closeEditor()
    },
    open: true,
    children: jsx(DialogContent, {
      bodyClassName: 'flex min-h-0 max-h-none flex-col gap-0 overflow-hidden p-0',
      className: 'max-w-none',
      style: { maxHeight: '96vh', maxWidth: 'none', width: 'min(1720px, 98vw)' },
      overlayClassName: 'bg-black/60',
      showCloseButton: false,
      children: jsx(Editor, {
        ctx,
        initialSource: state.source,
        sessionId: state.sessionId,
        storedId: state.storedId
      })
    })
  })
}

function AnnotateChip({ ctx }) {
  const t = usePluginI18n(ID)

  return jsxs('div', {
    className: 'flex h-full items-center',
    children: [
      jsx('button', {
        'aria-label': t('chip'),
        className:
          'inline-flex h-full items-center gap-1.5 px-1.5 text-[0.6875rem] leading-none text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-(--ui-text-secondary)',
        onClick: () => {
          openEditor({
            sessionId: host.state.activeSessionId.get(),
            source: null,
            storedId: host.state.focusedStoredSessionId.get()
          })
        },
        title: t('chipTip'),
        type: 'button',
        children: [jsx(Codicon, { name: 'edit', size: '0.75rem' }), t('chip')]
      }),
      jsx(EditorHost, { ctx })
    ]
  })
}

/** A click on any large image inside a chat transcript opens the annotator
 *  instead of the plain lightbox. `data-chat-surface` is the app's documented
 *  chat-surface hook (the same one themes target); the size floor keeps
 *  avatars, badges and icons out. */
function installImageClick(ctx) {
  const onClick = event => {
    if (event.defaultPrevented || event.button !== 0) return

    // Let the app's own viewer handle Option-click; the annotator is the
    // default, not the only way in.
    if (event.altKey) return

    const target = event.target

    if (!(target instanceof Element)) return

    let image = target.closest('img')

    if (!image) {
      const button = target.closest('button')

      image = button ? button.querySelector('img') : null
    }

    if (!image) return
    if (image.closest('[data-image-annotate-ui]')) return
    if (!image.closest('[data-chat-surface]')) return

    const width = image.naturalWidth || image.width || 0
    const height = image.naturalHeight || image.height || 0

    if (width < 120 || height < 80) return

    const src = image.currentSrc || image.src

    if (!src) return

    event.preventDefault()
    event.stopPropagation()

    openEditor({
      sessionId: host.state.activeSessionId.get(),
      source: { alt: image.alt || '', src },
      storedId: host.state.focusedStoredSessionId.get()
    })
  }

  ctx.addEventListener(document, 'click', onClick, true)
}

/** Composer middleware: when the outgoing draft still carries the legend this
 *  plugin inserted, attach the annotated PNG to that same send. No chip is
 *  painted before send; the legend in the draft is the visible contract. */
function attachAnnotated(draft) {
  const staged = pending

  if (!staged) return draft
  if (Date.now() > staged.expires) {
    pending = null

    return draft
  }
  if (!draft || typeof draft.text !== 'string' || !draft.text.includes(staged.marker)) return draft

  const liveStored = host.state.focusedStoredSessionId.get()

  // Staged in one chat, sent from another: leave it waiting for its own chat.
  if (staged.storedId && liveStored && staged.storedId !== liveStored) return draft

  pending = null

  return {
    ...draft,
    attachments: [
      ...(draft.attachments || []),
      {
        detail: staged.path,
        id: `image-annotate-${randomUuid()}`,
        kind: 'image',
        label: staged.label,
        mime: 'image/png',
        occurrenceId: randomUuid(),
        path: staged.path
      }
    ]
  }
}

export default {
  id: ID,
  name: 'Image Annotate',
  description:
    'Click any image in a chat, draw regions with a mouse, touch or pen, and send the annotated image with a numbered legend.',
  register(ctx) {
    ctx.i18n.register(LOCALES)
    installImageClick(ctx)

    // Always-mounted hosts: the composer strip is present in every chat; the
    // status-bar chip covers pages without one. Only one renders the dialog.
    ctx.register({
      area: COMPOSER_AREAS.underside,
      id: 'host',
      render: () => jsx(EditorHost, { ctx })
    })
    ctx.register({
      area: STATUSBAR_AREAS.right,
      id: 'chip',
      order: 140,
      render: () => jsx(AnnotateChip, { ctx })
    })
    ctx.register({
      area: COMPOSER_AREAS.middleware,
      data: { handler: attachAnnotated },
      id: 'attach'
    })
    ctx.register({
      area: PALETTE_AREA,
      data: {
        id: 'image-annotate.open',
        keywords: ['annotate', 'image', 'markup', '标注'],
        label: ctx.i18n.t('palette'),
        run: () =>
          openEditor({
            sessionId: host.state.activeSessionId.get(),
            source: null,
            storedId: host.state.focusedStoredSessionId.get()
          })
      },
      id: 'command'
    })
  }
}
