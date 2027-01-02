import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addEdge,
  Background,
  BackgroundVariant,
  ConnectionMode,
  Panel,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useStore,
  type Connection,
  type NodeChange,
  type NodeDimensionChange,
  type EdgeMouseHandler,
  type OnConnectEnd,
  type OnConnectStart,
  type OnMoveEnd,
  type OnNodeDrag,
  type OnNodesChange,
  type OnEdgesChange,
  type XYPosition,
  type OnBeforeDelete,
  useStoreApi,
  useKeyPress,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Code } from 'lucide-react'
import { LiveViewContext, useCreateLiveView } from '@/canvas/live-view'
import { createBox } from '@/canvas/paint/box'
import { createCarry } from '@/canvas/paint/carry'
import { PAINTED } from '@/canvas/paint/enabled'
import { paintedView, useStage } from '@/canvas/paint/PaintedNode'
import { useImageLook, useImageTalks } from '@/canvas/paint/image-look'
import { useCodeLook } from '@/canvas/code/shown'
import { useInRound } from '@/voting/useVoting'
import { StageContext } from '@/canvas/paint/stage'
import { useTask } from '@/canvas/tasks-context'
import { viewportStarted } from '@/canvas/viewport-start'
import { sameList, useSteady } from '@/canvas/useSteady'
import { useCommands } from '@/search/commands'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { canEdit, getBoard, listBoardPeople, type Board, type BoardList } from '@/api/boards'
import { parseBoardLink } from '@/lib/board-links'
import type { Task } from '@/api/tasks'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { anchorAt, orphanAnchors, raiseAnchors } from '@/canvas/anchors'
import { CanvasContextMenu, type MenuTarget, type PlaceTool } from '@/canvas/CanvasContextMenu'
import {
  cloneSnippet,
  copySelection,
  dragCopy,
  edgesToStandIns,
  isStandIn,
  sourceId,
  withStandIns,
  withoutStandIns,
  clipboardId,
  getClipboard,
  setClipboard,
  snippetOrigin,
  type Snippet,
} from '@/canvas/clipboard'
import { markFresh } from '@/canvas/editing'
import { useFit } from '@/canvas/fit-view'
import {
  asLocked,
  lockable,
  lockOf,
  withoutLockedParents,
  undeletable,
  withLock,
  withLockedView,
} from '@/canvas/lock'
import { copyElementLink, useElementLink } from '@/canvas/useElementLink'
import { selectionActions } from '@/canvas/actions'
import { DetailContext, FAR_ZOOM, useBoardDetail } from '@/canvas/detail'
import {
  asGone,
  asHidden,
  hiddenIds,
  hiddenWithEdges,
  hidesContent,
  visibleId,
  withHidden,
} from '@/canvas/hidden'
import { restacked, stackable, type Place } from '@/canvas/order'
import { PulledNote, stickySize, useStackPull, type Pulled } from '@/canvas/stack'
import { useGroupPress } from '@/canvas/useGroupPress'
import { useBoxDrag, useNoLockedZoom } from '@/canvas/useBoxDrag'
import { framesFirst, releaseChildren, reparent, splitDeletion } from '@/canvas/frames'
import { TurnedEdge } from '@/canvas/TurnedEdge'
import { GroupOutlines } from '@/canvas/GroupOutlines'
import {
  groupOffers,
  groupsOf,
  heldIds,
  wholeGroups,
  withGroup,
  withoutGroups,
} from '@/canvas/groups'
import { Guides } from '@/canvas/Guides'
import { CARD_GUESS, columnPositions } from '@/canvas/layout'
import {
  alignShifts,
  alignUnits,
  applyShifts,
  distributeShifts,
  type Alignment,
  type Distribution,
} from '@/canvas/align'
import { absorbCards, MODULE_HEADER } from '@/canvas/modules'
import { useTouchSelect } from '@/canvas/touch-select'
import { PAN_SPEED, useSwipeOwner, useWheel, useWheelMode } from '@/canvas/wheel'
import { moduleControls } from '@/canvas/module-controls'
import { announce, toolPoint } from '@/canvas/arrive'
import { ModuleExpanded } from '@/canvas/ModuleExpanded'
import { AnchorNode } from '@/canvas/nodes/AnchorNode'
import { FrameNode } from '@/canvas/nodes/FrameNode'
import { TaskCardNode } from '@/canvas/nodes/TaskCardNode'
import { ModuleNode } from '@/canvas/nodes/ModuleNode'
import { StickyNode } from '@/canvas/nodes/StickyNode'
import { TextNode } from '@/canvas/nodes/TextNode'
import { CodeNode } from '@/canvas/nodes/CodeNode'
import { conversionOf } from '@/canvas/code/convert'
import { detectLanguage } from '@/canvas/code/detect'
import { CODE_MAX_CHARS } from '@/canvas/code/languages'
import { boardRefs, hasMixedSources, tasksOf } from '@/canvas/node-tasks'
import { useArrivedTasks } from '@/canvas/useArrivedTasks'
import { BoardTasksContext, indexTasks, taskRef, TasksContext } from '@/canvas/tasks-context'
import { useChangedTasks } from '@/canvas/changed-tasks'
import { isLocal } from '@/sources/registry'
import { BoardSourcesContext } from '@/sources/board-sources'
import { Toolbar, type Tool } from '@/canvas/Toolbar'
import { ZoomBar } from '@/canvas/ZoomBar'
import { Opening } from '@/board/Opening'
import { RefreshIndicator } from '@/board/RefreshIndicator'
import { lastFetched, lastSynced, newest } from '@/board/refresh-timing'
import { useCardsForMyDay } from '@/day/on-board'
import { useRefresh, type Guest } from '@/board/useRefresh'
import { useDrawRect, type ScreenRect } from '@/canvas/useDrawRect'
import { useGuides } from '@/canvas/useGuides'
import { useRemoteMotion } from '@/live/motion'
import { withHandles } from '@/canvas/handles'
import {
  FarCard,
  FarFrame,
  FarImage,
  FarModule,
  FarShape,
  FarSticky,
  FarText,
  FarCode,
  farView,
} from '@/canvas/nodes/far'
import { MAX_LIVE_DRAG, useBoardTravel } from '@/live/presence'
import { SelectedByContext, withPresence } from '@/live/PresenceRing'
import { PresenceLayer } from '@/live/PresenceLayer'
import { getAuthStatus } from '@/api/auth'
import { PLANNING_CHANGED_EVENT, PLANNING_KEY, usePlanningQuery } from '@/api/planning'
import { useLiveBoard, type LiveStatus } from '@/live/useLiveBoard'
import { toast } from 'sonner'
import { ERROR_MS } from '@/lib/toast'
import { readViewport, saveViewport } from '@/live/viewport'
import type {
  AppEdge,
  AppNode,
  ImageData,
  ModuleNode as ModuleNodeType,
  TaskCardNode as TaskCardNodeType,
  TimerData,
} from '@/canvas/types'
import { newId } from '@/lib/id'
import { STICKY_MAX_CHARS } from '@/canvas/fit'
import { SHAPE_MIN, SHAPE_SIZE, type ShapeKind } from '@/canvas/shapes'
import { ShapeNode } from '@/canvas/nodes/ShapeNode'
import { ShapeGhost } from '@/canvas/ShapeGhost'
import { Minimap, readMinimapShown, saveMinimapShown } from '@/canvas/Minimap'
import { GuestContext, FarContext, ReadOnlyContext } from '@/canvas/readonly'
import { CLIPBOARD_MARKER, classifyPaste, isTaken, readPasteAs } from '@/canvas/paste'
import { MAX_REFS, resolveAll } from '@/canvas/refs'
import { ActiveTextBar } from '@/canvas/TextBar'
import { loadRichEditor, useEditedId, useTextEditing } from '@/canvas/text-editing'
import { ArrowBar, SelectionBar } from '@/canvas/SelectionBar'
import { LabelEditing } from '@/canvas/label-editing'
import { useArrowLabels } from '@/canvas/useArrowLabels'
import { OPEN_VOTES_EVENT, useVoting, voteElements, VotingContext } from '@/voting/useVoting'
import { VotePanel } from '@/voting/VotePanel'
import { StartVote } from '@/voting/StartVote'
import { VoteResults } from '@/voting/VoteResults'
import { ImportReport } from '@/board/ImportReport'
import { dropReport, importReport } from '@/board/import-report'
import {
  reactionKey,
  reacts,
  ReactionsContext,
  reactors,
  reactionsOf,
  toggled,
  type ReactionId,
  type ReactionsHost,
} from '@/canvas/reactions'
import { barNodes, withStyle, type Kind, type Style } from '@/canvas/selection-props'
import { ExpandedIdContext, ExpandModuleContext } from '@/modules/expanded'
import { ModuleHostContext } from '@/modules/host-context'
import { PlanningContext } from '@/planning/context'
import { getSettings } from '@/api/settings'
import { TypeIconsContext } from '@/canvas/nodes/TaskBits'
import { findModule } from '@/modules/registry'
import type { ModuleHost } from '@/modules/types'
import { dialogOverBoard, useShortcut } from '@/lib/shortcuts'
import { askNotify, primeAudio } from '@/focus/alerts'
import { BESIDE, dropTimers, holdsTimers, TIMER_SIZE } from '@/timers/attach'
import { toolCursor } from '@/canvas/cursors'
import {
  flyTo,
  forgetViews,
  reducedMotion,
  rememberView,
  takeView,
  useCanGoBack,
  useFlashingId,
} from '@/canvas/fly'
import { BoardSearch } from '@/search/BoardSearch'
import { useSearchHits } from '@/search/palette'
import { BoardTimers } from '@/timers/BoardTimers'
import { newTimer, waitsForStatus } from '@/timers/timer'
import { TimerNode } from '@/timers/TimerNode'
import { uploadFile } from '@/api/files'
import { getPack, linkPackSticker, PACK_KEY, packKey, saveToPack } from '@/api/stickers'
import {
  STICKER_DRAG,
  STICKER_SIDE,
  STICKER_GAP,
  stickerSize,
  readStickerChoice,
  STICKER_TONE,
  type StickerChoice,
} from '@/canvas/stickers'
import { mapLimited, placedSize, readPicture, rowAround, sortFiles } from '@/canvas/images'
import { ImageNode } from '@/canvas/nodes/ImageNode'
import { ImagesContext, Uploads, type ImagesHost } from '@/canvas/uploads'
import { useTheme } from '@/lib/theme'
import { didOnboarding } from '@/onboarding/done'
import { topOverlay } from '@/lib/overlays'

// Arrows tied to a turned element leave it along its turned side.
const edgeTypes = { default: TurnedEdge }

