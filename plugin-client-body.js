/* Plugin client body. The build script wraps this together with lib/ui.js and the
 * inlined theme assets into window.__ModuleLoader__.load(...). */

const CORE = globalThis.THINKING_UI_CORE
const COMPAT = globalThis.THINKING_COMPAT
const UI = CORE.createThinkingUI(React)
// react-dom 不是必需依赖：拿不到就退回"浮层留在原位"的老做法。
let ReactDOM = null
try {
  ReactDOM = require('react-dom')
} catch (error) {
  ReactDOM = null
}
const NS = 'thinking-bar'
// 与官方 ModelSelect 的 OFF_HIDDEN_PROVIDERS 一致：这两个提供方默认不列 off，
// 除非 off 本身就是模型的 defaultEffort。
const OFF_HIDDEN_PROVIDERS = new Set(['deepseek-account', 'deepseek-official'])
// 目录未就绪时**不再**返回占位目录。原因见 seat.inject 里的注释：占位会让本条目
// 继续占着 single 槽的 winner 却渲染 null，芯片整块空白、官方那条还被挡在后面。
// 官方 label 子插槽的渲染失败不应该拖垮整个模型菜单。
class SlotContributionBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error) {
    console.warn('[dsh-thinking-bar] model menu contribution failed:', error)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
const STORE_KEY = 'dsh-thinking-bar.prefs.v1'
const DEFAULT_PREFS = {
  mode: 'codex',
  visual: 'codex',
  palette: 'codex',
  custom: CORE.DEFAULT_CUSTOM.slice()
}

function readPrefs() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    if (!raw) return { ...DEFAULT_PREFS, custom: DEFAULT_PREFS.custom.slice() }
    const parsed = JSON.parse(raw)
    const visualIds = CORE.VISUALS.map((item) => item.id)
    const paletteIds = CORE.PALETTES.map((item) => item.id)
    return {
      mode: parsed && parsed.mode === 'codex' ? 'codex' : 'official',
      visual: parsed && visualIds.indexOf(parsed.visual) >= 0 ? parsed.visual : 'codex',
      palette: parsed && paletteIds.indexOf(parsed.palette) >= 0 ? parsed.palette : 'codex',
      custom:
        parsed && Array.isArray(parsed.custom) && parsed.custom.length === 7
          ? parsed.custom.map((c) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c : '#888888'))
          : DEFAULT_PREFS.custom.slice()
    }
  } catch (error) {
    return { ...DEFAULT_PREFS, custom: DEFAULT_PREFS.custom.slice() }
  }
}

let prefs = readPrefs()
const prefsListeners = new Set()

function subscribePrefs(listener) {
  prefsListeners.add(listener)
  return function () {
    prefsListeners.delete(listener)
  }
}

function getPrefs() {
  return prefs
}

function setPrefs(patch) {
  prefs = { ...prefs, ...patch }
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(prefs))
  } catch (error) {
    /* private mode / disabled storage: keep the in-memory preference */
  }
  for (const listener of Array.from(prefsListeners)) listener()
}

// 冷启动时 localStorage 可能还没就绪（读到 null → 回落到默认 official），
// 表现为"重启后又变回官方、但设置里看着还是 codex"。启动后补读一次真实值。
function resyncPrefs() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (!parsed) return
    const mode = parsed.mode === 'codex' ? 'codex' : 'official'
    if (mode === prefs.mode) return
    prefs = { ...prefs, mode: mode }
    for (const listener of Array.from(prefsListeners)) listener()
  } catch (error) {
    /* 存储不可用或不合法时保持内存值 */
  }
}

function usePrefs() {
  return React.useSyncExternalStore(subscribePrefs, getPrefs, getPrefs)
}

function currentTone() {
  return document.body && document.body.hasAttribute('data-ds-dark-theme') ? 'dark' : 'light'
}

function useTone() {
  const [tone, setTone] = React.useState(currentTone)
  React.useEffect(function () {
    const update = function () {
      setTone(currentTone())
    }
    const observer = new MutationObserver(update)
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-ds-dark-theme']
    })
    update()
    return function () {
      observer.disconnect()
    }
  }, [])
  return tone
}

function levelNameFor(visual, levels, index) {
  if (index < 0 || index >= levels.length) return undefined
  // 统一走 CORE.displayLabelOf：Default 格固定显示 Default，梁系命名按真实档位排位
  // 取（Default 不占梁序号），插了 Default 之后设置页预览也不会错位。
  return CORE.displayLabelOf(levels, index, visual === 'liang')
}

/* 文字用色：每一档都顶到 4.5:1，保证标签和大标题在任何背景上都读得清。 */
function colorsFor(visual, palette, custom, tone) {
  if (CORE.THEME_VISUALS.indexOf(visual) >= 0) return CORE.themeColors(visual, tone)
  return CORE.resolvePalette(palette, custom, tone)
}

/* 填充用色：调色板原色。
 * 以前填充直接复用 colorsFor，于是 #38BDF8 这种亮蓝被拉去满足文字对比度、
 * 压成灰蓝，整条滑杆发闷——那是"为文字服务"的色，不该拿来涂色面。
 * 鲸鱼娘/梁圣的主题色本来就是原色，两条路径取到的是同一组。 */
function fillColorsFor(visual, palette, custom, tone) {
  if (CORE.THEME_VISUALS.indexOf(visual) >= 0) return CORE.themeColors(visual, tone)
  return CORE.fillPalette(palette, custom)
}