const nodeTypes = {
  task_card: withLockedView(
    withPresence(
      paintedView(farView(TaskCardNode, FarCard), TaskCardNode, FarCard, {
        useLook: ({ data }) => useTask(data),
        // The light card has words only for a task that was read.
        inFull: ({ data }, task) => task?.state !== 'ok' || reactionsOf(data).length > 0,
        useHtml: ({ id }) => useInRound(id),
      }),
    ),
  ),
  frame: withLockedView(
    withPresence(paintedView(farView(FrameNode, FarFrame), FrameNode, FrameNode, { floor: true })),
  ),
  sticky: withLockedView(
    withPresence(
      paintedView(farView(StickyNode, FarSticky), StickyNode, FarSticky, {
        inFull: ({ data }) => reactionsOf(data).length > 0,
        // A pile has shadows between its notes.
        useHtml: ({ id, data }) => useInRound(id) || Boolean(data.stack),
      }),
    ),
  ),
  shape: withLockedView(
    withPresence(paintedView(farView(ShapeNode, FarShape), ShapeNode, FarShape)),
  ),
  text: withLockedView(withPresence(paintedView(farView(TextNode, FarText), TextNode, FarText))),
  code: withLockedView(
    withPresence(
      paintedView(farView(CodeNode, FarCode), CodeNode, CodeNode, {
        useLook: ({ id, data }) => useCodeLook(id, data.language),
      }),
    ),
  ),
  // Far out a picture is still itself: its smallest copy is as cheap as a block.
  image: withLockedView(
    withPresence(
      paintedView(farView(ImageNode, FarImage, { anyZoom: true }), ImageNode, FarImage, {
        useLook: useImageLook,
        // Far away it is only a tone: a board of pictures does not load them all.
        inFull: (_, { near }) => near,
        useHtml: ({ id, data }) => useImageTalks(id, data),
      }),
    ),
  ),
  module: withLockedView(withPresence(farView(ModuleNode, FarModule))),
  anchor: AnchorNode,
  timer: withPresence(TimerNode),
}
const defaultEdgeOptions = { markerEnd: { type: MarkerType.ArrowClosed } }

// New cards step down by about one card height so several adds in a row stay readable.
const CASCADE_X = 16
const CASCADE_Y = 96
// Under the 300 ms undo capture, so the close-up joins the add in one undo step.
const CLOSE_UP_MS = 250
// Duplicates land next to the original; a drag shorter than this places a default-size frame.
const DUPLICATE_OFFSET = 24
const MIN_DRAW = 8
// A shape may be dragged out along one axis; the other one then takes the smallest size.
const drawn = ({ width, height }: { width: number; height: number }) =>
  width >= MIN_DRAW || height >= MIN_DRAW
// Same floor as the frame resizer, so a thin drag still makes a usable frame.
const MIN_FRAME = { width: 160, height: 120 }
// An arrow released closer than this to where it started was a click on the handle, not a drag.
const MIN_ARROW = 16

// Half the width of the invisible line xyflow puts along an arrow for the pointer.
const ARROW_REACH = 10

// A link named after an element takes this much of its first line.
const LINK_NAME = 60
// Leaves room for the top bar, the focus capsule and the toolbar over the board.
const FIT_NEW_BOARD = { padding: 0.16, maxZoom: 1, animate: false }
const FIT_BOARD = { padding: 0.1 }
const viewportCenter = () => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 })

const NEW_NODES = {
  frame: { width: 480, height: 320, data: { title: '' } },
  sticky: { width: 200, height: 200, data: { text: '', color: 'yellow' } },
  text: { width: 240, height: undefined, data: { text: '' } },
  code: { width: 480, height: undefined, data: { text: '', language: 'plain' } },
} as const

const LIVE_NOTICE: Partial<Record<LiveStatus, string>> = {
  unavailable: 'Live connection unavailable. Viewing the last saved version.',
  reconnecting: 'Reconnecting…',
  unsaved: 'Not saved yet. Changes are kept in this tab.',
  full: 'This board is full right now.',
  outdated: 'A new version of tiko is out. Reload to keep editing.',
}
const NO_ICONS: Record<string, string> = {}
const GUEST_FULL = 'Many people are viewing this board. It updates every few seconds.'