function SettingsSection(props) {
  const prefs = usePrefs()
  const tone = useTone()
  const previewState = React.useState('high')
  const preview = previewState[0]
  const setPreview = previewState[1]
  // 设置页预览用的是一组"像真的"档位：Default 打头，后面接真实的强度档。
  // 不含 off —— 现在的模型多数在目录里没有 off 档，真正需要 Default 的正是这种模型，
  // 预览要照这个情形显示，否则用户在这里看不到自己真正会遇到的样子。
  const levels = [CORE.DEFAULT_LEVEL].concat(
    CORE.CANON.filter(function (id) {
      return id !== 'off'
    }).map(function (id) {
      return { id: id, name: CORE.levelLabel(id, id) }
    })
  )
  const isArt = CORE.THEME_VISUALS.indexOf(prefs.visual) >= 0
  const colors = colorsFor(prefs.visual, prefs.palette, prefs.custom, tone)
  const fillColors = fillColorsFor(prefs.visual, prefs.palette, prefs.custom, tone)
  const showVisual = prefs.mode === 'codex'

  const card =
    prefs.mode === 'official'
      ? React.createElement(OfficialPreview, { tone: tone, levels: levels, current: preview })
      : React.createElement(UI.Popup, {
          tone: tone,
          modelName: 'DeepSeek-V4.1-Flash',
          modelLocked: true,
          levels: levels,
          current: preview,
          colors: colors,
          fillColors: fillColors,
          visual: prefs.visual,
          assetBase: '',
          assets: ASSETS,
          initialPane: 'effort',
          onCommit: setPreview,
          onClose: function () {}
        })

  return React.createElement(
    'div',
    { className: 'tb-page' },
    React.createElement('style', null, PAGE_CSS),
    React.createElement(
      'div',
      { className: 'tb-ack' },
      React.createElement(
        'p',
        { className: 'tb-ackLine' },
        React.createElement('span', { className: 'tb-ackLabel' }, '致谢：'),
        '本插件的“梁圣”视觉概念与人物图片素材源自 ',
        React.createElement(
          'span',
          { className: 'tb-nowrap' },
          React.createElement(
            'a',
            {
              className: 'tb-ackLink',
              href: 'https://github.com/Lichtspektrum/liang-intensity-calibrator',
              target: '_blank',
              rel: 'noreferrer noopener'
            },
            'Lichtspektrum/liang-intensity-calibrator'
          ),
          '。'
        )
      ),
      React.createElement('p', { className: 'tb-ackLine tb-ackLead' }, '感谢以下项目提供的灵感来源：'),
      React.createElement(
        'ul',
        { className: 'tb-ackList' },
        React.createElement(
          'li',
          null,
          React.createElement(
            'a',
            {
              className: 'tb-ackLink',
              href: 'https://github.com/MuFeng262/dsh-thinking-slider',
              target: '_blank',
              rel: 'noreferrer noopener'
            },
            'MuFeng262/dsh-thinking-slider'
          )
        ),
        React.createElement(
          'li',
          null,
          React.createElement(
            'a',
            {
              className: 'tb-ackLink',
              href: 'https://github.com/Lichtspektrum/liang-intensity-calibrator',
              target: '_blank',
              rel: 'noreferrer noopener'
            },
            'Lichtspektrum/liang-intensity-calibrator'
          )
        )
      )
    ),
    React.createElement(
      'p',
      { className: 'tb-intro' },
      '本插件只提供界面外观；推理等级由 DSH 系统提供，读取系统模型目录，不写入配置。'
    ),
    React.createElement(
      'p',
      { className: 'tb-intro tb-compat' },
      '兼容 ',
      React.createElement('span', { className: 'tb-nowrap' }, 'DeepSeek Harness 0.3.0-rc.4'),
      ' 及以上；后续版本运行时探测，不兼容自动让位官方选择器。'
    ),
    React.createElement('div', { className: 'tb-stage' }, card),
    field(
      '形态',
      segmented(
        [
          { id: 'official', name: '官方' },
          { id: 'codex', name: 'Codex 滑杆' }
        ],
        prefs.mode,
        function (mode) {
          setPrefs({ mode: mode })
        },
        2
      )
    ),
    showVisual
      ? field(
          '滑杆视觉',
          segmented(
            CORE.VISUALS.map(function (item) {
              return { id: item.id, name: item.name }
            }),
            prefs.visual,
            function (visual) {
              setPrefs({ visual: visual })
            },
            3
          )
        )
      : null,
    showVisual && !isArt
      ? field('档位配色', paletteSelector(prefs, tone))
      : null,
    React.createElement(
      'div',
      { className: 'tb-actions' },
      React.createElement(
        'button',
        {
          type: 'button',
          className: 'tb-reset',
          onClick: function () {
            setPrefs({ ...DEFAULT_PREFS, custom: DEFAULT_PREFS.custom.slice() })
            setPreview('high')
          }
        },
        '恢复默认'
      )
    )
  )

  function field(label, content) {
    return React.createElement(
      'div',
      { className: 'tb-field' },
      React.createElement('div', { className: 'tb-label' }, label),
      content
    )
  }

  function segmented(options, value, onChange, columns) {
    return React.createElement(
      'div',
      { className: 'tb-seg', style: { '--tb-cols': String(columns) } },
      options.map(function (option) {
        return React.createElement(
          'button',
          {
            key: option.id,
            type: 'button',
            className: 'tb-opt',
            'data-active': value === option.id ? 'true' : 'false',
            onClick: function () {
              onChange(option.id)
            }
          },
          option.name
        )
      })
    )
  }

  function paletteSelector(prefs, tone) {
    return React.createElement(
      'div',
      { className: 'tb-palettes' },
      CORE.PALETTES.map(function (entry) {
        const swatches = CORE.fillPalette(entry.id, prefs.custom)
        return React.createElement(
          'button',
          {
            key: entry.id,
            type: 'button',
            className: 'tb-palette',
            'data-active': prefs.palette === entry.id ? 'true' : 'false',
            onClick: function () {
              setPrefs({ palette: entry.id })
            }
          },
          React.createElement('span', { className: 'tb-paletteName' }, entry.name),
          React.createElement(
            'span',
            { className: 'tb-swatches' },
            swatches.map(function (color, index) {
              return React.createElement('i', { key: index, style: { background: color } })
            })
          )
        )
      })
    )
  }
}

function OfficialPreview(props) {
  const index = props.levels.findIndex(function (level) {
    return level.id === props.current
  })
  const label = levelNameFor('codex', props.levels, index)
  return React.createElement(
    'div',
    { className: 'tb-offCard', 'data-tone': props.tone },
    React.createElement(
      'div',
      { className: 'tb-offRow' },
      React.createElement('span', null, '模型'),
      React.createElement('b', null, 'DeepSeek-V4.1-Flash'),
      React.createElement(UI.icons.ChevronRight, { className: 'tb-offChevron' })
    ),
    React.createElement(
      'div',
      { className: 'tb-offRow' },
      React.createElement('span', null, '推理等级'),
      React.createElement('b', null, label || '—'),
      React.createElement(UI.icons.ChevronRight, { className: 'tb-offChevron' })
    )
  )
}

function ModelSeat(props) {
  const prefs = usePrefs()
  const tone = useTone()
  // 模型/档位相关文案走插件自己的 locale 资源（zh/en），不再把中文判定写死在 UI 里。
  const translate = typeof props.translate === 'function' ? props.translate : null
  const seatLabels = React.useMemo(
    function () {
      const read = function (key, fallback) {
        if (!translate) return fallback
        try {
          const value = translate(key)
          return typeof value === 'string' && value ? value : fallback
        } catch (error) {
          return fallback
        }
      }
      return {
        retry: read('seat.retry', '重新加载'),
        effort: read('seat.effort', '推理等级'),
        search: read('seat.search', '搜索模型…'),
        clearSearch: read('seat.clearSearch', '清除搜索'),
        refreshing: read('seat.refreshing', '正在刷新模型列表…'),
        loadFailed: read('seat.loadFailed', ' 加载失败：'),
        modelFallback: read('seat.modelFallback', '模型'),
        models: read('seat.models', '模型'),
        noModels: read('seat.noModels', '暂无可用模型'),
        noMatches: read('seat.noMatches', '没有匹配的模型。'),
        menu: read('seat.menu', '模型与推理等级'),
        back: read('seat.back', '返回'),
        powerOff: read('seat.powerOff', '关闭推理（回到 Default）'),
        powerOn: read('seat.powerOn', '开启推理（最低档）'),
        reset: read('seat.reset', '重置为 Default（跟随 provider 默认）'),
        resetTitle: read('seat.resetTitle', '重置为 Default'),
        noEfforts: read('seat.noEfforts', '该模型没有推理档位，可切换其他模型。'),
        switchPrefix: read('seat.switchPrefix', '切换到「'),
        switchSuffix: read('seat.switchSuffix', '」'),
        sliderAria: read('seat.sliderAria', '推理强度'),
        account: read('seat.account', 'DeepSeek 账号'),
        triggerLoading: read('trigger.loading', '正在加载模型…'),
        triggerFallback: read('trigger.fallback', '请选择模型'),
        triggerAria: read('trigger.aria', '选择模型，当前 {model}'),
        triggerAriaEffort: read(
          'trigger.ariaEffort',
          '选择模型，当前 {model}，推理等级 {effort}'
        ),
        triggerEffortAria: read('trigger.effortAria', '选择推理等级，当前 {effort}'),
        triggerNone: read('trigger.none', '无')
      }
    },
    [translate]
  )
  // 订阅与读取函数保持稳定：否则每次渲染 useSyncExternalStore 都会退订再重订。
  const subscribeDirectory = React.useCallback(
    function (listener) {
      return props.directory.subscribe(listener)
    },
    [props.directory]
  )
  const readDirectory = React.useCallback(
    function () {
      return COMPAT.readSnapshot(props.directory)
    },
    [props.directory]
  )
  const state = React.useSyncExternalStore(subscribeDirectory, readDirectory, readDirectory)
  const openState = React.useState(false)
  const open = openState[0]
  const setOpen = openState[1]
  // 关闭时先保留弹层 160ms 播完退场动画再卸载；open 仍是唯一的交互状态。
  const popupPresentState = React.useState(false)
  const popupPresent = popupPresentState[0]
  const setPopupPresent = popupPresentState[1]
  const exitTimerRef = React.useRef(null)
  const paneState = React.useState('effort')
  const pane = paneState[0]
  const setPane = paneState[1]
  // 官方 conversation.input.model.pane 的 keyed 详情页（例如 Agent Teams 设置）。
  const detailPaneState = React.useState(null)
  const detailPane = detailPaneState[0]
  const setDetailPane = detailPaneState[1]
  const fixedState = React.useState(null)
  const fixedPos = fixedState[0]
  const setFixedPos = fixedState[1]
  // 提交结果由官方 directory.select() 的 RemoteResult 决定：失败用轻提示，
  // 目录加载失败由官方 state.error 在菜单内显示（与官方语义一致）。
  const toastState = React.useState(null)
  const toast = toastState[0]
  const setToast = toastState[1]
  const toastSeqRef = React.useRef(0)
  React.useEffect(
    function () {
      if (!toast) return undefined
      const timer = setTimeout(function () {
        setToast(null)
      }, 4000)
      return function () {
        clearTimeout(timer)
      }
    },
    [toast]
  )
  // 官方子槽贡献可能晚于本座位注册/动态增删；变更时强制重算本地 outlet。
  const slotRevisionState = React.useState(0)
  const setSlotRevision = slotRevisionState[1]
  React.useEffect(
    function () {
      if (typeof props.subscribeSlots !== 'function') return undefined
      return props.subscribeSlots(function () {
        setSlotRevision(function (value) {
          return value + 1
        })
      })
    },
    [props.subscribeSlots]
  )
  const rootRef = React.useRef(null)
  // 浮层的宿主节点（挂到 body 上），用于判断"点到外面了吗"。
  const portalRef = React.useRef(null)
  const modelTriggerRef = React.useRef(null)
  const effortTriggerRef = React.useRef(null)
  const menuId = 'teff-model-menu'
  // 关闭后把焦点交还给对应触发器（Esc / Shift+Tab / 选中模型）。
  const focusTrigger = React.useCallback(function (which) {
    const preferred = which === 'effort' ? effortTriggerRef.current : modelTriggerRef.current
    const target = preferred || modelTriggerRef.current || effortTriggerRef.current
    try {
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true })
    } catch (error) {
      /* focus best-effort; DOM may have been detached */
    }
  }, [])
  // 与官方 ModelSelect 的 lastActionRef 同义：加载失败显示菜单内错误条，
  // 选择失败只弹 Toast，不把 directory 同时写入的 state.error 露成加载错误。
  const lastActionRef = React.useRef('load')
  // 最新一次选择优先。官方 selectModel 一次往返实测约 1.7s，Host 还会把同一会话的
  // 选择请求串行排队，所以等待期间继续拖动/点选时只在 UI 侧保留在途请求与最新意图，
  // 中间值合并掉；requestedPreview 只负责显示预览，最终状态仍只认官方 store 与
  // RemoteResult，不设超时，也不自建成功/失败状态。
  const requestSeqRef = React.useRef(0)
  const inFlightRef = React.useRef(false)
  const queuedRef = React.useRef(null)
  const requestPreviewState = React.useState(null)
  const requestedPreview = requestPreviewState[0]
  const setRequestedPreview = requestPreviewState[1]

  // 官方 ModelDirectory 快照是唯一数据源：模型、推理元数据、默认档与保留档位名
  // 全部在渲染时现取，不缓存上一帧、不访问 directory.catalog 等私有字段。
  //
  // 显示层即时预览：有尚未轮到提交的最新意图（requestedPreview）时先显示它；
  // 否则用官方 state.pending（directory.select() 写入的待确认选择）；确认后回落到
  // state.current。失败时预览清空并回退到官方 current，最终状态仍只认官方。
  const groups = state.groups
  const previewSelection = requestedPreview || state.pending
  const previewGroup =
    previewSelection &&
    groups.find(function (item) {
      return item.id === previewSelection.provider
    })
  const previewModel =
    previewGroup &&
    previewGroup.models.find(function (item) {
      return item.id === previewSelection.model
    })
  const current =
    previewSelection && previewModel ? previewSelection : state.current
  const group =
    current &&
    groups.find(function (item) {
      return item.id === current.provider
    })
  const model =
    group &&
    group.models.find(function (item) {
      return item.id === current.model
    })
  // 与官方 ModelSelect 同款：只有当前选择确实存在于目录中才有 currentChoice；
  // reasoning 为 undefined 表示「官方没有为该模型公布推理元数据」，不是可桥接的抖动。
  const hasCurrentChoice = !!(current && model)
  const reasoning = hasCurrentChoice ? model.reasoning : undefined
  const defaultEffort = reasoning ? reasoning.defaultEffort : undefined
  const allLevels = reasoning && Array.isArray(reasoning.efforts) ? reasoning.efforts : []
  const hidesOff = hasCurrentChoice && OFF_HIDDEN_PROVIDERS.has(current.provider)
  const levels = hidesOff
    ? allLevels.filter(function (level) {
        return !!level && (level.id !== 'off' || level.id === defaultEffort)
      })
    : allLevels
  // 官方 effortChoices：模型公布 reasoning 且没有 defaultEffort 时才提供 Default 项；
  // 即使 efforts 为空，Default 仍是官方给出的选项，因此不再要求 levels 非空。
  const canFollowDefault = !!reasoning && defaultEffort === undefined
  const liveLevels = CORE.withDefaultLevel(levels, canFollowDefault)
  // 官方有效档位：显式档位 ?? 模型默认档（nullish，不用 || 吞掉空串）。
  const effectiveEffort = hasCurrentChoice
    ? current.reasoningEffort !== undefined && current.reasoningEffort !== null
      ? current.reasoningEffort
      : defaultEffort
    : undefined
  const effort =
    canFollowDefault && effectiveEffort === undefined
      ? CORE.DEFAULT_LEVEL_ID
      : effectiveEffort
  let effortIndex = -1
  let effortName
  if (hasCurrentChoice) {
    if (reasoning === undefined) {
      // 官方触发器在元数据缺失时只展示目录保留的可读档位名。
      effortName = state.retainedEffort
    } else if (effectiveEffort === undefined) {
      effortIndex = liveLevels.findIndex(function (level) {
        return level.id === CORE.DEFAULT_LEVEL_ID
      })
      effortName = 'Default'
    } else {
      effortIndex = liveLevels.findIndex(function (level) {
        return level.id === effectiveEffort
      })
      if (effortIndex >= 0) {
        effortName = CORE.displayLabelOf(liveLevels, effortIndex, prefs.visual === 'liang')
      } else {
        // 官方按完整 efforts 找显示名；被隐藏的已保存档位（例如 on 版的 off）
        // 仍显示它的官方 name，找不到才原样回退 effectiveEffort。
        const officialLevel = allLevels.find(function (level) {
          return level && level.id === effectiveEffort
        })
        effortName = officialLevel && officialLevel.name !== undefined ? officialLevel.name : effectiveEffort
      }
    }
  }
  const colors = colorsFor(prefs.visual, prefs.palette, prefs.custom, tone)
  const fillColors = fillColorsFor(prefs.visual, prefs.palette, prefs.custom, tone)
  const effortColor =
    effortIndex >= 0 ? CORE.colorAt(liveLevels, effortIndex, colors) : undefined
  // 与官方触发器一致：加载中用加载文案，未选中/不在目录中时用「请选择模型」占位。
  const waitingModel = !hasCurrentChoice && state.status === 'loading'
  const modelName = waitingModel ? '正在加载模型…' : hasCurrentChoice ? model.name : '请选择模型'
  // 官方待定（directory 的 pending）；只用于 aria-busy，不再禁用控件或显示转圈。
  // 选择已即时预览，继续操作由 requestSelection 合并成最新意图。
  const busy = state.pending !== null
  // 只有最近一次动作是加载时，才把官方 state.error 当作菜单内加载错误显示；
  // 选择失败已经由 Toast 呈现。
  const loadError =
    lastActionRef.current === 'load' && state.error
      ? state.error.message || String(state.error)
      : undefined

  const place = React.useCallback(function () {
    const node = rootRef.current
    if (!node) return
    const rect = node.getBoundingClientRect()
    const next = {
      right: Math.max(12, window.innerWidth - rect.right),
      bottom: Math.max(12, window.innerHeight - rect.top + 8)
    }
    // scroll 事件（捕获阶段）触发得很密；位置没变时返回同一个对象，避免无谓重渲染。
    setFixedPos(function (previous) {
      return previous && previous.right === next.right && previous.bottom === next.bottom
        ? previous
        : next
    })
  }, [])

  React.useEffect(
    function () {
      if (!open) return
      place()
      const closeOutside = function (event) {
        if (rootRef.current && rootRef.current.contains(event.target)) return
        if (portalRef.current && portalRef.current.contains(event.target)) return
        setOpen(false)
      }
      const closeKey = function (event) {
        const isEscape = event.key === 'Escape'
        const isBackTab = event.key === 'Tab' && event.shiftKey
        if (!isEscape && !isBackTab) return
        event.preventDefault()
        if (pane === 'detail') {
          setDetailPane(null)
          setPane('model')
          return
        }
        setOpen(false)
        setDetailPane(null)
        focusTrigger(pane === 'effort' ? 'effort' : 'model')
      }
      document.addEventListener('mousedown', closeOutside)
      document.addEventListener('keydown', closeKey)
      window.addEventListener('resize', place)
      window.addEventListener('scroll', place, true)
      return function () {
        document.removeEventListener('mousedown', closeOutside)
        document.removeEventListener('keydown', closeKey)
        window.removeEventListener('resize', place)
        window.removeEventListener('scroll', place, true)
      }
    },
    [open, place, pane, focusTrigger]
  )

  // 打开后把键盘焦点带进浮层：模型页由 ModelPane 聚焦搜索框/当前行，档位页聚焦滑条。
  // 鼠标点开时程序化 focus 不会显示 :focus-visible 环；键盘用户则可以直接操作。
  React.useEffect(
    function () {
      const host = portalRef.current
      if (!open || !host) return
      let target = null
      if (pane === 'effort') target = host.querySelector('.teff-slider')
      else if (pane === 'detail') target = host.querySelector('.teff-detailBack')
      if (target && typeof target.focus === 'function') {
        try {
          target.focus({ preventScroll: true })
        } catch (error) {
          /* focus best-effort */
        }
      }
    },
    [open, pane, detailPane]
  )

  // open 仍是唯一的交互状态；关闭时让弹层多留一帧播退场动画，再卸载。
  // 重新打开会取消退场计时；prefers-reduced-motion 下不等待。
  React.useEffect(
    function () {
      if (exitTimerRef.current !== null) {
        clearTimeout(exitTimerRef.current)
        exitTimerRef.current = null
      }
      if (open) {
        setPopupPresent(true)
        return undefined
      }
      if (!popupPresent) return undefined
      let reduce = false
      try {
        reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      } catch (error) {
        reduce = false
      }
      exitTimerRef.current = setTimeout(
        function () {
          exitTimerRef.current = null
          setPopupPresent(false)
        },
        reduce ? 0 : 160
      )
      return function () {
        if (exitTimerRef.current !== null) {
          clearTimeout(exitTimerRef.current)
          exitTimerRef.current = null
        }
      }
    },
    [open, popupPresent]
  )

  if (!props.available) return null


  // 打开面板先算位置、再开、最后静默刷新目录：三者顺序不能换，
  // 反过来会在弹层动画期间同步拉目录，手感变成"点了半天才出来"。
  const openWith = function (nextPane) {
    // 同一块触发器再点一次收起来（对应官方单按钮 trigger 的 toggle）。
    if (open && pane === nextPane) {
      setOpen(false)
      setDetailPane(null)
      return
    }
    // 先把定位算好再打开：浮层现在是 fixed + portal 到 body，
    // 晚一帧算位置会让它先闪一下在页面左下角。
    try {
      place()
    } catch (error) {
      /* 拿不到 rect 就沿用上一次的位置 */
    }
    setPane(nextPane)
    setDetailPane(null)
    setOpen(true)
    reload()
  }

  // 每次打开都让官方 ModelDirectory 自己刷新目录；加载错误由官方 store 带回。
  function reload() {
    lastActionRef.current = 'load'
    try {
      props.load()
    } catch (error) {
      /* 拉取失败不影响已经打开的列表，失败信息由官方目录状态带回 */
    }
  }

  const showToast = function (message) {
    toastSeqRef.current += 1
    setToast({ seq: toastSeqRef.current, text: message })
  }

  // 与官方 ModelSelect 相同：writer-held 用官方专用提示，其余按
  // `模型操作失败：{code}: {message}` 呈现，不自己推断或改写原因。
  const formatActionError = function (result) {
    const error = result && result.error
    if (error && error.code === 'session/writer-held') {
      return '当前会话已被占用，可能是其他正在运行的 DSH 导致的（如其他 dsh web、桌面端），请退出其他正在运行的 DSH 后重试。'
    }
    const detail =
      error && error.message !== undefined
        ? error.code !== undefined
          ? error.code + ': ' + error.message
          : String(error.message)
        : error && error.code !== undefined
          ? String(error.code)
          : '切换失败'
    return '模型操作失败：' + detail
  }

  // 只把官方 directory.select() 的 RemoteResult 当结果。请求在途时新操作只更新
  // “最新意图”，当前请求结束后才把最新值交给官方；中间值合并掉，避免 Host 串行
  // 队列里排一长串 1.7s 的请求。成功/失败仍只由官方返回值与 store 决定。
  const pumpQueuedSelection = function () {
    if (inFlightRef.current) return
    const next = queuedRef.current
    if (next === null) return
    queuedRef.current = null
    sendSelection(next.selection, next.seq)
  }

  const finishSelection = function (seq, result, error) {
    inFlightRef.current = false
    if (seq === requestSeqRef.current) {
      // 最新一次请求已落定：清掉预览，让显示回到官方 current（成功）或旧值（失败）。
      setRequestedPreview(null)
      if (error) {
        showToast('模型操作失败：' + (error && error.message ? error.message : String(error)))
      } else if (result && result.ok === false) {
        showToast(formatActionError(result))
      }
    }
    // 被更新意图取代的请求：不报过期的 Toast，直接继续发最新值。
    pumpQueuedSelection()
  }

  const sendSelection = function (selection, seq) {
    inFlightRef.current = true
    lastActionRef.current = 'select'
    let pending
    try {
      pending = props.select(selection)
    } catch (error) {
      finishSelection(seq, null, error)
      return
    }
    if (!pending || typeof pending.then !== 'function') {
      finishSelection(seq, null, null)
      return
    }
    Promise.resolve(pending).then(
      function (result) {
        finishSelection(seq, result, null)
      },
      function (error) {
        finishSelection(seq, null, error)
      }
    )
  }

  const requestSelection = function (selection) {
    const seq = requestSeqRef.current + 1
    requestSeqRef.current = seq
    setRequestedPreview(selection)
    if (inFlightRef.current) {
      queuedRef.current = { selection: selection, seq: seq }
      return
    }
    queuedRef.current = null
    sendSelection(selection, seq)
  }

  // 与官方 choose() 同款：选模型只发 { provider, model }，不替 Host 指定
  // defaultEffort。点击即收起并立刻显示目标模型预览；失败时官方 current 不变，
  // 显示自动回退并 Toast（不再等 1.7s 往返结束才关弹层）。
  const selectModel = function (targetGroup, picked) {
    if (!targetGroup || !picked || props.locked) return
    setOpen(false)
    focusTrigger('model')
    if (
      current &&
      current.provider === targetGroup.id &&
      current.model === picked.id
    ) {
      return
    }
    requestSelection({ provider: targetGroup.id, model: picked.id })
  }

  // 与官方 chooseEffort() 同款：具体档位才带 reasoningEffort；Default 与
  // 不在官方列表里的档位省略该字段；选当前档位不重复提交。
  const selectEffort = function (id) {
    if (!current || props.locked) return
    const knownEffort = levels.some(function (level) {
      return level && level.id === id
    })
    const wantsDefault = id === CORE.DEFAULT_LEVEL_ID || !knownEffort
    const nextEffort = wantsDefault ? undefined : id
    // 选当前档位不重复提交，也不关闭弹层。
    if (nextEffort === effectiveEffort) return
    const selection = wantsDefault
      ? { provider: current.provider, model: current.model }
      : { provider: current.provider, model: current.model, reasoningEffort: nextEffort }
    // 档位切换保持弹层打开，且待定期间仍可继续拖/点（新意图合并到最新）。
    // 预览立即跟上，最终结果仍只认官方 directory.select() 的 RemoteResult。
    requestSelection(selection)
  }

  // 没有 label 贡献者时，按官方默认渲染：catalog badge 用 Tag 语义画出来，
  // trigger 放名字前，menu/option 放名字后（未知 tone 回落 outline）。
  const renderModelBadge = function (targetModel) {
    const badge = targetModel && targetModel.badge
    if (!badge) return null
    let text = ''
    try {
      if (typeof props.resolveText === 'function') text = props.resolveText(badge.text)
    } catch (error) {
      text = ''
    }
    if (!text && typeof badge.text === 'string') text = badge.text
    if (!text && badge.text && typeof badge.text === 'object' && typeof badge.text.en === 'string') {
      text = badge.text.en
    }
    if (!text) return null
    return React.createElement(
      'span',
      { className: 'teff-modelBadge', 'data-tone': badge.tone || 'outline' },
      text
    )
  }

  const renderDefaultModelLabel = function (targetModel, placement) {
    if (!targetModel) return ''
    const badge = renderModelBadge(targetModel)
    if (!badge) return targetModel.name
    const name = React.createElement('span', { className: 'teff-modelLabelText' }, targetModel.name)
    if (placement === 'trigger') {
      return React.createElement(React.Fragment, null, badge, ' ', name)
    }
    return React.createElement(React.Fragment, null, name, ' ', badge)
  }

  // 官方 conversation.input.model.label：有贡献者时交给本地 outlet 渲染，
  // 否则使用上面的官方语义默认渲染（含 badge）。任何异常都只回落默认 label。
  const renderModelLabel = function (targetGroup, targetModel, placement, selected) {
    if (!targetGroup || !targetModel) return undefined
    const fallback = renderDefaultModelLabel(targetModel, placement)
    if (typeof props.renderModelLabelSlot !== 'function') return fallback
    try {
      const node = props.renderModelLabelSlot(
        'conversation.input.model.label',
        {
          provider: { id: targetGroup.id, name: UI.providerLabel(targetGroup, seatLabels) },
          model: targetModel,
          placement: placement,
          selected: !!selected
        },
        { fallback: fallback, baseProps: props }
      )
      return node === undefined || node === null ? fallback : node
    } catch (error) {
      return fallback
    }
  }

  const triggerModelLabel = hasCurrentChoice
    ? renderModelLabel(group, model, 'trigger', true)
    : undefined
  const menuModelLabel = hasCurrentChoice
    ? renderModelLabel(group, model, 'menu', true)
    : undefined

  // 官方 conversation.input.model.options / pane 的最小宿主：
  // 控件语义沿用官方 ModelMenuControls（locked / dismiss / reportFailure / openPane）。
  const dismissMenu = function () {
    setOpen(false)
    setDetailPane(null)
    focusTrigger(pane === 'effort' ? 'effort' : 'model')
  }
  const menuControlsBase = {
    locked: !!props.locked,
    dismiss: dismissMenu,
    reportFailure: showToast
  }
  const menuControls = Object.assign({}, menuControlsBase, {
    openPane: function (paneRef) {
      if (!paneRef || typeof paneRef.key !== 'string' || !paneRef.key) return
      setDetailPane({
        key: paneRef.key,
        title: typeof paneRef.title === 'string' && paneRef.title ? paneRef.title : paneRef.key
      })
      setPane('detail')
    }
  })
  const optionsNode =
    pane === 'model' && typeof props.renderModelOptionsSlot === 'function'
      ? props.renderModelOptionsSlot(menuControls, props)
      : null
  const detailContent =
    pane === 'detail' && detailPane && typeof props.renderModelPaneSlot === 'function'
      ? props.renderModelPaneSlot(detailPane.key, menuControlsBase, props)
      : null

  // 视觉上保留「模型按钮 + 档位按钮」两个可点区域，但两个按钮都带完整
  // 官方 triggerAria（加载中 / 未选择 / 当前模型 / 当前模型与档位），并共享
  // 同一个 menu id（aria-controls）。加载中与未选择时不拼出「当前 正在加载…」。
  const triggerAria = waitingModel
    ? seatLabels.triggerLoading
    : !hasCurrentChoice
      ? seatLabels.triggerFallback
      : effortName === undefined
        ? seatLabels.triggerAria.replace('{model}', modelName)
        : seatLabels.triggerAriaEffort
            .replace('{model}', modelName)
            .replace('{effort}', effortName)
  const triggerEffortAria =
    seatLabels.triggerEffortAria.replace(
      '{effort}',
      effortName === undefined ? seatLabels.triggerNone : effortName
    )
  const trigger = React.createElement(UI.Trigger, {
    open: open,
    openPane: pane,
    modelName: modelName,
    modelLabel: triggerModelLabel,
    effortName: effortName,
    effortColor: effortColor,
    modelAria: triggerAria,
    effortAria: triggerEffortAria,
    controlsId: open ? menuId : undefined,
    modelButtonRef: modelTriggerRef,
    effortButtonRef: effortTriggerRef,
    busy: busy,
    disabled: props.locked,
    onModelClick: function () {
      openWith('model')
    },
    onEffortClick: function () {
      openWith('effort')
    }
  })

  const popupCard = open || popupPresent
      ? React.createElement(UI.Popup, {
        cardId: menuId,
        closing: !open,
        labels: seatLabels,
        tone: tone,
        modelName: modelName,
        modelLabel: menuModelLabel,
        providerName: group ? group.name : undefined,
        modelLocked: false,
        groups: groups,
        currentProvider: current ? current.provider : undefined,
        currentModel: current ? current.model : undefined,
        levels: liveLevels,
        effortName: effortName,
        current: effort,
        colors: colors,
        fillColors: fillColors,
        visual: prefs.visual,
        assetBase: '',
        assets: ASSETS,
        disabled: !!props.locked,
        error: loadError,
        status: state.status || 'ready',
        failures: state.failures || [],
        onRetry: reload,
        label: renderModelLabel,
        options: optionsNode,
        slotRevision: slotRevisionState[0],
        pane: pane,
        onPaneChange: setPane,
        initialPane: pane,
        detailTitle: detailPane ? detailPane.title : '',
        detailContent: detailContent,
        onDetailBack: function () {
          setDetailPane(null)
          setPane('model')
        },
        fixedPos: fixedPos,
        onCommit: selectEffort,
        onPickModel: selectModel
      })
    : null

  // 浮层挂到 document.body：脱离输入框那棵会被宿主频繁重排/合成的子树，
  // 划过列表时只脏浮层自己这一小块。拿不到 react-dom 时退回原位渲染。
  const popup = popupCard
    ? ReactDOM && ReactDOM.createPortal
      ? ReactDOM.createPortal(
          React.createElement('div', { className: 'tb-portal', ref: portalRef }, popupCard),
          document.body
        )
      : popupCard
    : null

  return React.createElement(
    'span',
    { className: 'tb-seat', ref: rootRef },
    trigger,
    popup,
    toast
      ? React.createElement(
          'div',
          { className: 'tb-seatToast', role: 'status', key: toast.seq },
          toast.text
        )
      : null
  )
}