export function BoardCanvas({
  board,
  viewer,
  onAccessChanged,
  guest,
}: {
  board: Board
  viewer: boolean
  onAccessChanged: () => void
  /** Set when the board is shown by its public link: view-only, no socket, no people. */
  guest?: Guest
}) {
  const me =
    useQuery({ queryKey: ['auth'], queryFn: getAuthStatus, enabled: !guest }).data?.me ?? undefined
  const planningData = usePlanningQuery(!guest).data
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings, enabled: !guest }).data
  const typeIcons = (guest ? guest.typeIcons : settings?.type_icons) ?? NO_ICONS
  const queryClient = useQueryClient()
  useEffect(() => {
    const reread = () => queryClient.invalidateQueries({ queryKey: PLANNING_KEY })
    window.addEventListener(PLANNING_CHANGED_EVENT, reread)
    return () => window.removeEventListener(PLANNING_CHANGED_EVENT, reread)
  }, [queryClient])
  const guestPlanning = guest?.planning
  const planning = useMemo(
    () =>
      guest
        ? {
            enabled: Boolean(guestPlanning),
            types: guestPlanning?.types ?? [],
            people: guestPlanning?.people ?? [],
            fields: guestPlanning?.fields ?? [],
            views: [],
            daysOff: guestPlanning?.daysOff ?? [],
          }
        : {
            enabled: planningData?.enabled ?? false,
            types: planningData?.types ?? [],
            people: planningData?.people ?? [],
            fields: planningData?.fields ?? [],
            views: planningData?.views ?? [],
            daysOff: planningData?.daysOff ?? [],
          },
    [guest, guestPlanning, planningData],
  )
  const live = useLiveBoard(
    board,
    viewer,
    onAccessChanged,
    me,
    guest && `${guest.token}/live/${guest.room}`,
  )
  const liveNotice = guest && live.status === 'full' ? GUEST_FULL : LIVE_NOTICE[live.status]
  const onLive = guest?.onLive
  useEffect(() => onLive?.(live.status === 'live'), [onLive, live.status])
  const { nodes, setNodes, onNodesChange, edges, setEdges, onEdgesChange } = live
  // Until the first sync the saved board is shown and cannot be edited.
  const readOnly = viewer || !live.editable
  const voting = useVoting(board.id, !guest)
  const votingRound = voting.running
  // Elements of the running vote, and the frames that hold them: nobody deletes them until it ends.
  const locked = useMemo(() => {
    if (!votingRound) return null
    const ids = new Set(votingRound.elements)
    for (const node of nodes) if (ids.has(node.id) && node.parentId) ids.add(node.parentId)
    return ids
  }, [votingRound, nodes])
  const lockedRef = useRef(locked)
  useLayoutEffect(() => {
    lockedRef.current = locked
  }, [locked])
  // Elements locked in place, and the frames that hold them.
  const fixed = useMemo(() => undeletable(nodes), [nodes])
  const fixedRef = useRef(fixed)
  useLayoutEffect(() => {
    fixedRef.current = fixed
  }, [fixed])
  // Elements a locked one of their group keeps in place.
  const held = useMemo(() => heldIds(nodes), [nodes])
  // Fetched while the board is quiet, so the first double-click finds the editor here.
  useEffect(() => {
    if (readOnly) return
    const load = () => void loadRichEditor().catch(() => {})
    if (!('requestIdleCallback' in window)) {
      const timer = setTimeout(load, 1500)
      return () => clearTimeout(timer)
    }
    const wait = window.requestIdleCallback(load, { timeout: 4000 })
    return () => window.cancelIdleCallback(wait)
  }, [readOnly])
  const [voteStarting, setVoteStarting] = useState(false)
  // Shown on a board just made from a file, until closed.
  const [report, setReport] = useState(() => importReport(board.id))
  // The round whose results are open; null lists the board's past votes.
  const [results, setResults] = useState<string | null | undefined>(undefined)
  const lastRunning = useRef<string | null>(null)
  useEffect(() => {
    const was = lastRunning.current
    lastRunning.current = votingRound?.id ?? null
    // A round that just ended opens its results for everyone on the board.
    if (was && !votingRound) setResults(was)
  }, [votingRound])
  useEffect(() => {
    const open = () => setResults(null)
    window.addEventListener(OPEN_VOTES_EVENT, open)
    return () => window.removeEventListener(OPEN_VOTES_EVENT, open)
  }, [])
  // Each person keeps their own view of a board; one they have not opened here fits its content.
  const [lastView] = useState(() => readViewport(board.id))
  const [firstView] = useState(() => lastView ?? { x: 0, y: 0, zoom: 1 })
  const [added, setAdded] = useState<Record<string, Task>>({})
  const [tool, setTool] = useState<Tool>('select')
  const [minimapShown, setMinimapShown] = useState(readMinimapShown)
  const [boardFits, setBoardFits] = useState(false)
  const toggleMinimap = () => {
    saveMinimapShown(!minimapShown)
    setMinimapShown(!minimapShown)
  }
  const [connecting, setConnecting] = useState(false)
  const [menuTarget, setMenuTarget] = useState<MenuTarget | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  // The view of it is on its way back into the block.
  const [folding, setFolding] = useState(false)
  const changed = useChangedTasks()
  const refresh = useRefresh(board.id, { background: !guest && waitsForStatus(nodes), guest })
  const trackers = (refresh.data?.sources ?? []).filter(({ id }) => !isLocal(id))
  const tasks = useMemo(
    () =>
      indexTasks(
        newest([board.tasks, added, refresh.data?.tasks ?? {}, changed]),
        board.default_source,
      ),
    [board.tasks, board.default_source, added, refresh.data, changed],
  )
  useArrivedTasks(nodes, tasks, refresh.refetch)
  useCardsForMyDay(
    (ref) =>
      nodes.find(
        (n) =>
          n.type === 'task_card' &&
          taskRef({ ...n.data, source: n.data.source || board.default_source }) === ref,
      )?.id,
  )
  const shownRefs = boardRefs(nodes)
  const boardTasks = useMemo(() => tasksOf(shownRefs, tasks), [shownRefs, tasks])
  const mixed = hasMixedSources(nodes, board.default_source)
  const boardSources = useMemo(
    () => ({ mixed, defaultSource: board.default_source }),
    [mixed, board.default_source],
  )
  const flow = useReactFlow<AppNode, AppEdge>()
  const { screenToFlowPosition, deleteElements, getNodes, getEdges, updateNode } = flow
  const fit = useFit()
  // A board opened here for the first time fits its content once the flow has it and a size.
  const panZoom = useStore((state) => state.panZoom)
  const ready = useStore(
    (state) => state.width > 0 && state.height > 0 && state.nodeLookup.size > 0,
  )
  // Per pan-zoom: a remounted flow brings a new one that starts again from the top-left.
  const fittedWith = useRef<unknown>(null)
  const arrived = useRef(false)
  const linked = useElementLink(
    nodes,
    (id) => flow.getNode(id) !== undefined || flow.getEdge(id) !== undefined,
    {
      settled: Boolean(guest) || live.status !== 'connecting',
      synced: Boolean(guest) || live.status === 'live',
    },
    (id, on) => {
      fittedWith.current = on
      // "Back" returns to where the person was on this board; a first visit has no such place.
      if (lastView || arrived.current) rememberView(flow.getViewport())
      arrived.current = true
      jumpTo(id)
    },
  )
  useEffect(() => {
    if (linked || lastView !== null || !panZoom || !ready || fittedWith.current === panZoom) return
    const frame = requestAnimationFrame(() => {
      fittedWith.current = panZoom
      arrived.current = true
      fit(FIT_NEW_BOARD)
    })
    return () => cancelAnimationFrame(frame)
  }, [linked, lastView, panZoom, ready, fit])
  const theme = useTheme().resolved
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rectangle')
  // Frames and shapes are drawn by dragging; the other creation tools place on a click.
  const drawing = tool === 'frame' || tool === 'shape'
  const placing =
    drawing || tool === 'sticky' || tool === 'text' || tool === 'code' || tool === 'timer'
  // Last pointer position over the canvas, where pasted items land.
  const pointer = useRef<XYPosition | null>(null)
  // Screen point where the current arrow drag started.
  const connectFrom = useRef<XYPosition | null>(null)

  useShortcut('cancel', () => setTool('select'), { preventDefault: false })

  const canGoBack = useCanGoBack()
  useEffect(() => forgetViews, [])
  const goBack = () => {
    const view = takeView()
    if (view) void flow.setViewport(view, { duration: reducedMotion() ? 0 : 400 })
  }
  useShortcut('back', goBack, { enabled: canGoBack && !expandedId })

  const flashId = useFlashingId()
  const hits = useSearchHits()
  const { drags } = live
  const originOf = useCallback(
    (id: string) => flow.getInternalNode(id)?.internals.positionAbsolute,
    [flow],
  )
  // Other people's moves in progress; arrows and everything else placed from a node follow.
  const boardView = useCreateLiveView()
  const { detail, far } = useBoardDetail(boardView)
  const stage = useStage(boardView)
  const [dragFrom, setDragFrom] = useState<Map<string, XYPosition> | null>(null)
  // The drop may come before React has drawn the start, so it reads this instead.
  const dragFromNow = useRef<Map<string, XYPosition> | null>(null)
  // Set only while a drag that started with Alt runs; a missed drag end leaves no stand-ins.
  const copying = dragFrom !== null && nodes.some((n) => n.dragging)
  // A stand-in is an empty box over its picture, and xyflow, once it has measured one, finds nothing
  // there to tie an arrow to. Given anew after that, it has its handles again.
  useEffect(() => {
    if (!PAINTED || !copying) return
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setDragFrom((from) => from && new Map(from)))
    })
    return () => cancelAnimationFrame(frame)
  }, [copying])
  const moving = useRemoteMotion(nodes, drags, live.glide, originOf, useBoardTravel())
  // A style tried on the selection from the bar: drawn here only, never saved or sent.
  const [preview, setPreview] = useState<Style | null>(null)
  const labels = useArrowLabels({ edges, setEdges, hits, readOnly, far })
  // Hidden with its frame, for everyone; a text being typed here waits until it is done.
  const editedId = useEditedId()
  const gone = useMemo(() => {
    const ids = hiddenIds(nodes)
    if (editedId) ids.delete(editedId)
    return hiddenWithEdges(nodes, edges, ids)
  }, [nodes, edges, editedId])
  useEffect(() => {
    if (nodes.some((n) => n.selected && gone.nodes.has(n.id)))
      setNodes((current) =>
        current.map((n) => (n.selected && gone.nodes.has(n.id) ? { ...n, selected: false } : n)),
      )
    if (edges.some((e) => e.selected && gone.edges.has(e.id)))
      setEdges((current) =>
        current.map((e) => (e.selected && gone.edges.has(e.id) ? { ...e, selected: false } : e)),
      )
  }, [nodes, edges, gone, setNodes, setEdges])
  // xyflow goes over the whole board for a new list, and most steps of a drag change no arrow.
  const [keepArrows] = useState(sameList<AppEdge>)
  const shown = useMemo(() => {
    const painted =
      preview === null
        ? moving
        : moving.map((n) => (n.selected && !lockOf(n) ? withStyle(n, preview) : n))
    const standing = copying ? withStandIns(painted, dragFrom) : painted
    const arrows = copying ? edgesToStandIns(labels.shown, standing) : labels.shown
    const raised = raiseAnchors(
      standing.map((n) =>
        asHidden(
          asLocked(withHandles(n), fixed.has(n.id), held.has(n.id)),
          gone.nodes.has(sourceId(n.id)),
        ),
      ),
      gone.edges.size ? arrows.map((e) => (gone.edges.has(e.id) ? asGone(e) : e)) : arrows,
    )
    raised.edges = keepArrows(raised.edges)
    if (!flashId && !hits && !locked) return raised
    const inVote = new Set(votingRound?.elements)
    return {
      ...raised,
      nodes: raised.nodes.map((n) => {
        // A timer flashes its own cube; any other node the board moved to flashes its frame.
        const flash = n.id === flashId && n.type !== 'timer'
        const hit = hits?.has(n.id)
        const voted = inVote.has(n.id)
        const kept = locked?.has(n.id)
        if (!flash && !hit && !kept) return n
        return {
          ...n,
          ...(kept && { deletable: false }),
          className: [n.className, flash && 'node-flash', hit && 'search-hit', voted && 'in-vote']
            .filter(Boolean)
            .join(' '),
        }
      }),
    }
  }, [
    moving,
    preview,
    labels.shown,
    flashId,
    hits,
    copying,
    dragFrom,
    locked,
    fixed,
    votingRound,
    gone,
    keepArrows,
  ])

  // What the others see of this person: what is selected, and nodes on their way while dragged.
  const { presence } = live
  const selectedKey = nodes
    .filter((n) => n.selected)
    .map((n) => n.id)
    .join(' ')
  useEffect(() => {
    presence.selected(selectedKey ? selectedKey.split(' ') : [])
  }, [presence, selectedKey])
  const store = useStoreApi<AppNode, AppEdge>()
  const tellDrag = useCallback(
    (all: AppNode[]) => {
      const dragged = all.filter((n) => n.dragging)
      if (dragged.length === 0 || dragged.length > MAX_LIVE_DRAG) return presence.drag(null)
      presence.drag(
        Object.fromEntries(
          dragged.map((n) => {
            const at = store.getState().nodeLookup.get(n.id)?.internals.positionAbsolute
            const { x, y } = at ?? n.position
            const by = stage?.shiftOf(n.id)
            return [n.id, { x: x + (by?.x ?? 0), y: y + (by?.y ?? 0) }]
          }),
        ),
      )
    },
    [presence, store, stage],
  )
  useEffect(() => tellDrag(nodes), [tellDrag, nodes])
  useEffect(() => stage?.onCarry(() => tellDrag(store.getState().nodes)), [stage, tellDrag, store])
  const [carry] = useState(
    () =>
      stage &&
      createCarry({
        nodeOf: (id) => store.getState().nodeLookup.get(id)?.internals.userNode,
        show: stage.carry,
      }),
  )
  // The canvas went in the middle of a drag: React takes it on from where the hand is.
  useEffect(() => stage?.whenReady(() => void (stage.ready() || carry?.settle())), [stage, carry])
  const [box] = useState(
    () => stage && createBox(() => store.getState().userSelectionRect !== null),
  )
  const onNodesChangePainted = useCallback<OnNodesChange<AppNode>>(
    (changes) => {
      // Until the canvas is there nothing would move what is in hand.
      if (!stage?.ready() || !carry || !box) return onNodesChange(changes)
      box.nodes(changes, {
        marksOf: (id) => {
          const node = store.getState().nodeLookup.get(id)
          return node ? [node, node.internals.userNode] : []
        },
        mark: stage.box,
        pass: (rest) => carry.change(rest, onNodesChange),
      })
    },
    [stage, carry, box, store, onNodesChange],
  )
  const onEdgesChangePainted = useCallback<OnEdgesChange<AppEdge>>(
    (changes) => {
      if (!stage || !box) return onEdgesChange(changes)
      box.edges(changes, {
        marksOf: (id) => {
          const edge = store.getState().edgeLookup.get(id)
          return edge ? [edge] : []
        },
        mark: stage.boxArrow,
        pass: onEdgesChange,
      })
    },
    [stage, box, store, onEdgesChange],
  )
  useEffect(
    () =>
      box
        ? store.subscribe((now, was) => {
            if (was.userSelectionRect && !now.userSelectionRect) box.settle()
          })
        : undefined,
    [box, store],
  )
  const guides = useGuides(onNodesChangePainted)
  const touch = useTouchSelect()
  const boxDrag = useBoxDrag(tool === 'select')
  // Held Space pans the board from any spot, as the hand does; a drag on its way goes on.
  const spaceHeld = useKeyPress('Space')
  const panning = spaceHeld && !nodes.some((n) => n.dragging)
  // The press that panned ends as a click on what is under the pointer; it selects nothing.
  const pannedPress = useRef(false)
  const wheel = useWheel()
  // State, not a ref: the surface mounts after the first render, once the board loads.
  const [surfaceEl, setSurfaceEl] = useState<HTMLDivElement | null>(null)
  // Before the modes: it may hand them a wheel that a block under the pointer would keep.
  useSwipeOwner(surfaceEl)
  useWheelMode(surfaceEl, wheel)
  useNoLockedZoom(surfaceEl, far, tool === 'hand')
  const { nodes: touchNodes, edges: touchEdges } = touch
  // A card drawn in full for the first time takes its real size, and each one would redraw the
  // whole board mid-pan: 25 ms on 2000 elements. Sizes wait and go in one change.
  const heldSizes = useRef(new Map<string, NodeDimensionChange>())
  const holdSize = useCallback(
    (change: NodeChange<AppNode>) => {
      if (change.type !== 'dimensions' || 'resizing' in change || change.setAttributes) return false
      // An element measured for the first time is waited for: a new card is placed by its size.
      if (!flow.getNode(change.id)?.measured?.width) return false
      heldSizes.current.set(change.id, change)
      return true
    },
    [flow],
  )
  const onNodesChangeShown = useMemo(() => {
    const change = touchNodes((changes) => {
      const { nodeLookup, userSelectionRect } = store.getState()
      const whole = wholeGroups(changes, flow.getNodes(), userSelectionRect !== null, (id) => {
        // xyflow marked the node already; the mark goes back to what the board has.
        const node = nodeLookup.get(id)
        if (node) node.selected = node.internals.userNode.selected
      })
      if (whole.length) guides.onNodesChange(whole)
    })
    // Stand-ins are drawn only; xyflow still measures them.
    return (changes: Parameters<typeof change>[0]) => {
      const real = changes.filter((c) => !('id' in c) || !isStandIn(c.id))
      const now = detail.isBusy() ? real.filter((c) => !holdSize(c)) : real
      if (now.length) change(now)
    }
  }, [touchNodes, guides.onNodesChange, store, flow, detail, holdSize])
  useEffect(
    () =>
      detail.onIdle(() => {
        const sizes = [...heldSizes.current.values()].filter((c) =>
          store.getState().nodeLookup.has(c.id),
        )
        heldSizes.current.clear()
        if (sizes.length) onNodesChangeShown(sizes)
      }),
    [detail, store, onNodesChangeShown],
  )
  const onEdgesChangeShown = useMemo(
    () => touchEdges(onEdgesChangePainted),
    [touchEdges, onEdgesChangePainted],
  )
  useShortcut('undo', live.undo, { enabled: !readOnly, ignoreEventWhen: dialogOverBoard })
  useShortcut('redo', live.redo, { enabled: !readOnly, ignoreEventWhen: dialogOverBoard })

  // Cards placed on a guess, closed up once measured; quick enough to stay one undo step.
  const closeUp = useRef<{
    ids: string[]
    center: XYPosition
    at: XYPosition[]
    since: number
  } | null>(null)
  useEffect(() => {
    const pending = closeUp.current
    if (!pending) return
    if (performance.now() - pending.since > CLOSE_UP_MS) {
      closeUp.current = null
      return
    }
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const sizes = pending.ids.map((id) => byId.get(id)?.measured)
    if (sizes.some((s) => !s?.width || !s?.height)) return
    closeUp.current = null
    const target = columnPositions(
      sizes.map((s) => ({ width: s?.width ?? 0, height: s?.height ?? 0 })),
      pending.center,
    )
    const shift = new Map(
      pending.ids.map((id, i) => [
        id,
        { x: target[i].x - pending.at[i].x, y: target[i].y - pending.at[i].y },
      ]),
    )
    // A shift, not a position: a card may already sit in a frame, relative to it.
    setNodes((current) =>
      reparent(
        current.map((n) => {
          const d = shift.get(n.id)
          return d ? { ...n, position: { x: n.position.x + d.x, y: n.position.y + d.y } } : n
        }),
        pending.ids,
      ),
    )
  }, [nodes, setNodes])

  // One card goes to the point or cascades from the viewport center; several form columns there.
  const addCards = useCallback(
    (list: Task[], at?: XYPosition) => {
      didOnboarding('add_card')
      setAdded((current) => ({
        ...current,
        ...Object.fromEntries(list.map((t) => [taskRef(t), t])),
      }))
      const center = screenToFlowPosition(at ?? viewportCenter())
      // Ids and the close-up are set out here: React may run the updater twice.
      const ids = list.map(() => newId())
      announce(ids, at ? undefined : toolPoint('tool-card'))
      const guess = columnPositions(
        list.map(() => CARD_GUESS),
        center,
      )
      if (list.length > 1) closeUp.current = { ids, center, at: guess, since: performance.now() }
      setNodes((current) => {
        const step = current.length % 5
        const positions =
          list.length > 1
            ? guess
            : [
                at
                  ? center
                  : { x: center.x - 128 + step * CASCADE_X, y: center.y - 200 + step * CASCADE_Y },
              ]
        const fresh: AppNode[] = list.map((task, i) => ({
          id: ids[i],
          type: 'task_card',
          position: positions[i],
          data: { key: task.key, source: task.source, collapsed: false },
        }))
        return reparent([...current, ...fresh], ids)
      })
    },
    [screenToFlowPosition, setNodes],
  )

  // A new frame takes in the loose elements under it, as if they had been dropped there.
  const addFrame = (frame: AppNode) =>
    setNodes((current) =>
      reparent(
        framesFirst([...current, frame]),
        current.filter((n) => n.type !== 'frame' && !n.parentId && !lockOf(n)).map((n) => n.id),
      ),
    )

  const insert = (snippet: Snippet, delta: XYPosition) => {
    const copy = cloneSnippet(snippet, delta)
    setAdded((current) => ({ ...current, ...copy.tasks }))
    setNodes((current) =>
      reparent(
        framesFirst([...current.map((n) => ({ ...n, selected: false })), ...copy.nodes]),
        copy.nodes.filter((n) => !n.parentId).map((n) => n.id),
      ),
    )
    setEdges((current) => [...current.map((e) => ({ ...e, selected: false })), ...copy.edges])
  }

  const { patchData } = live
  const uploads = useMemo(() => {
    if (guest) return null
    const store: Uploads = new Uploads(
      (file) => uploadFile(board.id, file),
      (id, stored, look) => {
        // Outside the undo history: Undo takes back the person's edit, not the upload. Copies
        // made while it ran look the same and get the file too. The server's colour is kept,
        // so everyone sees the same tone before the picture loads.
        const patch = {
          file: stored.id,
          color: stored.color,
          moving: stored.moving || undefined,
          since: undefined,
        }
        for (const node of getNodes()) {
          if (node.type !== 'image' || node.data.file) continue
          const copy =
            node.data.w === look.w && node.data.h === look.h && node.data.color === look.color
          if (node.id === id || copy) patchData(node.id, patch)
        }
        if (!getNodes().some((node) => node.id === id)) store.drop(id)
      },
    )
    return store
  }, [guest, board.id, patchData, getNodes])
  useEffect(() => () => uploads?.dispose(), [uploads])
  // A failed upload of an element that is gone has nothing left to retry for.
  useEffect(() => {
    if (!uploads) return
    const here = new Set(nodes.map((node) => node.id))
    for (const id of uploads.failed()) if (!here.has(id)) uploads.drop(id)
  }, [nodes, uploads])
  const guestToken = guest?.token
  const images = useMemo<ImagesHost>(
    () => ({
      source: guestToken ? { token: guestToken } : { boardId: board.id },
      uploads,
      again: async (id, picked) => {
        const { pictures, refused } = sortFiles([picked])
        const picture = pictures.length ? await readPicture(pictures[0]).catch(() => null) : null
        if (refused.length || !picture)
          toast.error('Not added', {
            description: refused[0] ?? `${picked.name}: cannot be read`,
            duration: ERROR_MS,
          })
        const node = getNodes().find((n) => n.id === id)
        if (node?.type !== 'image' || !picture || !uploads) return
        // The file picked may differ from the one that never arrived: the element takes its
        // shape, keeping its width.
        const look = { w: picture.width, h: picture.height, color: picture.color }
        patchData(id, { ...look, since: new Date().toISOString() })
        if (node.width) updateNode(id, { height: (node.width * look.h) / look.w })
        uploads.add(id, pictures[0], look, picture.still)
      },
    }),
    [guestToken, board.id, uploads, getNodes, patchData, updateNode],
  )
  const boardPeople = useQuery({
    queryKey: ['board-people', board.id],
    queryFn: () => listBoardPeople(board.id),
    enabled: !guest,
  }).data
  const meId = me?.id
  const reactions = useMemo<ReactionsHost>(() => {
    const names = guest ? null : new Map(boardPeople?.map((p) => [p.id, p.name]))
    // Outside the undo history: a reaction is taken back with its chip, not with Ctrl+Z.
    const react = (ids: string[], id: ReactionId) => {
      if (!meId) return
      const targets = getNodes().filter((n) => ids.includes(n.id) && reacts(n.type))
      const next = toggled(
        targets.map((n) => n.data),
        meId,
        id,
      )
      targets.forEach((n, index) => patchData(n.id, { [reactionKey(meId)]: next[index] }))
    }
    return {
      me: meId,
      names,
      react: readOnly || !meId ? undefined : react,
      source: images.source,
    }
  }, [guest, boardPeople, meId, readOnly, getNodes, patchData, images.source])

  // Each picture shows at once from the file; the upload runs behind it.
  const addImages = async (files: File[], screen: XYPosition) => {
    const { pictures, refused } = sortFiles(files)
    // Two at a time: each decode holds the whole picture in memory for a moment.
    const read = await mapLimited(pictures, 2, (file) => readPicture(file).catch(() => null))
    const ready = pictures.flatMap((file, i) => {
      const picture = read[i]
      if (!picture) refused.push(`${file.name || 'Picture'}: cannot be read`)
      return picture ? [{ file, picture }] : []
    })
    if (refused.length)
      toast.error('Not added', { description: refused.join('\n'), duration: ERROR_MS })
    if (!ready.length || !uploads) return
    const sizes = ready.map(({ picture }) => placedSize(picture.width, picture.height))
    const corners = rowAround(screenToFlowPosition(screen), sizes)
    const added = ready.map(
      ({ picture }, i) =>
        ({
          id: newId(),
          type: 'image',
          position: corners[i],
          ...sizes[i],
          selected: true,
          data: {
            w: picture.width,
            h: picture.height,
            color: picture.color,
            since: new Date().toISOString(),
          },
        }) as AppNode,
    )
    setNodes((current) =>
      reparent(
        [...current.map((n) => ({ ...n, selected: false })), ...added],
        added.map((n) => n.id),
      ),
    )
    ready.forEach(({ file, picture }, i) =>
      uploads.add(added[i].id, file, added[i].data as ImageData, picture.still),
    )
  }

  // A built-in sticker is named by its code and drawn by the server for everyone; one of the
  // pack is stored already and only has to be let onto the board.
  const addSticker = async (choice: StickerChoice, screen: XYPosition) => {
    if (readOnly) return
    const center = screenToFlowPosition(screen)
    let data: ImageData
    let size = { width: STICKER_SIDE, height: STICKER_SIDE }
    if ('code' in choice) {
      data = { w: 256, h: 256, color: STICKER_TONE, moving: true, sticker: choice.code }
    } else {
      const file = await linkPackSticker(board.id, choice.pack.id).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'The sticker is not available'
        toast.error('Not added', { description: message, duration: ERROR_MS })
        return null
      })
      if (!file) return
      data = {
        file: file.id,
        w: file.width,
        h: file.height,
        color: file.color,
        moving: file.moving || undefined,
      }
      size = stickerSize(file.width, file.height)
    }
    // Picked one after another, stickers line up to the right instead of hiding each other.
    const position = { x: center.x - size.width / 2, y: center.y - size.height / 2 }
    // Compared on the board, not inside a frame: a sticker that landed in one sits there by
    // its frame's corner.
    const taken = () =>
      getNodes().some((n) => {
        const at = originOf(n.id) ?? n.position
        return Math.abs(at.x - position.x) < 1 && Math.abs(at.y - position.y) < 1
      })
    while (taken()) position.x += STICKER_SIDE + STICKER_GAP
    const node = {
      id: newId(),
      type: 'image',
      position,
      ...size,
      selected: true,
      data,
    } as AppNode
    setNodes((current) =>
      reparent([...current.map((n) => ({ ...n, selected: false })), node], [node.id]),
    )
  }

  // Pictures in the pack already: saving them again would change nothing.
  const pack = useQuery({
    queryKey: packKey(me?.workspace?.id),
    queryFn: getPack,
    enabled: !guest && !readOnly,
  })
  const savedStickers = useMemo(() => new Set(pack.data?.map((s) => s.file.id)), [pack.data])

  const saveSticker = (file: string) =>
    saveToPack(file).then(
      () => {
        void queryClient.invalidateQueries({ queryKey: PACK_KEY })
        toast.success('Saved to stickers', {
          description: 'Everyone in the workspace finds it in the sticker panel.',
        })
      },
      (error: unknown) =>
        toast.error('Not saved', {
          description: error instanceof Error ? error.message : 'Try again in a moment.',
          duration: ERROR_MS,
        }),
    )

  const addPastedNote = (text: string, screen: XYPosition) => {
    const kind = readPasteAs()
    const { width, height, data } = NEW_NODES[kind]
    const point = screenToFlowPosition(screen)
    const node = {
      id: newId(),
      type: kind,
      position: { x: point.x - width / 2, y: point.y - (height ?? 0) / 2 },
      width,
      ...(height ? { height } : { initialHeight: 28 }),
      selected: true,
      data: { ...data, text: kind === 'sticky' ? text.slice(0, STICKY_MAX_CHARS) : text },
    } as AppNode
    setNodes((current) =>
      reparent([...current.map((n) => ({ ...n, selected: false })), node], [node.id]),
    )
  }

  // A code block of the copied text, in the language it is plainly written in.
  const addCode = (text: string, screen: XYPosition) => {
    if (!text.trim()) return
    const point = screenToFlowPosition(screen)
    const { width } = NEW_NODES.code
    const node: AppNode = {
      id: newId(),
      type: 'code',
      position: { x: point.x - width / 2, y: point.y },
      width,
      initialHeight: 28,
      selected: true,
      data: { text: text.slice(0, CODE_MAX_CHARS), language: detectLanguage(text) },
    }
    setNodes((current) =>
      reparent([...current.map((n) => ({ ...n, selected: false })), node], [node.id]),
    )
  }
  // Shift turns the next paste into code; the paste event itself does not say Shift was down.
  const pasteAsCode = useRef(false)
  useShortcut(
    'pasteCode',
    () => {
      pasteAsCode.current = true
      setTimeout(() => (pasteAsCode.current = false), 500)
    },
    { enabled: !readOnly, preventDefault: false },
  )
  useCommands(
    readOnly
      ? []
      : [
          {
            id: 'paste-code',
            title: 'Paste as code',
            group: 'Commands',
            Icon: Code,
            shortcut: 'pasteCode',
            run: () =>
              void navigator.clipboard.readText().then(
                (text) => addCode(text, viewportCenter()),
                () =>
                  toast.error('Not pasted', {
                    description: 'The browser did not allow the clipboard. Press ⇧⌘V instead.',
                  }),
              ),
          },
        ],
  )

  // Native clipboard events rather than shortcuts: only they can read and write the
  // system clipboard. Both step aside for text fields, dialogs and selected page text.
  const clipboard = useRef<Record<'copy' | 'cut' | 'paste', (event: ClipboardEvent) => void>>(null)
  const cutting = useRef(false)
  useEffect(() => {
    const copy = (event: ClipboardEvent) => {
      if (isTaken(event) || !window.getSelection()?.isCollapsed) return false
      const snippet = copySelection(getNodes(), getEdges(), tasks)
      if (!snippet) return false
      event.preventDefault()
      event.clipboardData?.setData(CLIPBOARD_MARKER, setClipboard(snippet))
      return true
    }
    clipboard.current = {
      copy,
      cut: (event) => {
        if (readOnly || expandedId) return
        if (!copy(event)) return
        // The copy holds a frame's children too, so they leave with it instead of staying behind.
        cutting.current = true
        void deleteElements({
          nodes: getNodes().filter((n) => n.selected),
          edges: getEdges().filter((e) => e.selected),
        }).finally(() => {
          cutting.current = false
        })
      },
      paste: (event) => {
        if (readOnly || isTaken(event) || !event.clipboardData) return
        if (pasteAsCode.current) {
          pasteAsCode.current = false
          event.preventDefault()
          return addCode(
            event.clipboardData.getData('text/plain'),
            pointer.current ?? viewportCenter(),
          )
        }
        const paste = classifyPaste(event.clipboardData, clipboardId())
        if (!paste) return
        event.preventDefault()
        const screen = pointer.current ?? viewportCenter()
        const snippet = getClipboard()
        if (paste.kind === 'elements' && snippet) {
          const target = screenToFlowPosition(screen)
          const origin = snippetOrigin(snippet)
          insert(snippet, { x: target.x - origin.x, y: target.y - origin.y })
        } else if (paste.kind === 'refs') {
          if (paste.more)
            toast(`Adding the first ${MAX_REFS} tasks`, {
              description: `Paste the rest separately: up to ${MAX_REFS} at a time.`,
            })
          void resolveAll(paste.refs).then(({ tasks: found, failed }) => {
            if (found.length > 0) {
              addCards(found, screen)
              didOnboarding('paste_link')
            }
            if (failed.length > 0)
              toast.error('Not added', {
                description: failed.map((f) => `${f.ref}: ${f.message}`).join('\n'),
                duration: ERROR_MS,
              })
          })
        } else if (paste.kind === 'files') {
          void addImages(paste.files, screen)
        } else if (paste.kind === 'text') {
          addPastedNote(paste.text, screen)
        }
      },
    }
  })
  useEffect(() => {
    const copy = (event: ClipboardEvent) => clipboard.current?.copy(event)
    const cut = (event: ClipboardEvent) => clipboard.current?.cut(event)
    const paste = (event: ClipboardEvent) => clipboard.current?.paste(event)
    document.addEventListener('copy', copy)
    document.addEventListener('cut', cut)
    document.addEventListener('paste', paste)
    return () => {
      document.removeEventListener('copy', copy)
      document.removeEventListener('cut', cut)
      document.removeEventListener('paste', paste)
    }
  }, [])
  const duplicate = () => {
    const snippet = copySelection(nodes, edges, tasks)
    if (snippet) insert(snippet, { x: DUPLICATE_OFFSET, y: DUPLICATE_OFFSET })
  }
  useShortcut('duplicate', duplicate, { enabled: !readOnly })
  useShortcut('selectAll', () => {
    setNodes((current) =>
      current.map((n) => ({ ...n, selected: !lockOf(n) && !gone.nodes.has(n.id) })),
    )
    setEdges((current) => current.map((e) => ({ ...e, selected: !gone.edges.has(e.id) })))
  })

  // A timer placed on an element attaches to it; on an empty spot it stays free.
  const addTimer = (at: { screen: XYPosition } | { holder: AppNode }) => {
    // Clicks are the gestures browsers need for the permission prompt and for sound.
    void askNotify()
    primeAudio()
    const id = newId()
    didOnboarding('set_timer')
    const base = { id, type: 'timer', width: TIMER_SIZE, height: TIMER_SIZE } as const
    const data = newTimer(Date.now())
    markFresh(id)
    if ('holder' in at) {
      const node: AppNode = { ...base, parentId: at.holder.id, position: BESIDE, data }
      return setNodes((current) => [...current, node])
    }
    const point = screenToFlowPosition(at.screen)
    const position = { x: point.x - TIMER_SIZE / 2, y: point.y - TIMER_SIZE / 2 }
    setNodes((current) =>
      reparent(dropTimers([...current, { ...base, position, data }], [id]), [id]),
    )
  }

  const updateTimer = useCallback(
    (id: string, change: (data: TimerData) => TimerData) =>
      setNodes((current) =>
        current.map((n) =>
          n.id === id && n.type === 'timer' ? { ...n, data: change(n.data) } : n,
        ),
      ),
    [setNodes],
  )
  const openTimer = useCallback(
    (id: string) => {
      rememberView(flow.getViewport())
      flyTo(flow, visibleId(getNodes(), id))
    },
    [flow, getNodes],
  )

  const placeAt = (kind: PlaceTool, screen: XYPosition) => {
    if (kind === 'timer') return addTimer({ screen })
    const { width, height, data } = NEW_NODES[kind]
    const point = screenToFlowPosition(screen)
    const node = {
      id: newId(),
      type: kind,
      position: { x: point.x - width / 2, y: point.y - (height ?? 0) / 2 },
      width,
      // Text grows with its content; initialHeight shows it before measuring, so the editor can focus.
      ...(height ? { height } : { initialHeight: 28 }),
      data: { ...data },
    } as AppNode
    if (kind === 'frame') return addFrame(node)
    markFresh(node.id)
    if (kind === 'sticky') announce([node.id])
    // A new code block comes selected, so its language can be picked right away.
    const others = (current: AppNode[]) =>
      kind === 'code' ? current.map((n) => ({ ...n, selected: false })) : current
    const added = kind === 'code' ? { ...node, selected: true } : node
    setNodes((current) => reparent([...others(current), added], [node.id]))
  }

  // The store also holds what is only drawn, such as the stand-ins of a copying drag.
  // Not `getNodes()`: that copies each element, and a drop would draw the whole board again.
  const boardNodes = () =>
    withoutStandIns(store.getState().nodes).map((n) => asHidden(carry?.placed(n) ?? n, false))

  // Cards dropped on a module that takes them join it; the rest may change frames.
  // The store has the final drag position; this render's nodes may not yet.
  const dropNodes = (ids: string[], current = boardNodes(), arrows?: AppEdge[]) => {
    const result = absorbCards(current, ids, planning, tasks)
    let kept = result?.nodes ?? current
    if (result?.absorbed.size) didOnboarding('gantt_task')
    if (arrows && !result) setEdges(arrows)
    if (result) {
      const edgesLeft = (arrows ?? edges).filter(
        (e) => !result.absorbed.has(e.source) && !result.absorbed.has(e.target),
      )
      setEdges(edgesLeft)
      const orphans = new Set(orphanAnchors(kept, edgesLeft).map((n) => n.id))
      kept = kept.filter((n) => !orphans.has(n.id))
    }
    const left = ids.filter((id) => !result?.absorbed.has(id))
    const next = reparent(dropTimers(kept, left), left)
    // The store still says dragging, and xyflow puts a dragging node into every marquee.
    setNodes(next.map((n) => (n.dragging ? { ...n, dragging: false } : n)))
  }

  // A copying drag leaves the originals where it began and puts copies where it ended.
  // The copies land as any dropped element does: on a Gantt, into a frame, under a reminder.
  const dropCopies = (ids: string[], from: Map<string, XYPosition>) => {
    const copied = dragCopy(boardNodes(), edges, tasks, from)
    if (!copied) return dropNodes(ids)
    const copy = cloneSnippet(copied.snippet, { x: 0, y: 0 })
    setAdded((current) => ({ ...current, ...copy.tasks }))
    dropNodes(
      copy.nodes.filter((n) => !n.parentId).map((n) => n.id),
      framesFirst([...copied.nodes.map((n) => ({ ...n, selected: false })), ...copy.nodes]),
      [...edges.map((e) => ({ ...e, selected: false })), ...copy.edges],
    )
  }

  const moduleHost = useMemo<ModuleHost>(
    () => ({
      addTasks: (list) =>
        setAdded((current) => ({
          ...current,
          ...Object.fromEntries(list.map((t) => [taskRef(t), t])),
        })),
      ejectCard: (task, screen) => {
        const node: AppNode = {
          id: newId(),
          type: 'task_card',
          position: screenToFlowPosition(screen),
          data: { ...task, collapsed: false },
        }
        setNodes((current) => reparent([...current, node], [node.id]))
      },
      ejectNote: (text, screen) => {
        const { width, height } = NEW_NODES.sticky
        const point = screenToFlowPosition(screen)
        const node: AppNode = {
          id: newId(),
          type: 'sticky',
          position: { x: point.x - width / 2, y: point.y - height / 2 },
          width,
          height,
          data: { text, color: 'yellow' },
        }
        setNodes((current) => reparent([...current, node], [node.id]))
      },
      syncContent: (id, content, base) =>
        patchData(id, { content }, base === undefined ? undefined : { content: base }),
      siblings: (id) => {
        const modules = getNodes().filter((n): n is ModuleNodeType => n.type === 'module')
        const kind = modules.find((n) => n.id === id)?.data.kind
        return modules
          .filter((n) => n.id !== id && n.data.kind === kind)
          .map(({ id: other, data }) => ({
            id: other,
            title: data.title || findModule(data.kind)?.name || data.kind,
            content: data.content,
          }))
      },
      writeContents: (contents) =>
        setNodes((current) =>
          current.map((n) => {
            if (n.type !== 'module' || !(n.id in contents)) return n
            const content = contents[n.id]
            // Grown here and not when it is next drawn: that would be an undo step of its own,
            // and Undo would never reach this change.
            const def = findModule(n.data.kind)
            const needs = MODULE_HEADER + (def?.minHeight?.(content, planning) ?? 0)
            return {
              ...n,
              ...(n.height !== undefined && n.height < needs && { height: needs }),
              data: { ...n.data, content },
            }
          }),
        ),
    }),
    [screenToFlowPosition, setNodes, patchData, getNodes, planning],
  )

  const addModule = (kind: string, screen: XYPosition) => {
    const def = findModule(kind)
    if (!def) return
    const { width, height } = def.size
    const point = screenToFlowPosition(screen)
    const node: AppNode = {
      id: newId(),
      type: 'module',
      position: { x: point.x - width / 2, y: point.y - height / 2 },
      width,
      height,
      data: { kind, content: def.defaults() },
    }
    setNodes((current) => [
      ...current.map((n) => ({ ...n, selected: false })),
      { ...node, selected: true },
    ])
  }

  const drawFrame = ({ x, y, width, height }: ScreenRect) => {
    setTool('select')
    if (width < MIN_DRAW || height < MIN_DRAW) return placeAt('frame', { x, y })
    const start = screenToFlowPosition({ x, y })
    const end = screenToFlowPosition({ x: x + width, y: y + height })
    addFrame({
      id: newId(),
      type: 'frame',
      position: start,
      width: Math.max(end.x - start.x, MIN_FRAME.width),
      height: Math.max(end.y - start.y, MIN_FRAME.height),
      data: { title: '' },
    })
  }
  // A note off a stack looks like it and opens for typing where it is let go.
  const pullNote = ({ id, at }: Pulled) => {
    const stack = getNodes().find((n) => n.id === id)
    if (stack?.type !== 'sticky') return
    const { color, font, align, valign, bold, opacity } = stack.data
    const { width, height } = stickySize(stack)
    const point = screenToFlowPosition(at)
    const looks = { font, align, valign, bold, opacity }
    const node: AppNode = {
      id: newId(),
      type: 'sticky',
      position: { x: point.x - width / 2, y: point.y - height / 2 },
      width,
      height,
      data: {
        text: '',
        color,
        ...Object.fromEntries(Object.entries(looks).filter(([, value]) => value !== undefined)),
      },
    }
    markFresh(node.id)
    setNodes((current) => reparent([...current, node], [node.id]))
  }
  const stackPull = useStackPull(tool === 'select' && !readOnly, pullNote)
  const pulledFrom = stackPull.pulled && nodes.find((n) => n.id === stackPull.pulled?.id)
  // A drag sets the size; a click places the default size centered on the point.
  const drawShape = ({ x, y, width, height }: ScreenRect, shape: ShapeKind) => {
    setTool('select')
    const start = screenToFlowPosition({ x, y })
    const end = screenToFlowPosition({ x: x + width, y: y + height })
    const sized = drawn({ width, height })
    const size = sized
      ? {
          width: Math.max(end.x - start.x, SHAPE_MIN.width),
          height: Math.max(end.y - start.y, SHAPE_MIN.height),
        }
      : SHAPE_SIZE
    const node: AppNode = {
      id: newId(),
      type: 'shape',
      position: sized ? start : { x: start.x - size.width / 2, y: start.y - size.height / 2 },
      ...size,
      data: { shape, text: '', color: 'none' },
    }
    markFresh(node.id)
    setNodes((current) => reparent([...current, node], [node.id]))
  }
  const draw = useDrawRect(
    drawing,
    tool === 'shape' ? (rect) => drawShape(rect, shapeKind) : drawFrame,
  )

  // A creation tool places its element where the user clicks, then hands back to Select.
  // Frames and shapes are drawn by dragging instead.
  const place = (event: { clientX: number; clientY: number }) => {
    if (!placing || drawing) return
    placeAt(tool, { x: event.clientX, y: event.clientY })
    setTool('select')
  }

  // Right-clicking an unselected element selects just it, like tldraw.
  const selectOnly = (id: string, kind: 'node' | 'edge') => {
    setNodes((current) => current.map((n) => ({ ...n, selected: kind === 'node' && n.id === id })))
    setEdges((current) => current.map((e) => ({ ...e, selected: kind === 'edge' && e.id === id })))
  }

  /** The element's group, or the element alone. */
  const together = (id: string) =>
    [...groupsOf(getNodes()).values()].find((members) => members.some((n) => n.id === id)) ?? []
  const selectNodes = (ids: string[]) => {
    const picked = new Set(ids)
    setNodes((current) => current.map((n) => ({ ...n, selected: picked.has(n.id) })))
    setEdges((current) => current.map((e) => ({ ...e, selected: picked.has(e.id) })))
  }

  const groupPress = useGroupPress(tool === 'select', getNodes, selectNodes)

  const openNodeMenu = (node: AppNode) => {
    if (readOnly) return
    if (!node.selected) {
      const members = together(node.id)
      if (members.length) selectNodes(members.map((n) => n.id))
      else selectOnly(node.id, 'node')
    }
    setMenuTarget({ kind: 'selection' })
  }

  // Node handlers keep one identity: a new one redraws every node on each frame of a remote drag.
  const pickOne = groupPress.onNodeClick
  const nodeEvents = useRef({ place, openNodeMenu, pickOne })
  useLayoutEffect(() => {
    nodeEvents.current = { place, openNodeMenu, pickOne }
  })
  const onNodeClick = useCallback((event: ReactMouseEvent, node: AppNode) => {
    nodeEvents.current.place(event)
    nodeEvents.current.pickOne(node.id)
  }, [])
  // Far out an element has no editor: a double-click zooms in at that point, like on the empty board.
  const onNodeDoubleClick = useCallback(
    (event: ReactMouseEvent, node?: AppNode) => {
      const { x, y, zoom } = flow.getViewport()
      // xyflow zooms on a locked element by itself, as it takes no drag.
      if (zoom > FAR_ZOOM || node?.draggable === false) return
      const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
      const next = zoom * 2
      void flow.setViewport(
        { x: x + at.x * (zoom - next), y: y + at.y * (zoom - next), zoom: next },
        { duration: reducedMotion() ? 0 : 200 },
      )
    },
    [flow],
  )
  const onNodeContextMenu = useCallback(
    (_: ReactMouseEvent, node: AppNode) => nodeEvents.current.openNodeMenu(node),
    [],
  )

  const jumpTo = (wanted: string) => {
    const edge = flow.getEdge(wanted)
    // An element out of sight is reached at the frame that hides it.
    const ends = edge ? [edge.source, edge.target] : [wanted]
    const holder = ends.map((id) => visibleId(getNodes(), id)).find((id, i) => id !== ends[i])
    const id = holder ?? wanted
    selectOnly(id, edge && !holder ? 'edge' : 'node')
    flyTo(flow, id)
  }

  const selectedCards = nodes.filter(
    (n): n is TaskCardNodeType => n.selected === true && n.type === 'task_card' && !lockOf(n),
  )
  const collapsedCount = selectedCards.filter((n) => n.data.collapsed).length
  const cardCounts = {
    collapsed: collapsedCount,
    expanded: selectedCards.length - collapsedCount,
  }
  const setCollapsed = (collapsed: boolean) =>
    setNodes((current) =>
      current.map((n) =>
        n.selected && n.type === 'task_card' && !locked?.has(n.id) && !lockOf(n)
          ? { ...n, data: { ...n.data, collapsed } }
          : n,
      ),
    )

  // One call, so a style on many elements is one undo step.
  const setStyle = (style: Style) =>
    setNodes((current) =>
      current.map((n) =>
        n.selected && !lockOf(n) && !votingRound?.elements.includes(n.id) ? withStyle(n, style) : n,
      ),
    )
  const align = (how: Alignment | Distribution) =>
    setNodes((current) => {
      const { boxes, ids } = alignUnits(current)
      if (boxes.length < 2) return current
      const units =
        how === 'horizontal' || how === 'vertical'
          ? distributeShifts(boxes, how)
          : alignShifts(boxes, how)
      const shifts = new Map(
        [...units].flatMap(([unit, by]) => ids.get(unit)!.map((id) => [id, by] as const)),
      )
      // Like a drop: an element that lands in a frame or leaves one changes frame.
      return reparent(applyShifts(current, shifts), [...ids.values()].flat())
    })
  const order = (to: Place) => setNodes((current) => restacked(current, to))
  const narrowTo = (kind: Kind) => {
    setNodes((current) =>
      current.map((n) => (n.selected && n.type !== kind ? { ...n, selected: false } : n)),
    )
    setEdges((current) => current.map((e) => (e.selected ? { ...e, selected: false } : e)))
  }

  const selected = nodes.filter((n) => n.selected)
  const expandedNode = nodes.find(
    (n): n is ModuleNodeType => n.id === expandedId && n.type === 'module',
  )
  const inBar = barNodes(nodes).filter((n) => !gone.nodes.has(n.id))
  const orderable = nodes.some(stackable)
  useShortcut('toFront', () => order('front'), { enabled: !readOnly && !expandedId && orderable })
  useShortcut('toBack', () => order('back'), { enabled: !readOnly && !expandedId && orderable })
  const framesHidden = inBar.length > 0 && inBar.every(hidesContent)
  const hideAction =
    inBar.length > 0 && inBar.every((n) => n.type === 'frame')
      ? {
          hidden: framesHidden,
          toggle: () => {
            const ids = inBar.map((n) => n.id)
            const voted = new Set(votingRound?.elements)
            if (
              !framesHidden &&
              nodes.some((n) => voted.has(n.id) && ids.includes(n.parentId ?? ''))
            )
              return void toast('Elements in a vote stay in view until it ends')
            setNodes((current) => withHidden(current, ids, !framesHidden))
          },
        }
      : undefined
  const freeInBar = inBar.filter((n) => !lockOf(n) && !votingRound?.elements.includes(n.id))
  const stacked =
    freeInBar.length > 0 && freeInBar.every((n) => n.type === 'sticky' && n.data.stack)
  const stackAction =
    freeInBar.length > 0 && inBar.every((n) => n.type === 'sticky')
      ? { on: stacked, toggle: () => setStyle({ stack: !stacked }) }
      : undefined
  // Hidden while the selection moves or changes size: it would cover the guides and the neighbors.
  const textEditing = useTextEditing()
  const barShown =
    !readOnly &&
    !textEditing &&
    !placing &&
    !expandedNode &&
    inBar.length > 0 &&
    !nodes.some((n) => n.dragging || n.resizing)
  const barEdges = inBar.length === 0 ? edges.filter((e) => e.selected) : []
  const arrowBarShown =
    !readOnly && !textEditing && !placing && !expandedNode && !far && barEdges.length > 0
  const timerHolder = selected.length === 1 && holdsTimers(selected[0]) ? selected[0] : undefined
  const soleSelected = inBar.length === 1 ? inBar[0] : undefined
  // An element in a running vote keeps its type until the end, like its text.
  const conversion =
    soleSelected && !locked?.has(soleSelected.id) && !lockOf(soleSelected)
      ? conversionOf(soleSelected)
      : null
  const convertTo = (node: AppNode) =>
    setNodes((current) => current.map((n) => (n.id === node.id ? node : n)))
  const controls =
    soleSelected?.type === 'module'
      ? (side: 'top' | 'bottom') =>
          moduleControls(
            soleSelected,
            (content) => flow.updateNodeData(soleSelected.id, { content }),
            side,
          )
      : undefined

  const grouping = groupOffers(inBar, nodes)
  const group = () => {
    if (!grouping.group) return
    const ids = inBar.map((n) => n.id)
    const id = newId()
    // Like a drop: the group is in a frame whole or not at all.
    setNodes((current) => reparent(withGroup(current, new Set(ids), id), ids))
  }
  const ungroup = () => grouping.ungroup && setNodes(withoutGroups)
  // Always taken, or the browser would open its own search.
  useShortcut('group', group, { enabled: !readOnly && !expandedId })
  useShortcut('ungroup', ungroup, { enabled: !readOnly && !expandedId })

  const toLock = inBar.filter(lockable)
  // Unlock only when all of it is locked: a mixed selection is locked whole.
  const allLocked = toLock.length > 0 && toLock.every(lockOf)
  const toggleLock = () => {
    if (meId) setNodes((current) => withLock(current, allLocked ? null : meId))
  }
  const lockers = [...new Set(inBar.flatMap((n) => lockOf(n) ?? []))]
  const lockerNames = reactions.names
  const lockAction =
    meId && toLock.length > 0
      ? {
          locked: allLocked,
          by:
            lockers.length === 1 && lockerNames
              ? reactors(lockers, meId, lockerNames)[0].name.replace(/^You$/, 'you')
              : null,
          toggle: toggleLock,
        }
      : undefined
  useShortcut('lock', toggleLock, { enabled: !readOnly && !expandedId && lockAction !== undefined })

  const selectedEdges = edges.filter((e) => e.selected)
  const linkTo =
    selected.length + selectedEdges.length === 1 ? (selected[0] ?? selectedEdges[0]) : undefined
  // What a link inside tiko opens, by name: an element of this board or a board of this person.
  const nameOfLink = (href: string) => {
    const link = parseBoardLink(href)
    if (!link) return null
    if (link.element) {
      const to = link.board === board.id ? nodes.find((n) => n.id === link.element) : undefined
      const { text, title } = (to?.data ?? {}) as { text?: string; title?: string }
      const words = (title || text || '').trim().split('\n', 1)[0]
      return words ? words.slice(0, LINK_NAME) : null
    }
    const known = queryClient.getQueryData<BoardList>(['boards'])
    const all = known ? [...known.boards, ...known.all] : []
    return all.find((one) => one.id === link.board)?.name ?? null
  }

  const deletable = selectedEdges.length > 0 || selected.some((n) => !lockOf(n))
  const deleteSelection = () =>
    void deleteElements({
      nodes: nodes.filter((n) => n.selected),
      edges: edges.filter((e) => e.selected),
    })

  // One stored picture can go to the workspace's stickers: not one still uploading, a built-in
  // sticker or one in the pack already.
  const picture = soleSelected?.type === 'image' ? soleSelected.data : undefined
  const savable =
    picture?.file && !picture.sticker && !savedStickers.has(picture.file) ? picture.file : undefined
  const actions = selectionActions({
    cards: cardCounts,
    onCollapse: setCollapsed,
    hide: hideAction,
    onDuplicate: inBar.length > 0 ? duplicate : undefined,
    onCopyLink: linkTo && (() => void copyElementLink(board.id, linkTo.id)),
    convert: conversion ? { to: conversion.to, run: () => convertTo(conversion.node) } : undefined,
    stack: stackAction,
    onSaveSticker: savable ? () => void saveSticker(savable) : undefined,
    onVote:
      !guest && !votingRound && voteElements(nodes).length > 0
        ? () => setVoteStarting(true)
        : undefined,
    onAddTimer: timerHolder && (() => addTimer({ holder: timerHolder })),
    onGroup: grouping.group ? group : undefined,
    onUngroup: grouping.ungroup ? ungroup : undefined,
    onOrder: orderable ? order : undefined,
    lock: lockAction,
    onDelete: deletable ? deleteSelection : undefined,
  })

  const onConnect = useCallback(
    (connection: Connection) =>
      setEdges((current) => addEdge({ ...connection, id: newId() }, current)),
    [setEdges],
  )

  // An arrow released over empty space points there: it ends at a new anchor.
  const onConnectEnd: OnConnectEnd = useCallback(
    (event, state) => {
      setConnecting(false)
      const start = connectFrom.current
      connectFrom.current = null
      if (state.isValid || !state.fromNode || !state.fromHandle || !state.from || !start) return
      const { clientX, clientY } = 'changedTouches' in event ? event.changedTouches[0] : event
      if (Math.hypot(clientX - start.x, clientY - start.y) < MIN_ARROW) return
      const { node, side } = anchorAt(
        newId(),
        state.from,
        screenToFlowPosition({ x: clientX, y: clientY }),
      )
      setNodes((current) => reparent([...current, node], [node.id]))
      setEdges((current) => [
        ...current,
        {
          id: newId(),
          source: state.fromNode.id,
          sourceHandle: state.fromHandle.id,
          target: node.id,
          targetHandle: side,
        },
      ])
    },
    [screenToFlowPosition, setNodes, setEdges],
  )

  // Deleting a frame keeps its children: only what the user selected goes away.
  // An anchor goes with the last arrow that ends at it.
  const onBeforeDelete: OnBeforeDelete<AppNode, AppEdge> = useCallback(
    async ({ nodes: asked, edges: doomedEdges }) => {
      // What is locked or in a running vote stays. xyflow has left it out already, as those nodes
      // are not deletable, so what stays is told from the selection.
      const inVote = (n: AppNode) => lockedRef.current?.has(n.id) ?? false
      const stays = (n: AppNode) => inVote(n) || fixedRef.current.has(n.id)
      const doomed = asked.filter((n) => !stays(n))
      const staying = getNodes().filter((n) => n.selected && stays(n))
      // A reminder deleted from its own menu says nothing about the selection.
      const ofSelection = [...asked, ...doomedEdges].every((e) => !e.selected)
        ? asked.length + doomedEdges.length === 0
        : true
      if (staying.length && ofSelection)
        toast(
          staying.some(inVote)
            ? 'Elements in a vote stay until it ends'
            : 'Locked elements stay. Unlock them to delete them.',
        )
      if (!doomed.length && !doomedEdges.length) return false
      const split = cutting.current ? null : splitDeletion(doomed, doomedEdges)
      if (split) {
        setNodes((current) => releaseChildren(current, new Set(split.nodes.map((n) => n.id))))
      }
      const plan = split ?? { nodes: doomed, edges: doomedEdges }
      const goneNodes = new Set(plan.nodes.map((n) => n.id))
      const goneEdges = new Set(plan.edges.map((e) => e.id))
      const edgesLeft = getEdges().filter(
        (e) => !goneEdges.has(e.id) && !goneNodes.has(e.source) && !goneNodes.has(e.target),
      )
      const orphans = orphanAnchors(
        getNodes().filter((n) => !goneNodes.has(n.id)),
        edgesLeft,
      )
      if (!split && orphans.length === 0 && doomed.length === asked.length) return true
      return { nodes: [...plan.nodes, ...orphans], edges: plan.edges }
    },
    [setNodes, getNodes, getEdges],
  )

  const steady = useSteady<{
    onConnectStart: OnConnectStart
    onNodeDragStart: OnNodeDrag<AppNode>
    onNodeDragStop: OnNodeDrag<AppNode>
    onPaneClick: (event: ReactMouseEvent) => void
    onPaneContextMenu: (event: ReactMouseEvent | MouseEvent) => void
    onEdgeContextMenu: EdgeMouseHandler<AppEdge>
    onSelectionContextMenu: () => void
    onEdgeDoubleClick: EdgeMouseHandler<AppEdge>
    onMoveEnd: OnMoveEnd
  }>({
    onConnectStart: (event) => {
      setConnecting(true)
      const { clientX, clientY } = 'touches' in event ? event.touches[0] : event
      connectFrom.current = { x: clientX, y: clientY }
    },
    onNodeDragStart: (event, __, dragged) => {
      // As in Miro: Alt when the drag starts makes it a copy, and it may be let go after.
      const copy = event.altKey && !readOnly
      const from = copy ? new Map(dragged.map((n) => [n.id, n.position])) : null
      dragFromNow.current = from
      setDragFrom(from)
    },
    onNodeDragStop: (_, __, dragged) => {
      const ids = dragged.map((n) => n.id)
      const from = dragFromNow.current
      dragFromNow.current = null
      setDragFrom(null)
      if (from) dropCopies(ids, from)
      else dropNodes(ids)
    },
    onPaneClick: (event) => {
      // By touch nothing was hovered first.
      const arrow =
        tool === 'select' &&
        stage?.arrowAt(screenToFlowPosition({ x: event.clientX, y: event.clientY }), ARROW_REACH)
      if (arrow) selectOnly(arrow, 'edge')
      else place(event)
    },
    onPaneContextMenu: (event) =>
      !readOnly && setMenuTarget({ kind: 'pane', point: { x: event.clientX, y: event.clientY } }),
    onEdgeContextMenu: (_, edge) => {
      if (readOnly) return
      if (!edge.selected) selectOnly(edge.id, 'edge')
      setMenuTarget({ kind: 'selection' })
    },
    onSelectionContextMenu: () => !readOnly && setMenuTarget({ kind: 'selection' }),
    onEdgeDoubleClick: (event, edge) => {
      if (flow.getViewport().zoom <= FAR_ZOOM) onNodeDoubleClick(event)
      else labels.edit(edge.id)
    },
    onMoveEnd: (_, viewport) => {
      boardView.flush()
      saveViewport(board.id, viewport)
    },
  })

  const surface = (
    <div
      ref={setSurfaceEl}
      className="absolute inset-0"
      onPointerOver={(event) => {
        const over = (event.target as Element).closest<HTMLElement>('.react-flow__node')
        // What the pointer passes on the way to a popover or a grip stays in hand.
        if (over || (event.target as Element).closest('.react-flow__pane'))
          stage?.hover(over?.dataset.id ?? null)
      }}
      onPointerMove={(event) => {
        pointer.current = { x: event.clientX, y: event.clientY }
        if (stage && !event.buttons && !boardView.panning()) {
          // An arrow on the canvas takes no pointer; the one under it gets a line that does.
          const target = event.target as Element
          const under = target.closest<HTMLElement>('.react-flow__node')?.dataset.id
          const board = under || target.closest('.react-flow__pane, .react-flow__edge')
          const at = screenToFlowPosition(pointer.current)
          stage.hoverArrow(board ? stage.arrowAt(at, ARROW_REACH, under) : null)
        }
        // The hand holds the board by a point: under the pointer it stays the same one.
        if (!boardView.panning()) presence.cursor(screenToFlowPosition(pointer.current))
      }}
      onPointerLeave={() => {
        pointer.current = null
        presence.cursor(null)
      }}
      onPointerDownCapture={(event) => {
        pannedPress.current = panning && event.button === 0
        draw.onPointerDownCapture(event)
        groupPress.onPointerDownCapture(event)
        stackPull.onPointerDownCapture(event)
        boxDrag.onPointerDownCapture(event)
        const pressed = (event.target as Element).closest<HTMLElement>('.react-flow__node')
        if (pressed?.dataset.id && fixed.size > 0 && event.button === 0 && !event.shiftKey) {
          const id = pressed.dataset.id
          setNodes((current) => withoutLockedParents(current, id))
        }
      }}
      onMouseDownCapture={(event) => {
        stackPull.onMouseDownCapture(event)
        boxDrag.onMouseDownCapture(event)
      }}
      onTouchStartCapture={stackPull.onTouchStartCapture}
      onPointerUpCapture={() => {
        if (!pannedPress.current) return
        // The press focused the element under it, and the next Space would select that one.
        const focused = document.activeElement
        if (focused instanceof HTMLElement && focused.matches('.react-flow__node')) focused.blur()
      }}
      onClickCapture={(event) => {
        // A click from the keyboard comes with no press.
        if (pannedPress.current && event.detail > 0) event.stopPropagation()
      }}
      onPointerMoveCapture={(event) => {
        touch.onPointerMoveCapture(event)
        boxDrag.onPointerMoveCapture(event)
      }}
      onDragOver={(event) => {
        const types = event.dataTransfer.types
        if (readOnly || !(types.includes('Files') || types.includes(STICKER_DRAG))) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDrop={(event) => {
        const sticker = event.dataTransfer.getData(STICKER_DRAG)
        if (!readOnly && sticker) {
          event.preventDefault()
          const choice = readStickerChoice(sticker)
          if (choice) void addSticker(choice, { x: event.clientX, y: event.clientY })
          return
        }
        if (readOnly || !event.dataTransfer.files.length) return
        event.preventDefault()
        void addImages(Array.from(event.dataTransfer.files), {
          x: event.clientX,
          y: event.clientY,
        })
      }}
    >
      <LabelEditing.Provider value={labels.editingValue}>
        <ReactFlow
          {...steady}
          nodes={shown.nodes}
          edges={shown.edges}
          onNodesChange={onNodesChangeShown}
          onEdgesChange={onEdgesChangeShown}
          onSelectionEnd={touch.onSelectionEnd}
          onConnect={onConnect}
          onConnectEnd={onConnectEnd}
          onBeforeDelete={onBeforeDelete}
          onNodeContextMenu={onNodeContextMenu}
          onNodeClick={onNodeClick}
          onNodeDoubleClick={onNodeDoubleClick}
          onMoveStart={viewportStarted}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={defaultEdgeOptions}
          connectionMode={ConnectionMode.Loose}
          defaultViewport={lastView ?? undefined}
          // Constant: it only hands every step to `boardView`, which tells the store.
          viewport={firstView}
          onViewportChange={boardView.move}
          // Selecting must not restack: a frame someone selects would cover, for them alone, what
          // everyone else sees lying on top of it.
          elevateNodesOnSelect={false}
          colorMode={theme}
          proOptions={{ hideAttribution: true }}
          minZoom={0.1}
          // An expanded module covers the board: Backspace there must not delete the selection.
          deleteKeyCode={readOnly || expandedNode ? null : ['Backspace', 'Delete']}
          multiSelectionKeyCode="Shift"
          selectionOnDrag={tool === 'select'}
          selectionMode={SelectionMode.Partial}
          panOnDrag={tool === 'hand' ? true : [1]}
          panOnScroll={wheel !== 'zoom'}
          panOnScrollSpeed={PAN_SPEED}
          elementsSelectable={!placing}
          // The hand moves the board alone, wherever the drag starts.
          nodesDraggable={tool === 'select' && !readOnly && !panning}
          nodesConnectable={!readOnly}
          edgesReconnectable={!readOnly}
          style={placing ? { cursor: toolCursor(tool) } : undefined}
          className={[
            connecting && 'connecting',
            hits && 'searching',
            placing && 'placing',
            voting.host.active && 'voting',
            tool === 'hand' && 'cursor-grab',
            inBar.length > 1 && 'several-selected',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <Background variant={BackgroundVariant.Dots} gap={16} color="var(--grid)" />
          {/* One column, so the minimap stays above the zoom buttons however many there are. */}
          <Panel position="bottom-right" className="canvas-corner">
            {minimapShown && <Minimap onFits={setBoardFits} />}
            <ZoomBar
              onFit={() => fit(FIT_BOARD)}
              onBack={canGoBack ? goBack : undefined}
              minimapShown={minimapShown}
              boardFits={minimapShown && boardFits}
              onMinimap={toggleMinimap}
            />
          </Panel>
          <Guides guides={guides.guides} />
          <GroupOutlines nodes={shown.nodes} />
          <PresenceLayer />
        </ReactFlow>
      </LabelEditing.Provider>
      {arrowBarShown && (
        <ArrowBar edges={barEdges} {...labels.bar(barEdges)} onDelete={deleteSelection} />
      )}
      {textEditing && !readOnly && <ActiveTextBar nameOf={nameOfLink} />}
      {barShown && (
        <SelectionBar
          nodes={inBar}
          onStyle={setStyle}
          onPreview={setPreview}
          onNarrow={narrowTo}
          movable={alignUnits(nodes).boxes.length}
          onAlign={align}
          onReact={
            reactions.react && inBar.every((n) => reacts(n.type))
              ? (emoji) =>
                  reactions.react?.(
                    inBar.map((n) => n.id),
                    emoji,
                  )
              : undefined
          }
          actions={actions}
          locked={lockAction?.locked ? { by: lockAction.by } : undefined}
          controls={controls}
        />
      )}
      {votingRound && (
        <VotePanel
          boardId={board.id}
          round={votingRound}
          folded={voting.folded}
          onFold={voting.fold}
          onRound={voting.put}
        />
      )}
      {voteStarting && (
        <StartVote
          boardId={board.id}
          elements={voteElements(nodes)}
          number={(voting.overview?.past.length ?? 0) + 1}
          open
          onOpenChange={setVoteStarting}
          onStarted={voting.put}
        />
      )}
      {report && (
        <ImportReport
          report={report}
          tasks={tasks}
          onClose={() => {
            dropReport(board.id)
            setReport(undefined)
          }}
        />
      )}
      {results !== undefined && !guest && (
        <VoteResults
          boardId={board.id}
          overview={voting.overview}
          roundId={results}
          onPick={setResults}
          onClose={() => setResults(undefined)}
          onFly={jumpTo}
          exists={(id) => nodes.some((n) => n.id === id)}
          nameOf={(id) => {
            const node = nodes.find((n) => n.id === id)
            return node?.type === 'task_card' ? tasks[taskRef(node.data)]?.summary : undefined
          }}
        />
      )}
      {stackPull.pulled && pulledFrom?.type === 'sticky' && (
        <PulledNote
          at={stackPull.pulled.at}
          color={pulledFrom.data.color}
          size={stickySize(pulledFrom)}
          zoom={flow.getZoom()}
        />
      )}
      {tool === 'shape' && (
        <ShapeGhost
          kind={shapeKind}
          rect={draw.preview && drawn(draw.preview) ? draw.preview : null}
          start={() => pointer.current}
        />
      )}
      {tool !== 'shape' && draw.preview && (
        <div
          className="border-primary bg-primary/5 pointer-events-none fixed rounded-sm border border-dashed"
          style={{
            left: draw.preview.x,
            top: draw.preview.y,
            width: draw.preview.width,
            height: draw.preview.height,
          }}
        />
      )}
    </div>
  )

  const indicator = (
    <RefreshIndicator
      sources={trackers}
      serverError={refresh.error}
      syncedAt={
        // tiko's own tasks say nothing of a tracker that fails; alone, they are what was read.
        lastSynced(trackers) || lastSynced(refresh.data?.sources ?? []) || lastFetched(board.tasks)
      }
      refreshing={refresh.isFetching}
      onRefresh={() => void refresh.refetch()}
    />
  )

  return (
    <GuestContext.Provider value={Boolean(guest)}>
      <TasksContext.Provider value={tasks}>
        <BoardTasksContext.Provider value={boardTasks}>
          <ImagesContext.Provider value={images}>
            <ReactionsContext.Provider value={reactions}>
              <VotingContext.Provider value={voting.host}>
                <PlanningContext.Provider value={planning}>
                  <TypeIconsContext.Provider value={typeIcons}>
                    <BoardSourcesContext.Provider value={boardSources}>
                      <ReadOnlyContext.Provider value={readOnly}>
                        <FarContext.Provider value={far}>
                          <DetailContext.Provider value={detail}>
                            <LiveViewContext.Provider value={boardView}>
                              <StageContext.Provider value={stage}>
                                <SelectedByContext.Provider value={live.selections}>
                                  <ModuleHostContext.Provider value={moduleHost}>
                                    <ExpandModuleContext.Provider value={setExpandedId}>
                                      <ExpandedIdContext.Provider
                                        value={folding ? null : expandedId}
                                      >
                                        <CanvasContextMenu
                                          disabled={readOnly}
                                          target={menuTarget}
                                          onPlace={placeAt}
                                          onAddShape={(kind, point) =>
                                            drawShape({ ...point, width: 0, height: 0 }, kind)
                                          }
                                          onAddSticker={(choice, point) =>
                                            void addSticker(choice, point)
                                          }
                                          onAddCards={addCards}
                                          onAddModule={addModule}
                                          onAddImages={(files, point) =>
                                            void addImages(files, point)
                                          }
                                          actions={actions}
                                        >
                                          {surface}
                                        </CanvasContextMenu>
                                        {expandedNode && (
                                          <ModuleExpanded
                                            node={expandedNode}
                                            readOnly={readOnly}
                                            onChange={(content) =>
                                              flow.updateNodeData(expandedNode.id, { content })
                                            }
                                            onFold={() => setFolding(true)}
                                            onClose={() => {
                                              setFolding(false)
                                              setExpandedId(null)
                                            }}
                                          />
                                        )}
                                      </ExpandedIdContext.Provider>
                                    </ExpandModuleContext.Provider>
                                  </ModuleHostContext.Provider>
                                </SelectedByContext.Provider>
                                {guest ? (
                                  // Timers on the board are its people's reminders: a guest sees them, nothing rings.
                                  <div ref={topOverlay} className="absolute top-4 right-4 z-10">
                                    {indicator}
                                  </div>
                                ) : (
                                  <BoardTimers
                                    board={board.id}
                                    nodes={nodes}
                                    tasks={tasks}
                                    onOpen={openTimer}
                                    onChange={updateTimer}
                                  >
                                    {indicator}
                                  </BoardTimers>
                                )}
                                <BoardSearch
                                  boardId={board.id}
                                  nodes={nodes}
                                  edges={edges}
                                  tasks={tasks}
                                  onJump={jumpTo}
                                  onSelect={selectNodes}
                                />
                                {liveNotice && (
                                  <Alert
                                    variant={live.status === 'unsaved' ? 'destructive' : 'default'}
                                    className="absolute top-16 right-4 z-10 w-80"
                                  >
                                    <AlertDescription>{liveNotice}</AlertDescription>
                                  </Alert>
                                )}
                                {!readOnly && (
                                  <Toolbar
                                    tool={tool}
                                    onTool={setTool}
                                    onShape={(kind) => {
                                      setShapeKind(kind)
                                      setTool('shape')
                                    }}
                                    onAddCards={addCards}
                                    onAddModule={(kind) => addModule(kind, viewportCenter())}
                                    onImages={(files) => void addImages(files, viewportCenter())}
                                    onSticker={(choice) =>
                                      void addSticker(choice, viewportCenter())
                                    }
                                  />
                                )}
                              </StageContext.Provider>
                            </LiveViewContext.Provider>
                          </DetailContext.Provider>
                        </FarContext.Provider>
                      </ReadOnlyContext.Provider>
                    </BoardSourcesContext.Provider>
                  </TypeIconsContext.Provider>
                </PlanningContext.Provider>
              </VotingContext.Provider>
            </ReactionsContext.Provider>
          </ImagesContext.Provider>
        </BoardTasksContext.Provider>
      </TasksContext.Provider>
    </GuestContext.Provider>
  )
}

export default function Canvas({ boardId }: { boardId: string }) {
  const queryClient = useQueryClient()
  const board = useQuery({
    queryKey: ['board', boardId],
    queryFn: () => getBoard(boardId),
    staleTime: Infinity,
    gcTime: 0,
  })

  // The server closed the socket because this person's access changed: read the role again.
  const [accessChanged, setAccessChanged] = useState(false)
  const onAccessChanged = useCallback(() => {
    setAccessChanged(true)
    void queryClient.invalidateQueries({ queryKey: ['board', boardId] })
    void queryClient.invalidateQueries({ queryKey: ['boards'] })
    // The account itself may be what changed: a role, or a demo visitor who signed up in another tab.
    void queryClient.invalidateQueries({ queryKey: ['auth'] })
  }, [queryClient, boardId])

  // The board is gone for this person: the app moves on to another one and says why.
  const lost = accessChanged && board.isError
  useEffect(() => {
    // The id keeps it to one toast when the effect runs twice.
    if (lost)
      toast('You no longer have access to this board.', { id: 'board-lost', duration: ERROR_MS })
  }, [lost])

  if (board.isPending) return <Opening board={boardId} />
  if (board.isError) {
    return (
      <Alert variant="destructive" className="absolute top-20 left-1/2 w-96 -translate-x-1/2">
        <AlertDescription>{board.error.message}</AlertDescription>
      </Alert>
    )
  }
  const viewer = !canEdit(board.data.my_role)
  return (
    <ReactFlowProvider>
      {accessChanged && viewer && (
        <Alert ref={topOverlay} className="absolute top-4 left-1/2 z-10 w-96 -translate-x-1/2">
          <AlertDescription>You can only view this board now.</AlertDescription>
        </Alert>
      )}
      <BoardCanvas
        // A new role is a new connection with new rights.
        key={`${board.data.id}:${board.data.my_role}`}
        board={board.data}
        viewer={viewer}
        onAccessChanged={onAccessChanged}
      />
    </ReactFlowProvider>
  )
}