// 设置导航图标：一颗大的四角星 + 一颗小的，走官方 settings.section.icon 槽提供。
// 两笔合起来在 24 框里偏右 2.2、偏上 0.3，用 transform 挪回正中。
const NAV_STAR_PATH = 'M12 2.2c.6 4.6 2.5 6.5 7.1 7.1-4.6.6-6.5 2.5-7.1 7.1-.6-4.6-2.5-6.5-7.1-7.1 4.6-.6 6.5-2.5 7.1-7.1Z'
const NAV_SPARK_PATH = 'M18.6 15.1c.3 2.2 1.2 3.1 3.4 3.4-2.2.3-3.1 1.2-3.4 3.4-.3-2.2-1.2-3.1-3.4-3.4 2.2-.3 3.1-1.2 3.4-3.4Z'

function SettingsNavIcon(props) {
  const size = props && Number(props.size) > 0 ? Number(props.size) : 16
  return React.createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'currentColor',
      'aria-hidden': 'true',
      focusable: 'false'
    },
    React.createElement(
      'g',
      { transform: 'translate(-2.2 .3)' },
      React.createElement('path', { d: NAV_STAR_PATH }),
      React.createElement('path', { d: NAV_SPARK_PATH })
    )
  )
}

const PAGE_CSS = `
.tb-page{display:flex;flex-direction:column;gap:14px;padding:2px 0 20px;color:var(--dsw-alias-label-primary);font-family:inherit}
.tb-ack{display:flex;flex-direction:column;gap:6px;margin:0;padding-bottom:12px;border-bottom:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:14px;line-height:22px}
.tb-ackLine{margin:0}
.tb-ackLabel{color:var(--dsw-alias-label-primary);font-weight:600}
.tb-ackLead{color:var(--dsw-alias-label-secondary)}
.tb-ackList{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.tb-ackList>li{position:relative;padding-left:14px}
.tb-ackList>li::before{content:'';position:absolute;left:2px;top:9px;width:5px;height:5px;corner-shape:round;border-radius:50%;background:currentColor;opacity:.32}
.tb-ackLink{color:var(--dsw-alias-state-business-primary);text-decoration:none;border-bottom:1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 40%, transparent);padding-bottom:1px;transition:border-color .15s,color .15s}
.tb-ackLink:hover{border-bottom-color:currentColor}
.tb-intro{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.tb-compat{color:var(--dsw-alias-label-tertiary)}
.tb-nowrap{white-space:nowrap}
.tb-stage{position:relative;height:174px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);overflow:visible}
.tb-stage .teff-card{right:auto;left:50%;bottom:8px;margin-left:-178px;animation:none}
.tb-stage .tb-offCard{margin:28px auto 0}
.tb-field{display:flex;flex-direction:column;gap:7px}
.tb-label{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.tb-seg{display:grid;grid-template-columns:repeat(var(--tb-cols,2),minmax(0,1fr));gap:5px}
.tb-opt{height:29px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb-opt:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tb-opt[data-active="true"]{background:var(--dsw-alias-state-business-primary,#2563eb);border-color:transparent;color:#fff}
.tb-palettes{display:flex;flex-direction:column;gap:2px}
.tb-palette{display:flex;align-items:center;justify-content:space-between;height:29px;padding:0 7px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.tb-palette:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tb-palette[data-active="true"]{border-color:var(--dsw-alias-state-business-primary,#2563eb);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.tb-paletteName{flex:none;margin-right:10px}
.tb-swatches{display:flex;gap:3px;min-width:0}
.tb-swatches i{display:block;width:16px;height:12px;border-radius:3px}
.tb-actions{display:flex;justify-content:flex-end;padding-top:2px}
.tb-reset{height:29px;padding:0 14px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.tb-reset:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tb-offCard{width:290px;padding:4px;border:1px solid var(--dsw-alias-border-l1);border-radius:9px;background:var(--dsw-alias-bg-layer-2);box-shadow:0 8px 24px -16px rgba(0,0,0,.35)}
.tb-offCard[data-tone="dark"]{background:#1c1c1f;border-color:rgba(255,255,255,.09)}
.tb-offRow{display:flex;align-items:center;gap:8px;height:34px;padding:0 8px;border-radius:6px;color:var(--dsw-alias-label-primary);font-size:12px}
.tb-offRow:hover{background:var(--dsw-alias-interactive-bg-hover)}
.tb-offRow>span:first-child{color:var(--dsw-alias-label-secondary)}
.tb-offRow>b{margin-left:auto;font-weight:400;color:var(--dsw-alias-label-primary);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tb-offChevron{width:12px;height:12px;color:var(--dsw-alias-label-tertiary);flex:none}
@media (prefers-reduced-motion:reduce){.tb-stage .teff-card{animation:none}}
`
return {
  inject: ['locale', 'slots'],
  apply(ctx) {
    UI.injectStyles()


    setTimeout(resyncPrefs, 0)
    setTimeout(resyncPrefs, 1200)
    ctx.effect(
      function () {
        return ctx.locale.register(NS, {
          zh: {
            'section.label': '思考等级栏',
            'seat.retry': '重新加载',
            'seat.effort': '推理等级',
            'seat.search': '搜索模型…',
            'seat.clearSearch': '清除搜索',
            'seat.refreshing': '正在刷新模型列表…',
            'seat.loadFailed': ' 加载失败：',
            'seat.modelFallback': '模型',
            'seat.models': '模型',
            'seat.noModels': '暂无可用模型',
            'seat.noMatches': '没有匹配的模型。',
            'seat.menu': '模型与推理等级',
            'seat.back': '返回',
            'seat.powerOff': '关闭推理（回到 Default）',
            'seat.powerOn': '开启推理（最低档）',
            'seat.reset': '重置为 Default（跟随 provider 默认）',
            'seat.resetTitle': '重置为 Default',
            'seat.noEfforts': '该模型没有推理档位，可切换其他模型。',
            'seat.switchPrefix': '切换到「',
            'seat.switchSuffix': '」',
            'seat.sliderAria': '推理强度',
            'seat.account': 'DeepSeek 账号',
            'trigger.loading': '正在加载模型…',
            'trigger.fallback': '请选择模型',
            'trigger.aria': '选择模型，当前 {model}',
            'trigger.ariaEffort': '选择模型，当前 {model}，推理等级 {effort}',
            'trigger.effortAria': '选择推理等级，当前 {effort}',
            'trigger.none': '无'
          },
          en: {
            'section.label': 'Thinking Bar',
            'seat.retry': 'Retry',
            'seat.effort': 'Reasoning effort',
            'seat.search': 'Search models…',
            'seat.clearSearch': 'Clear search',
            'seat.refreshing': 'Refreshing model list…',
            'seat.loadFailed': ' failed to load: ',
            'seat.modelFallback': 'Model',
            'seat.models': 'Models',
            'seat.noModels': 'No models available.',
            'seat.noMatches': 'No matching models.',
            'seat.menu': 'Model and reasoning effort',
            'seat.back': 'Back',
            'seat.powerOff': 'Turn reasoning off (use Default)',
            'seat.powerOn': 'Turn reasoning on (lowest level)',
            'seat.reset': 'Reset to Default (provider default)',
            'seat.resetTitle': 'Reset to Default',
            'seat.noEfforts': 'This model provides no reasoning levels. Switch to another model.',
            'seat.switchPrefix': 'Switch to “',
            'seat.switchSuffix': '”',
            'seat.sliderAria': 'Reasoning strength',
            'seat.account': 'DeepSeek account',
            'trigger.loading': 'Loading models…',
            'trigger.fallback': 'Select model',
            'trigger.aria': 'Select model, current {model}',
            'trigger.ariaEffort': 'Select model, current {model}, reasoning effort {effort}',
            'trigger.effortAria': 'Select reasoning effort, current {effort}',
            'trigger.none': 'None'
          }
        })
      },
      'dsh-thinking-bar: locale'
    )
    const t = ctx.locale.bind(NS)

    // 设置导航图标走官方 settings.section.icon 槽：按 settings.section 的同一个 id
    // 注册，宿主会替换掉默认齿轮，不再用 DOM 打标记 + 伪元素（旧做法只匹配直接
    // svg 子节点，宿主把图标包在 span 后就会留下齿轮、再叠一个星形，出现双图标）。
    ctx.effect(
      function () {
        try {
          return ctx.slots.inject('settings.section.icon', function () {
            return ctx.slots.register(
              {
                name: 'settings.section.icon',
                id: 'dsh-thinking-bar',
                order: 27,
                label: 'Thinking Bar'
              },
              SettingsNavIcon
            )
          })
        } catch (error) {
          // 很旧的宿主没有这个槽时退回默认齿轮即可，不影响其余功能。
          return undefined
        }
      },
      'dsh-thinking-bar: settings section icon'
    )

    // 设置分区只依赖 slots，注册在自己的作用域里。
    // 座位要等 modelDirectories / sessions，一旦它抛错会连带销毁同一个子 ctx 里的
    // 所有注册（历史上就是这样把设置分区一起带走的），所以两者必须分开。
    ctx.effect(
      function () {
        return ctx.slots.inject('settings.section', function () {
          return ctx.slots.register(
            {
              name: 'settings.section',
              id: 'dsh-thinking-bar',
              order: 27,
              label: function () {
                return t('section.label')
              }
            },
            SettingsSection
          )
        })
      },
      'dsh-thinking-bar: settings section'
    )

    ctx.inject(['slots', 'modelDirectories', 'sessions'], function (scope) {
      let sessions = null
      let compatBlocked = false
      let disposeSeat = null
      let degraded = false
      // 自愈的即时叫醒开关：inject 发现目录未就绪时用它把下一次重注册从
      // 「等下一个轮询周期」提前到「下一拍」。effect 里装好，卸载时清掉。
      let healKick = null

      // 只探测本视图真正依赖的官方公开形状。未来 DSH 若改名或改结构，
      // 这里标记不兼容并完全不占座位，官方选择器继续正常工作。
      try {
        COMPAT.assertSeatServices(scope)
        sessions = scope.sessions
      } catch (error) {
        compatBlocked = true
        COMPAT.warnOnce(error)
      }

      function closeSeat() {
        if (disposeSeat !== null) {
          try {
            disposeSeat()
          } catch (error) {
            /* 卸载途中的异常不再向上抛 */
          }
          disposeSeat = null
        }
      }

      function syncSeat(force) {
        if (prefs.mode !== 'codex') {
          closeSeat()
          return
        }
        if (compatBlocked) return
        if (disposeSeat !== null && force !== true) return
        if (force === true) closeSeat()
        try {
          disposeSeat = scope.slots.inject('conversation.input.model', function () {
            const seat = {
              name: 'conversation.input.model',
              inject: function (sessionId) {
                // 官方目录未就绪时抛出让位，由自愈定时器重新注册。
                // 若官方公开契约（ModelDirectory/store/快照核心字段）已变形，
                // 则标记为永久不兼容并停止自愈——让官方选择器一直显示，
                // 绝不占着槽位渲染空白，也不定时重试制造崩溃循环。
                let directory
                try {
                  directory = COMPAT.resolveDirectory(scope, sessionId)
                } catch (error) {
                  if (COMPAT.isCompatError(error)) {
                    compatBlocked = true
                    COMPAT.warnOnce(error)
                  } else {
                    degraded = true
                    if (healKick) healKick()
                  }
                  throw error
                }
                const store = directory.store
                // 官方 modelSelectable 同款：普通会话与本地可继续子代理都可选择。
                const address = sessions.subagentAddress(sessionId)
                const available = address === undefined || address.mode === 'continuable'
                // 官方没有“从别的 entry 渲染官方子槽”的公开 outlet，本 entry 又因
                // 官方已声明子槽而不能再次声明 children（会抛 already declared）。
                // 这里做最小本地 outlet：只读官方 entriesOfSlot 的 winner + 注册元数据，
                // 合成 official owner props / locale t / 标准 props。遇到无法承载的
                // 贡献（inject 返回 hooks、store 座位）时抛错，让宿主把本座位弃权，
                // 官方 ModelSelect 会接管并可完整渲染所有官方扩展。
                const contributionInjectCache = new WeakMap()

                function entriesFor(key) {
                  try {
                    return scope.slots.entriesOfSlot(key) || []
                  } catch (error) {
                    return []
                  }
                }

                function prepareEntry(entry) {
                  if (!entry || !entry.component) return { skip: true }
                  if (entry.store !== undefined) return { unsupported: true }
                  if (typeof entry.inject !== 'function') return { injected: {} }
                  let injected = contributionInjectCache.get(entry)
                  if (injected === undefined) {
                    try {
                      injected = entry.inject(sessionId) || {}
                    } catch (error) {
                      injected = null
                    }
                    contributionInjectCache.set(entry, injected)
                  }
                  if (injected === null) return { skip: true }
                  if (injected.hooks || injected.keyedHooks) return { unsupported: true }
                  return { injected: injected }
                }

                function propsForEntry(entry, injected, owner, baseProps) {
                  const base = Object.assign({}, baseProps)
                  delete base.renderModelLabelSlot
                  delete base.renderModelOptionsSlot
                  delete base.renderModelPaneSlot
                  delete base.renderFactorySlot
                  delete base.renderSlot
                  delete base.renderSlotChain
                  const out = Object.assign({}, base, injected, owner || {}, {
                    sessionId: sessionId
                  })
                  if (entry.locale && ctx.locale && typeof ctx.locale.bind === 'function') {
                    try {
                      out.t = ctx.locale.bind(entry.locale)
                    } catch (error) {
                      /* entry falls to its error boundary */
                    }
                  }
                  return out
                }

                function unsupportedContribution(key) {
                  // 在渲染期抛出，交给宿主 SlotErrorBoundary 把本 seat 弃权；
                  // 官方 priority 0 选择器随即接管，官方贡献照常可点。
                  throw new Error(
                    'dsh-thinking-bar: official contribution in ' + key +
                      ' uses inject hooks and cannot be hosted by the skin'
                  )
                }

                function renderModelLabelSlot(key, owner, opts) {
                  const fallback = opts && opts.fallback
                  if (key !== 'conversation.input.model.label') return fallback
                  const entries = entriesFor(key)
                  const entry = entries[0]
                  if (!entry) return fallback
                  const prepared = prepareEntry(entry)
                  if (prepared.skip || prepared.unsupported) return fallback
                  try {
                    const labelProps = propsForEntry(entry, prepared.injected || {}, owner, opts && opts.baseProps)
                    return React.createElement(
                      SlotContributionBoundary,
                      { fallback: fallback },
                      React.createElement(entry.component, labelProps)
                    )
                  } catch (error) {
                    return fallback
                  }
                }

                function renderModelOptionsSlot(owner, baseProps) {
                  const entries = entriesFor('conversation.input.model.options')
                  if (!entries.length) return null
                  const sorted = entries.slice().sort(function (a, b) {
                    return ((a.options && a.options.order) || 0) - ((b.options && b.options.order) || 0)
                  })
                  const out = []
                  for (let index = 0; index < sorted.length; index++) {
                    const entry = sorted[index]
                    const prepared = prepareEntry(entry)
                    if (prepared.skip) continue
                    if (prepared.unsupported) unsupportedContribution('conversation.input.model.options')
                    const propsFor = propsForEntry(entry, prepared.injected || {}, owner, baseProps)
                    const id = (entry.options && (entry.options.id || entry.options.key)) || 'item-' + index
                    out.push(
                      React.createElement(
                        SlotContributionBoundary,
                        { key: String(id), fallback: null },
                        React.createElement(entry.component, propsFor)
                      )
                    )
                  }
                  return out.length ? out : null
                }

                function renderModelPaneSlot(paneKey, owner, baseProps) {
                  if (!paneKey) return null
                  const entries = entriesFor('conversation.input.model.pane')
                  let entry = null
                  for (let index = 0; index < entries.length; index++) {
                    if (entries[index].options && entries[index].options.key === paneKey) {
                      entry = entries[index]
                      break
                    }
                  }
                  if (!entry) return null
                  const prepared = prepareEntry(entry)
                  if (prepared.skip) return null
                  if (prepared.unsupported) unsupportedContribution('conversation.input.model.pane')
                  const propsFor = propsForEntry(entry, prepared.injected || {}, owner, baseProps)
                  return React.createElement(
                    SlotContributionBoundary,
                    { fallback: null },
                    React.createElement(entry.component, propsFor)
                  )
                }

                function resolveText(text) {
                  try {
                    if (ctx.locale && typeof ctx.locale.resolveText === 'function') {
                      const resolved = ctx.locale.resolveText(text)
                      if (typeof resolved === 'string') return resolved
                    }
                  } catch (error) {
                    /* fall through to structural resolution */
                  }
                  if (typeof text === 'string') return text
                  if (text && typeof text === 'object') {
                    let lang = ''
                    try {
                      lang = String(
                        (document.documentElement && document.documentElement.lang) || ''
                      ).toLowerCase().split('-')[0]
                    } catch (error) {
                      lang = ''
                    }
                    if (lang && typeof text[lang] === 'string') return text[lang]
                    if (typeof text.en === 'string') return text.en
                    const keys = Object.keys(text)
                    for (let index = 0; index < keys.length; index++) {
                      if (typeof text[keys[index]] === 'string') return text[keys[index]]
                    }
                  }
                  return ''
                }

                function subscribeSlots(listener) {
                  const keys = [
                    'conversation.input.model.label',
                    'conversation.input.model.options',
                    'conversation.input.model.pane'
                  ]
                  const stops = []
                  for (let index = 0; index < keys.length; index++) {
                    try {
                      if (scope.slots && typeof scope.slots.subscribe === 'function') {
                        const stop = scope.slots.subscribe(keys[index], listener)
                        if (typeof stop === 'function') stops.push(stop)
                      }
                    } catch (error) {
                      /* slot not declared yet: no updates to observe */
                    }
                  }
                  return function () {
                    for (let index = 0; index < stops.length; index++) {
                      try {
                        stops[index]()
                      } catch (error) {
                        /* already disposed */
                      }
                    }
                  }
                }
                return {
                  available: available,
                  directory: store,
                  load: function () {
                    if (!available) return
                    try {
                      const pending = directory.load()
                      if (pending && typeof pending.catch === 'function') {
                        pending.catch(function () {})
                      }
                    } catch (error) {
                      /* 目录尚未就绪时静默 */
                    }
                  },
                  select: function (selection) {
                    if (!available) return Promise.resolve(undefined)
                    return directory.select(selection)
                  },
                  renderModelLabelSlot: renderModelLabelSlot,
                  renderModelOptionsSlot: renderModelOptionsSlot,
                  renderModelPaneSlot: renderModelPaneSlot,
                  resolveText: resolveText,
                  subscribeSlots: subscribeSlots,
                  translate: t
                }
              }
            }
            // single 槽位已被内置选择器以 priority 0 占据。DSH 的规则是
            // 「priority 越小越先渲染」—— 运行时提示原文是
            // register at a different priority to shadow it (lowest renders)，
            // 所以用 -1 才能盖过内置那条。
            //
            // 子插槽不能在这里再声明一次：官方选择器（priority 0，仍然在册）
            // 已经把 `conversation.input.model.label` 声明过了，而 slots.register
            // 对「已被别人声明过的子插槽」直接抛 already declared。
            // 本 entry 没有 children，渲染器不会注入 renderSlot；角标由 inject 里的
            // renderModelLabelSlot 直接读取官方 label 槽的 winner 来渲染。
            return scope.slots.register({ priority: -1, name: seat.name, inject: seat.inject }, ModelSeat)
          })
          degraded = false
        } catch (error) {
          disposeSeat = null
          // 注册失败必须保持降级标记：原来这里静默吞掉，而上面的 `degraded = false`
          // 已经执行过，定时器下一拍照样 return，自愈就此永久失效——表现正是
          // 「芯片一直不回来，只能去设置里切一次样式」。
          degraded = true
          console.warn('[dsh-thinking-bar] model seat not registered:', error)
        }
      }

      const unsubscribe = subscribePrefs(function () {
        syncSeat(false)
      })
      syncSeat(false)
      scope.effect(
        function () {
          // 自愈：face 因会话未就绪而降级时，重新注册一次，否则被弃权的条目会
          // 一直显示内置选择器（看起来就像"变回官方默认"）。
          //
          // 原来是固定 700ms 一轮，那 700ms 就是切会话/冷启动时"闪一下官方芯片"
          // 的全部时长。现在改成：inject 一降级就立刻叫醒（healKick → 0ms），
          // 连续失败的快速重试最多 HEAL_FAST_LIMIT 次，之后退回 700ms 慢巡。
          // 配额是必须的——注册成功会把 degraded 清掉，若 inject 随后又抛错就会
          // 形成"注册/抛错"配对，没有配额会退化成 0ms 死循环。
          const HEAL_FAST_MS = 120
          const HEAL_SLOW_MS = 700
          const HEAL_FAST_LIMIT = 8
          let healTimer = null
          let healStopped = false
          let healFastLeft = HEAL_FAST_LIMIT

          function healSchedule(ms) {
            if (healStopped) return
            if (healTimer !== null) clearTimeout(healTimer)
            healTimer = setTimeout(healTick, ms)
          }

          function healTick() {
            healTimer = null
            if (healStopped) return
            if (compatBlocked) return
            if (!degraded) {
              // 正常运行：配额回满，慢慢巡一拍即可。
              healFastLeft = HEAL_FAST_LIMIT
              healSchedule(HEAL_SLOW_MS)
              return
            }
            syncSeat(true)
            if (degraded) {
              healFastLeft = Math.max(0, healFastLeft - 1)
              healSchedule(healFastLeft > 0 ? HEAL_FAST_MS : HEAL_SLOW_MS)
              return
            }
            // 注册成功，但 inject 的结果还没出来：留一拍再看，配额不重置
            // （重置只能发生在"整拍都没降级"的时候，否则注册成功/inject 抛错
            // 会配成对，配额永远复位，退化成 0ms 死循环）。
            healSchedule(HEAL_FAST_MS)
          }

          healKick = function () {
            if (healStopped || compatBlocked) return
            if (healFastLeft <= 0) {
              // 配额用完：只按慢节奏重试，不再抢拍。
              healSchedule(HEAL_SLOW_MS)
              return
            }
            healFastLeft -= 1
            healSchedule(0)
          }

          healSchedule(HEAL_SLOW_MS)
          return function () {
            healStopped = true
            healKick = null
            if (healTimer !== null) clearTimeout(healTimer)
            healTimer = null
            unsubscribe()
            closeSeat()
          }
        },
        'dsh-thinking-bar: model seat'
      )
    })
  }
}

/* build 161415 */
