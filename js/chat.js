// AI Chat: an LLM writes LOGO programs, which are checked, put into the editor and run.
// The model runs in the browser (WebLLM) or behind an external API (js/providers.js).
import { checkProgram, applyProgram, applyLocalProgram, appendStepProgram, hasCommands, selectView, translateProgram, currentLanguage } from './blocks.js';
import { WEBLLM_URL } from './webllm.js';
import { findPenUpProblem } from './pencheck.js';
import { renderSnapshot } from './snapshot.js';
import { PROVIDERS, THINKING_LABELS, ProviderError, createClient, ollamaContextLength, describeError, toOpenAiMessages, toAnthropicContent, readEvents, apiRoot, claudeThinking } from './providers.js';
import { runSnapshotTests } from '../test/snapshottests.js';
import { runPenCheckTests } from '../test/penchecktests.js';
import { runProviderTests } from '../test/providertests.js';

const SETTINGS_KEY = 'vibe-tg-chat-settings';
// API keys the person chose to keep, separate from the settings so the settings never carry a key.
const API_KEYS_KEY = 'vibe-tg-api-keys';

// VRAM figures come from WebLLM 0.2.85's prebuilt model list.
// recommendedFor marks the pick per device memory, chosen by size and by how new the model is.
const MODELS = [
  { id: 'Qwen3.5-9B-q4f16_1-MLC', label: 'Qwen3.5 9B', vram: 6.4, recommendedFor: 'メモリ24GB〜', note: '最新・最大（ダウンロード約5GB）' },
  { id: 'Qwen3.5-4B-q4f16_1-MLC', label: 'Qwen3.5 4B', vram: 3.9, note: '最新世代の4B' },
  { id: 'Qwen3-4B-q4f16_1-MLC', label: 'Qwen3 4B', vram: 3.4, recommendedFor: 'メモリ16GB', note: '4B級で軽め。動作確認済み（既定）' },
  { id: 'Phi-4-mini-instruct-q4f16_1-MLC', label: 'Phi-4-mini 3.8B', vram: 3.4 },
  { id: 'Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC', label: 'Qwen2.5-Coder 3B', vram: 2.5 },
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 3B', vram: 2.3 },
  { id: 'Qwen3.5-2B-q4f16_1-MLC', label: 'Qwen3.5 2B', vram: 2.2, recommendedFor: 'メモリ8GB', note: '小型で一番新しい世代' },
  { id: 'Qwen3-1.7B-q4f16_1-MLC', label: 'Qwen3 1.7B', vram: 2.0 },
  { id: 'Qwen3.5-0.8B-q4f16_1-MLC', label: 'Qwen3.5 0.8B', vram: 1.6 },
  { id: 'Qwen3-0.6B-q4f16_1-MLC', label: 'Qwen3 0.6B', vram: 1.4 }
];

const DEFAULT_SYSTEM_PROMPT = `You write programs for a small LOGO turtle-graphics interpreter.
Reply with one short Japanese sentence, then exactly one code block:
\`\`\`logo
(program)
\`\`\`

The interpreter understands only these commands. Anything else is an error.
- fd N / bk N: move forward / back N steps
- rt N / lt N: turn right (clockwise) / left N degrees
- setheading N: face a direction (0 = up, 90 = right, 180 = down, 270 = left)
- home: go to the center and face up
- pu / pd: pen up (move without drawing) / pen down
- setpc C: pen color, setbg C: background color, setpensize N: line width
- cs: clear the screen and go home
- label "TEXT: write TEXT. The text runs to the end of the line, so label must be the last command on its line.
- setlabelheight N: text size
- repeat N [ commands ]
- if A < B [ commands ] and if A > B [ commands ]
- wait N: wait N/100 seconds
- to NAME :a :b ... end: define a procedure, then call it as NAME 10 20. stop leaves the current procedure (outside a procedure it ends the program).

Rules:
- Numbers are whole numbers 0 or greater. No decimals and no negative numbers: use lt instead of rt -90, bk instead of fd -10.
- Arithmetic: + - * / and ( ). :name reads a parameter, and only inside the procedure that declares it.
- Names use English letters only.
- There are no comments, no variables (make), no setxy or setpos, no arc or circle commands.
- Colors: 0 black, 1 blue, 2 green, 3 cyan, 4 red, 5 magenta, 6 yellow, 7 white, 8 brown, 9 tan, 10 dark green, 11 aqua, 12 salmon, 13 purple, 14 orange, 15 grey.
- The background is 15 (light grey), so lines in 15 (grey), 7 (white), 6 (yellow), 3 (cyan) or 11 (aqua) are very hard to see. Use darker colors for lines.
- The turtle starts at the center facing up. The canvas reaches about 270 steps from the center in every direction.

Reference sample: it only shows how a program is written. It is not part of the conversation and not a picture drawn earlier.
Never copy it for a different request; write a new program for what is asked.

Sample program for a tree with a brown trunk and round green leaves:
\`\`\`logo
to rect :w :h
  repeat 2 [fd :h rt 90 fd :w rt 90]
end
to circle :step
  repeat 36 [fd :step rt 10]
end
cs
setpensize 3
pu bk 150 lt 90 fd 20 rt 90 pd
setpc 8
rect 40 100
pu fd 100 rt 90 fd 20 pd
setpc 2
rt 180
circle 10
pu home pd
\`\`\`

How to draw well:
- Before every move, work out where the turtle is and which way it faces.
- Move to the start of each part with pu, moves, then pd.
- Circle: repeat 36 [fd S rt 10] draws a circle about 11 * S wide on the right side of the turtle.
- Regular polygon with N sides: repeat N [fd S rt 360 / N].`;

// Mirrors what js/blocks.js can convert, so constrained output is always syntactically valid.
// It keeps the reply shape the system prompt asks for (one sentence, then a fenced block): forcing models to start
// straight with code made them spill the sentence into the program as bogus procedure calls.
const FENCE = '```';
const LOGO_GRAMMAR = [
  `root ::= intro "${FENCE}logo\\n" program "\\n${FENCE}"`,
  'intro ::= [^\\n`]{0,80} "\\n"',
  'program ::= item ("\\n"+ item)*',
  'item ::= procdef | line',
  'procdef ::= "to " name params "\\n" ("  "? line "\\n")* "end"',
  'params ::= (" :" name)*',
  'line ::= statements (" " label)? | label',
  'label ::= "label \\"" [^\\n]*',
  'statements ::= statement (" " statement)*',
  'statement ::= command1 " " expr | command0 | "repeat " expr " [" statements "]"' +
    ' | "if " expr " " ("<" | ">") " " expr " [" statements "]" | name (" " expr)*',
  'command1 ::= "fd" | "bk" | "rt" | "lt" | "setheading" | "setpc" | "setpensize" | "setbg" | "setlabelheight" | "wait"',
  'command0 ::= "pu" | "pd" | "home" | "cs" | "clean" | "ht" | "st" | "stop"',
  'expr ::= term (" "? ("+" | "-") " "? term)*',
  'term ::= factor (" "? ("*" | "/") " "? factor)*',
  'factor ::= number | ":" name | "(" expr ")"',
  'number ::= "0" | [1-9] [0-9]? [0-9]?',
  'name ::= [a-z]+'
].join('\n');

// Added to the system prompt in step-by-step mode so the model writes only the next commands to append.
const STEP_MODE_ADDENDUM = `

Step-by-step append mode (ACTIVE):
- The user is building a drawing one small step at a time.
- Reply ONLY with the new commands to APPEND for this single request. Do NOT repeat earlier commands.
- Do NOT use cs (clearscreen) or clean unless the user explicitly asks to clear the screen.
- Do NOT use home unless the user explicitly asks to go back to the center.
- Do NOT write comments; the app inserts step comments automatically.
- Keep it concise: for "前に100歩進んで" write only \`fd 100\`, for "右に90度回って" write only \`rt 90\`.`;

// Requests that explicitly ask to clear the screen, where cs / clean is intentional even in step mode.
const CLEAR_REQUEST = /消して|消去|クリア|リセット|最初から|やり直|clear|reset/i;

// FNV-1a hashes of earlier default system prompts. A saved copy of one of them is treated as "use the default",
// so people who once pressed Save still get prompt improvements. Add the old hash here whenever the default changes.
const RETIRED_DEFAULT_PROMPTS = ['daf0cfbf', 'd7d65135', '02a20e71', '8128ff8e', '8df819b7'];

function promptHash(text) {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

// The word "turtle" is kept out on purpose: told it was a "turtle graphics" picture, the model described a sea turtle.
// The model is not told the request either; given it, it simply repeated the request ("a house") for a lone square.
const DEFAULT_VISION_PROMPT = `You describe pictures made by a simple drawing program for children.
The program moves a pen in straight lines and turns, so every picture is a plain line drawing on a flat background:
straight segments, polygons, and many-sided polygons that stand for circles.
There are no animals, characters or objects in the picture unless the lines themselves clearly form them.
Describe only what the lines show: the shapes, how many there are, and where they are relative to each other.
Ignore any written words, and do not imagine colors, faces or details that are not drawn. Answer in one or two short sentences.`;

const DEFAULT_SETTINGS = {
  model: 'Qwen3-4B-q4f16_1-MLC',
  mode: 'step',
  temperature: 0.3,
  maxRetries: 2,
  maxTokens: 1024,
  grammar: false,
  includeCode: true,
  autoRun: true,
  useVision: false,
  visionPrompt: DEFAULT_VISION_PROMPT,
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  // 'browser' runs WebLLM; any key of PROVIDERS calls that external API instead.
  provider: 'browser',
  // External models may think before answering, and that counts toward maxTokens.
  remote: Object.fromEntries(Object.entries(PROVIDERS).map(([id, provider]) => [id, {
    baseUrl: '',
    model: provider.defaultModel ?? '',
    maxTokens: provider.defaultMaxTokens,
    thinking: provider.defaultThinking,
    contextWindow: provider.contextWindow
  }])),
  // Where WebLLM keeps downloaded models: the Cache API first, OPFS after a Cache API failure.
  cacheBackend: 'cache'
};

// Requests that point at an earlier picture. Words like 前の alone are left out, since 前の足 means "front legs".
const EARLIER_PICTURE = /さっき|先ほど|前回|もう一度|もう一回|もういっかい|前の絵|前のプログラム|前に描いた|同じ絵|元の絵|again|previous/i;

const SUGGESTIONS = {
  step: ['前に100歩進んで', '右に90度回って', 'ペンの色を赤にして', '一辺80の四角を描いて'],
  whole: ['家を描いて', '花を描いて', '雪だるまを描いて', '六角形を色を変えながら回転させて描いて']
};
const INPUT_PLACEHOLDERS = {
  step: '例：前に100歩進んで（Enterで送信、Shift+Enterで改行、Escで中止）',
  whole: '例：家を描いて（Enterで送信、Shift+Enterで改行、Escで中止）'
};

// Every model in MODELS is configured with a 4096-token context in WebLLM 0.2.85.
const CONTEXT_WINDOW = 4096;
// Only the latest exchanges are sent: enough for "make the roof red", while older programs would anchor small models.
// External providers set their own limits in js/providers.js.
const MAX_HISTORY_EXCHANGES = 2;
// Kept free beyond the output limit so a retry (the failed program plus the error message) still fits.
const RETRY_MARGIN = 350;
// Chat-template tokens added around each message.
const MESSAGE_OVERHEAD = 8;

const $ = id => document.getElementById(id);
const editor = $('logo-editor');
const log = $('chat-log');
const input = $('chat-input');
const sendButton = $('chat-send');
const loadButton = $('chat-load');
const modelStatus = $('chat-model-status');
const progress = $('chat-progress');
const progressBar = $('chat-progress-bar');
const progressText = $('chat-progress-text');
const dialog = $('chat-settings');

let settings = loadSettings();
let worker = null;
let engine = null;
let loadedModel = null;
let visionLoaded = false;
let loading = false;
let generating = false;
let interrupted = false;
// Successful exchanges only ({ request, code, applied, ... }); failed attempts are left out so the model does not copy them.
let history = [];
// Step entries rendered in the current chat log, kept so old undo buttons stay disabled even after history trims.
let stepEntries = [];
// Scales the character-based estimate to the loaded model's tokenizer, learned from the real prompt token counts.
let tokenScale = 1;
let lastUsage = null;
// The editor program at the moment a new conversation started; it is not shown to the model unless someone edits it.
let programAtNewSession = null;
// Keys typed in this tab, by provider. Only the ones the person chose to save are also in localStorage.
const apiKeys = loadSavedKeys();
let remoteClient = null;
let remoteClientKey = '';
let abortController = null;
// Providers already told that the request leaves the computer, so the notice shows once per page load.
const notifiedProviders = new Set();

// ---------- Settings ----------

function loadSettings() {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}');
    if (stored.systemPrompt && RETIRED_DEFAULT_PROMPTS.includes(promptHash(stored.systemPrompt))) delete stored.systemPrompt;
    const merged = { ...DEFAULT_SETTINGS, ...stored };
    merged.systemPrompt ??= DEFAULT_SYSTEM_PROMPT;
    merged.visionPrompt ??= DEFAULT_VISION_PROMPT;
    if (!MODELS.some(model => model.id === merged.model)) merged.model = DEFAULT_SETTINGS.model;
    if (merged.mode !== 'step' && merged.mode !== 'whole') merged.mode = DEFAULT_SETTINGS.mode;
    if (merged.provider !== 'browser' && !PROVIDERS[merged.provider]) merged.provider = 'browser';
    merged.remote = Object.fromEntries(Object.keys(PROVIDERS).map(id => {
      const { noThinking, ...saved } = stored.remote?.[id] ?? {};
      // The first version had an on/off noThinking switch for local servers instead of a level.
      if (noThinking === false && !saved.thinking) saved.thinking = 'default';
      const remote = { ...DEFAULT_SETTINGS.remote[id], ...saved };
      if (!PROVIDERS[id].thinkingLevels.includes(remote.thinking)) remote.thinking = PROVIDERS[id].defaultThinking;
      return [id, remote];
    }));
    return merged;
  } catch (_) {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  // An unchanged prompt is stored as null so a future default replaces it.
  const stored = {
    ...settings,
    systemPrompt: settings.systemPrompt === DEFAULT_SYSTEM_PROMPT ? null : settings.systemPrompt,
    visionPrompt: settings.visionPrompt === DEFAULT_VISION_PROMPT ? null : settings.visionPrompt
  };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(stored)); } catch (_) { /* storage unavailable */ }
}

function loadSavedKeys() {
  try {
    const saved = JSON.parse(localStorage.getItem(API_KEYS_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? saved : {};
  } catch (_) {
    return {};
  }
}

function storeKey(id, key, remember) {
  if (key) apiKeys[id] = key;
  else delete apiKeys[id];
  const saved = loadSavedKeys();
  if (remember && key) saved[id] = key;
  else delete saved[id];
  try {
    if (Object.keys(saved).length) localStorage.setItem(API_KEYS_KEY, JSON.stringify(saved));
    else localStorage.removeItem(API_KEYS_KEY);
  } catch (_) { /* the key then lasts for this tab only */ }
}

function isRemote() {
  return settings.provider !== 'browser';
}

function isStepMode() {
  return settings.mode === 'step';
}

function buildSystemPrompt() {
  return isStepMode() ? settings.systemPrompt + STEP_MODE_ADDENDUM : settings.systemPrompt;
}

/** Picks the next "チャットN" number based on existing step comments in the editor. */
export function nextStepNumber(programText) {
  let max = 0;
  for (const match of programText.matchAll(/^\s*;\s*チャット(\d+)\b/gm)) {
    max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

/** Builds a concise single-line comment label such as "チャット1: 前に100歩進んで". */
export function formatStepComment(stepNumber, request) {
  const clean = request.replace(/\s+/g, ' ').trim();
  const short = clean.length > 36 ? `${clean.slice(0, 36)}…` : clean;
  return short ? `チャット${stepNumber}: ${short}` : `チャット${stepNumber}`;
}

function hasUnwantedClear(englishCode, request) {
  if (CLEAR_REQUEST.test(request)) return false;
  const tokens = new Tokenizer(i18n.English.primitiveAliases).tokenize(englishCode);
  return tokens.some(token =>
    token.primitive === Tokenizer.primitives.CLEARSCREEN || token.primitive === Tokenizer.primitives.CLEAN
  );
}

function remoteModel(id = settings.provider) {
  return settings.remote[id].model || PROVIDERS[id].defaultModel || '';
}

function getRemoteClient() {
  const { baseUrl, thinking } = settings.remote[settings.provider];
  const options = { baseUrl, thinking, model: remoteModel(), apiKey: apiKeys[settings.provider] ?? '' };
  const key = JSON.stringify([settings.provider, options]);
  if (key !== remoteClientKey) {
    remoteClient = createClient(settings.provider, options);
    remoteClientKey = key;
  }
  return remoteClient;
}

function contextWindow() {
  if (!isRemote()) return CONTEXT_WINDOW;
  // Only a local server's context depends on how it was started; the cloud APIs keep their fixed figures.
  return settings.provider === 'local' ? settings.remote.local.contextWindow : PROVIDERS[settings.provider].contextWindow;
}

function historyLimit() {
  return isRemote() ? PROVIDERS[settings.provider].historyExchanges : MAX_HISTORY_EXCHANGES;
}

function outputLimit() {
  return isRemote() ? settings.remote[settings.provider].maxTokens : settings.maxTokens;
}

function modelInfo(id) {
  return MODELS.find(model => model.id === id);
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

// The only image-reading model in WebLLM 0.2.85. It looks at the finished drawing; the code model above still writes the program.
const VISION_MODEL = { id: 'Phi-3.5-vision-instruct-q4f16_1-MLC', label: 'Phi-3.5-vision', vram: 4.0 };

// Recommended models first, in order of device memory; the rest keep their order.
const RECOMMENDATION_ORDER = ['メモリ8GB', 'メモリ16GB', 'メモリ24GB〜'];

function sortedModels() {
  const rank = model => (model.recommendedFor ? RECOMMENDATION_ORDER.indexOf(model.recommendedFor) : RECOMMENDATION_ORDER.length);
  return [...MODELS].sort((a, b) => rank(a) - rank(b));
}

function selectedModelId() {
  return $('setting-model').querySelector('input[name="model"]:checked')?.value ?? settings.model;
}

function renderModelList() {
  $('setting-model').replaceChildren(...sortedModels().map(model => {
    const row = document.createElement('label');
    row.className = `model-option${model.recommendedFor ? ' is-recommended' : ''}`;
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'model';
    radio.value = model.id;
    radio.checked = model.id === settings.model;
    const name = document.createElement('span');
    name.className = 'model-name';
    name.textContent = model.label;
    const meta = document.createElement('span');
    meta.className = 'model-meta';
    meta.dataset.base = [`VRAM 約${model.vram}GB`, model.note].filter(Boolean).join('・');
    meta.textContent = meta.dataset.base;
    row.append(radio, name, meta);
    if (model.recommendedFor) {
      const badge = document.createElement('span');
      badge.className = 'model-badge';
      badge.textContent = `${model.recommendedFor}向け`;
      row.append(badge);
    }
    return row;
  }));
}

function appConfig(webllm, cacheBackend = settings.cacheBackend) {
  return { ...webllm.prebuiltAppConfig, cacheBackend };
}

async function markCachedModels() {
  try {
    const webllm = await import(WEBLLM_URL);
    for (const radio of $('setting-model').querySelectorAll('input[name="model"]')) {
      const cached = await webllm.hasModelInCache(radio.value, appConfig(webllm));
      const meta = radio.parentElement.querySelector('.model-meta');
      meta.textContent = meta.dataset.base + (cached ? '・保存済み' : '');
    }
  } catch (_) { /* the rows just stay without the cached mark */ }
}

async function deleteVisionModel() {
  if (!confirm(`画像モデル（${VISION_MODEL.label}）の保存データを削除しますか？次に使うときは再ダウンロードが必要です。`)) return;
  const webllm = await import(WEBLLM_URL);
  await webllm.deleteModelAllInfoInCache(VISION_MODEL.id, appConfig(webllm));
}

async function deleteSelectedModel() {
  const id = selectedModelId();
  if (!confirm(`${modelInfo(id).label} の保存データを削除しますか？次に使うときは再ダウンロードが必要です。`)) return;
  const webllm = await import(WEBLLM_URL);
  await webllm.deleteModelAllInfoInCache(id, appConfig(webllm));
  await markCachedModels();
}

// The external-provider fields of every provider while the dialog is open, so switching providers back and forth keeps what was typed.
let draft = {};
let dialogProvider = 'browser';

function readRemoteFields() {
  if (dialogProvider === 'browser') return;
  draft[dialogProvider] = {
    baseUrl: $('setting-base-url').value.trim(),
    model: $('setting-remote-model').value.trim(),
    apiKey: $('setting-api-key').value.trim(),
    remember: $('setting-remember-key').checked,
    thinking: $('setting-thinking').value,
    contextWindow: Math.round(clampNumber($('setting-context').value, 2048, 262144, PROVIDERS[dialogProvider].contextWindow)),
    maxTokens: Math.round(clampNumber($('setting-remote-max-tokens').value, 256, 32000, PROVIDERS[dialogProvider].defaultMaxTokens))
  };
}

function fillModelChoices(ids) {
  $('setting-remote-models').replaceChildren(...ids.map(id => {
    const option = document.createElement('option');
    option.value = id;
    return option;
  }));
}

function setTestResult(text, kind = '') {
  const result = $('setting-test-result');
  result.textContent = text;
  result.className = `settings-test-result${kind ? ` is-${kind}` : ''}`;
}

function showProviderFields(id) {
  dialogProvider = id;
  const remote = id !== 'browser';
  const provider = PROVIDERS[id];
  $('settings-browser').hidden = remote;
  $('settings-remote').hidden = !remote;
  $('setting-max-tokens-row').hidden = remote;
  $('setting-delete-vision').hidden = remote;
  $('setting-grammar').disabled = remote;
  $('setting-grammar-label').textContent = remote
    ? 'LOGOの文法で出力を制約する（ブラウザー内のモデルだけ）'
    : 'LOGOの文法で出力を制約する（実験的）';
  $('setting-vision-label').textContent = remote
    ? '描いた絵の画像を同じモデルに見せて、指摘があれば1回直す（画像を読めるモデルだけ。呼び出しが2〜3回増えます）'
    : '描いた絵のスクリーンショットを画像モデルに見せて、指摘があれば1回直す（画像モデル Phi-3.5-vision も読み込みます。VRAM 約4GB、初回ダウンロード約2.8GB）';
  $('setting-temperature').disabled = remote && !provider.sendsTemperature;
  $('setting-temperature').title = $('setting-temperature').disabled ? 'このサービスのモデルは温度を指定できません' : '';
  setTestResult('');
  if (!remote) return;
  const values = draft[id];
  $('setting-base-url-row').hidden = id !== 'local';
  $('setting-context-row').hidden = id !== 'local';
  $('setting-context').value = values.contextWindow;
  $('setting-thinking').replaceChildren(...provider.thinkingLevels.map(level => {
    const option = document.createElement('option');
    option.value = level;
    option.textContent = THINKING_LABELS[level];
    return option;
  }));
  $('setting-thinking').value = values.thinking;
  $('setting-thinking-note').textContent =
    `考えるほど答えは良くなりやすい一方、時間${id === 'local' ? '' : 'と料金'}が増えます。考えた分も最大出力トークン数に数えるので、high では最大出力を増やしてください。${provider.thinkingNote}`;
  $('setting-base-url').value = values.baseUrl;
  $('setting-base-url').placeholder = provider.defaultBaseUrl ?? '';
  $('setting-api-key').value = values.apiKey;
  $('setting-api-key').placeholder = provider.keyRequired ? '必須' : '空欄で可（サーバーが求めるときだけ）';
  $('setting-remember-key').checked = values.remember;
  $('setting-remote-max-tokens').value = values.maxTokens;
  $('setting-remote-model').value = values.model;
  $('setting-remote-model').placeholder = provider.modelPlaceholder;
  fillModelChoices(provider.suggestedModels ?? []);
  $('setting-remote-help').textContent = provider.help;
}

function dialogClient() {
  readRemoteFields();
  const values = draft[dialogProvider];
  const provider = PROVIDERS[dialogProvider];
  if (provider.keyRequired && !values.apiKey) throw new Error('API キーを入れてください。');
  return createClient(dialogProvider, { ...values, model: values.model || provider.defaultModel || '' });
}

async function listRemoteModels() {
  const id = dialogProvider;
  setTestResult('モデルの一覧を取得しています…');
  try {
    const ids = await dialogClient().listModels();
    if (id !== dialogProvider) return;
    fillModelChoices(ids);
    setTestResult(ids.length ? `${ids.length}件見つかりました。モデル欄をクリックすると選べます。` : 'モデルが見つかりませんでした。', ids.length ? 'ok' : 'error');
  } catch (error) {
    if (id === dialogProvider) setTestResult(describeError(error, id), 'error');
  }
}

async function testConnection() {
  const id = dialogProvider;
  setTestResult('問い合わせています…');
  try {
    const client = dialogClient();
    if (!draft[id].model && !PROVIDERS[id].defaultModel) throw new Error('モデル名を入れてください。');
    const { text } = await client.chat({
      messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
      maxTokens: 1024,
      temperature: 0,
      signal: AbortSignal.timeout(60000)
    });
    if (id !== dialogProvider) return;
    const reply = visibleText(text).replace(/\s+/g, ' ').slice(0, 40);
    let result = reply ? `つながりました（返事：${reply}）` : 'つながりました（返事は空でした。最大出力トークン数を増やすと直ることがあります）';
    // The test just loaded the model, so Ollama can now tell how long a context it gave it.
    const serverContext = id === 'local' ? await ollamaContextLength(draft[id].baseUrl || PROVIDERS.local.defaultBaseUrl, draft[id].model) : null;
    if (serverContext && id === dialogProvider) {
      $('setting-context').value = serverContext;
      result += `。サーバーの文脈の長さ ${formatNumber(serverContext)} を「文脈の長さ」に入れました`;
    }
    setTestResult(result, 'ok');
  } catch (error) {
    if (id === dialogProvider) setTestResult(describeError(error, id), 'error');
  }
}

function openSettings() {
  renderModelList();
  markCachedModels();
  const saved = loadSavedKeys();
  draft = Object.fromEntries(Object.keys(PROVIDERS).map(id => [id, {
    ...settings.remote[id],
    apiKey: apiKeys[id] ?? '',
    remember: Boolean(saved[id])
  }]));
  $('setting-provider').value = settings.provider;
  showProviderFields(settings.provider);
  $('setting-temperature').value = settings.temperature;
  $('setting-retries').value = settings.maxRetries;
  $('setting-max-tokens').value = settings.maxTokens;
  $('setting-grammar').checked = settings.grammar;
  $('setting-include-code').checked = settings.includeCode;
  $('setting-auto-run').checked = settings.autoRun;
  $('setting-vision').checked = settings.useVision;
  $('setting-system-prompt').value = settings.systemPrompt;
  $('setting-vision-prompt').value = settings.visionPrompt;
  dialog.showModal();
}

function setupSettings() {
  $('chat-settings-open').addEventListener('click', openSettings);
  $('chat-settings-cancel').addEventListener('click', () => dialog.close());
  $('setting-delete-model').addEventListener('click', deleteSelectedModel);
  $('setting-delete-vision').addEventListener('click', deleteVisionModel);
  $('setting-reset-prompt').addEventListener('click', () => { $('setting-system-prompt').value = DEFAULT_SYSTEM_PROMPT; });
  $('setting-reset-vision-prompt').addEventListener('click', () => { $('setting-vision-prompt').value = DEFAULT_VISION_PROMPT; });
  $('setting-provider').addEventListener('change', () => {
    readRemoteFields();
    showProviderFields($('setting-provider').value);
  });
  $('setting-list-models').addEventListener('click', listRemoteModels);
  $('setting-test').addEventListener('click', testConnection);
  $('chat-settings-form').addEventListener('submit', () => {
    readRemoteFields();
    const before = `${settings.provider} ${isRemote() ? remoteModel() : settings.model}`;
    // Keep settings the dialog does not show (such as cacheBackend).
    settings = {
      ...settings,
      provider: $('setting-provider').value,
      remote: Object.fromEntries(Object.keys(PROVIDERS).map(id => {
        const { baseUrl, model, maxTokens, thinking, contextWindow } = draft[id];
        return [id, { baseUrl, model, maxTokens, thinking, contextWindow }];
      })),
      model: selectedModelId(),
      temperature: clampNumber($('setting-temperature').value, 0, 1.5, DEFAULT_SETTINGS.temperature),
      maxRetries: Math.round(clampNumber($('setting-retries').value, 0, 5, DEFAULT_SETTINGS.maxRetries)),
      maxTokens: Math.round(clampNumber($('setting-max-tokens').value, 256, 2048, DEFAULT_SETTINGS.maxTokens)),
      grammar: $('setting-grammar').checked,
      includeCode: $('setting-include-code').checked,
      autoRun: $('setting-auto-run').checked,
      useVision: $('setting-vision').checked,
      systemPrompt: $('setting-system-prompt').value.trim() || DEFAULT_SYSTEM_PROMPT,
      visionPrompt: $('setting-vision-prompt').value.trim() || DEFAULT_VISION_PROMPT
    };
    Object.keys(PROVIDERS).forEach(id => storeKey(id, draft[id].apiKey, draft[id].remember));
    saveSettings();
    if (`${settings.provider} ${isRemote() ? remoteModel() : settings.model}` !== before) {
      // The token estimate was calibrated to the previous model's tokenizer.
      tokenScale = 1;
      lastUsage = null;
      if (isRemote()) addNote(`接続先を ${PROVIDERS[settings.provider].shortLabel}（${remoteModel() || 'モデル未設定'}）に切り替えました。`);
    }
    updateUi();
  });
}

// ---------- UI ----------

/** What is missing before an external provider can be called, or '' when nothing is. */
function remoteMissing() {
  if (!remoteModel()) return 'モデル名';
  if (PROVIDERS[settings.provider].keyRequired && !apiKeys[settings.provider]) return 'API キー';
  return '';
}

function isReady() {
  if (isRemote()) return !remoteMissing();
  return Boolean(engine) && loadedModel === settings.model && (!settings.useVision || visionLoaded);
}

/** Whether a finished drawing is shown to a model: the browser needs its image model loaded, external models get it directly. */
function visionReady() {
  return settings.useVision && (isRemote() || visionLoaded);
}

function updateUi() {
  const ready = isReady();
  if (isRemote()) {
    const missing = remoteMissing();
    const label = `${PROVIDERS[settings.provider].shortLabel}・${remoteModel() || 'モデル未設定'}${settings.useVision ? '（画像で見直し）' : ''}`;
    modelStatus.textContent = missing ? `${label}：⚙設定で${missing}を入れてください` : `${label}：準備完了`;
  } else {
    const info = modelInfo(settings.model);
    const label = settings.useVision ? `${info.label}＋画像モデル` : info.label;
    const vram = Math.round((info.vram + (settings.useVision ? VISION_MODEL.vram : 0)) * 10) / 10;
    if (loading) modelStatus.textContent = `${label} を読み込み中…`;
    else if (ready) modelStatus.textContent = `${label}：準備完了`;
    else modelStatus.textContent = `${label}：未読み込み（VRAM 約${vram}GB）`;
  }
  loadButton.hidden = Boolean(ready) || isRemote();
  loadButton.disabled = loading || generating || !navigator.gpu;
  loadButton.textContent = loadedModel ? 'このモデルに切り替える' : 'モデルを読み込む';
  input.disabled = !ready || loading;
  sendButton.disabled = !ready || loading || (!generating && !input.value.trim());
  sendButton.textContent = generating ? '中止' : '送信';
  sendButton.title = generating ? 'Esc キーでも中止できます' : '';
  sendButton.classList.toggle('is-stop', generating);
  $('chat-new').disabled = generating;
  $('chat-mode-step').setAttribute('aria-pressed', String(isStepMode()));
  $('chat-mode-whole').setAttribute('aria-pressed', String(!isStepMode()));
  $('chat-mode-step').disabled = generating;
  $('chat-mode-whole').disabled = generating;
  input.placeholder = INPUT_PLACEHOLDERS[settings.mode];
  refreshUndoButtons();
  updateGauge();
}

function setMode(mode) {
  if (generating || settings.mode === mode) return;
  settings.mode = mode;
  saveSettings();
  if (!log.querySelector('.chat-msg')) {
    log.replaceChildren();
    showSuggestions();
  } else {
    addNote(mode === 'step'
      ? '「少しずつ足す」モードに切り替えました（次の指示から今のプログラムにコメント付きで追記します）。'
      : '「まとめて作る」モードに切り替えました（次の指示からプログラム全体を作ります）。');
  }
  updateUi();
}

function refreshUndoButtons() {
  const current = editor.value.trim();
  const latest = history.at(-1);
  stepEntries.forEach(entry => {
    const button = entry.undoButton;
    if (!button) return;
    if (entry.undone) {
      button.disabled = true;
      button.textContent = '取り消し済み';
      return;
    }
    button.disabled = generating || latest !== entry || current !== entry.applied.trim();
  });
}

// ---------- Context gauge ----------

function rawTokenEstimate(text) {
  let ascii = 0;
  let other = 0;
  for (const char of text) {
    if (char.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  return ascii / 3.5 + other;
}

function estimateMessages(messages) {
  return messages.reduce((total, message) => total + rawTokenEstimate(message.content) + MESSAGE_OVERHEAD, 0);
}

function estimate(messages) {
  return Math.ceil(estimateMessages(messages) * tokenScale);
}

function formatNumber(value) {
  return value.toLocaleString('ja-JP');
}

function updateGauge() {
  const pending = input.value.trim() || '　';
  const system = estimate([{ role: 'system', content: buildSystemPrompt() }]);
  const past = estimate(historyMessages(history));
  const user = estimate([{ role: 'user', content: buildUserMessage(pending) }]);
  const output = outputLimit();
  const total = system + past + user + output;
  const limit = contextWindow();
  const scale = 100 / Math.max(limit, total);
  const bar = $('chat-gauge-bar');
  [['system', system], ['history', past], ['program', user], ['output', output]].forEach(([name, value]) => {
    bar.querySelector(`.seg-${name}`).style.width = `${value * scale}%`;
  });
  bar.setAttribute('aria-valuemax', String(limit));
  bar.setAttribute('aria-valuenow', String(Math.min(total, limit)));
  const over = total + RETRY_MARGIN > limit;
  $('chat-gauge').classList.toggle('is-over', over);
  $('chat-gauge-text').textContent =
    `文脈 約${formatNumber(total)} / ${formatNumber(limit)}（履歴 ${history.length}件）${over ? '・次の送信で古い履歴を外します' : ''}`;
  const actual = lastUsage
    ? `\n前回の実測：入力 ${formatNumber(lastUsage.input)} ＋ 出力 ${formatNumber(lastUsage.output)} トークン`
    : '';
  $('chat-gauge').title =
    `指示文 約${formatNumber(system)}・履歴 約${formatNumber(past)}・依頼と今のプログラム 約${formatNumber(user)}・出力用の枠 ${formatNumber(output)}${actual}`;
}

// ---------- Session ----------

function historyMessages(items) {
  return items.flatMap(item => [
    { role: 'user', content: item.request },
    { role: 'assistant', content: `\`\`\`logo\n${item.code}\n\`\`\`` }
  ]);
}

function buildMessages(request, items = history) {
  return [
    { role: 'system', content: buildSystemPrompt() },
    ...historyMessages(items),
    { role: 'user', content: buildUserMessage(request) }
  ];
}

/** Drops the oldest exchanges until the request, the output limit and a retry fit in the context window. */
function fitHistory(request) {
  while (history.length > historyLimit()) history.shift();
  let dropped = 0;
  while (history.length && estimate(buildMessages(request)) + outputLimit() + RETRY_MARGIN > contextWindow()) {
    history.shift();
    dropped++;
  }
  if (dropped) addNote(`文脈が長くなったため、古いやり取りを${dropped}件外しました。`);
}

function startNewSession() {
  history = [];
  stepEntries = [];
  lastUsage = null;
  programAtNewSession = editor.value.trim();
  log.replaceChildren();
  addNote(isStepMode()
    ? '新しい会話を始めました。エディタのプログラムは残ります（少しずつ足すモードでは、その続きに追記します）。'
    : '新しい会話を始めました。エディタのプログラムは残りますが、手で直すまでAIには見せません。');
  showSuggestions();
  updateUi();
}

function scrollLog() {
  log.scrollTop = log.scrollHeight;
}

function addMessage(role, text) {
  const element = document.createElement('div');
  element.className = `chat-msg ${role}`;
  element.textContent = text;
  log.append(element);
  scrollLog();
  return element;
}

function addNote(text, kind = '') {
  const element = document.createElement('p');
  element.className = `chat-note ${kind}`.trim();
  element.textContent = text;
  log.append(element);
  scrollLog();
  return element;
}

function addActions(actions) {
  const row = document.createElement('div');
  row.className = 'chat-actions';
  actions.forEach(({ label, onClick, bind }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chat-button';
    button.textContent = label;
    button.addEventListener('click', onClick);
    bind?.(button);
    row.append(button);
  });
  log.append(row);
  scrollLog();
}

function showSuggestions() {
  const row = document.createElement('div');
  row.className = 'chat-suggestions';
  SUGGESTIONS[settings.mode].forEach(text => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chat-chip';
    button.textContent = text;
    button.addEventListener('click', () => {
      input.value = text;
      updateUi();
      if (!sendButton.disabled) submit();
      else input.focus();
    });
    row.append(button);
  });
  const intro = isStepMode()
    ? '少しずつ足すモードです。1歩ずつ指示すると、今のプログラムにコメント付きで追記します。'
    : 'まとめて作るモードです。描きたいものを伝えると、プログラム全体を書きます。';
  addNote(isRemote() ? intro : `${intro}初回はモデルのダウンロード（数GB）に時間がかかります。`);
  log.append(row);
}

// ---------- Model ----------

async function loadModel() {
  if (!navigator.gpu || isRemote()) return;
  loading = true;
  progress.hidden = false;
  progressBar.value = 0;
  progressText.textContent = '準備中…';
  updateUi();
  const onProgress = report => {
    progressBar.value = report.progress;
    progressText.textContent = `${Math.round(report.progress * 100)}% ${report.text}`;
  };
  let retryWithOpfs = false;
  const models = settings.useVision ? [settings.model, VISION_MODEL.id] : [settings.model];
  // Models are several GB; without persistence the browser may evict them when storage runs low and download them again.
  navigator.storage?.persist?.().catch(() => {});
  try {
    const webllm = await import(WEBLLM_URL);
    if (!engine) {
      worker = new Worker(new URL('./llm-worker.js', import.meta.url), { type: 'module' });
      engine = await webllm.CreateWebWorkerMLCEngine(worker, models, { initProgressCallback: onProgress, appConfig: appConfig(webllm) });
    } else {
      engine.setInitProgressCallback(onProgress);
      engine.setAppConfig(appConfig(webllm));
      await engine.reload(models);
    }
    loadedModel = settings.model;
    visionLoaded = settings.useVision;
    tokenScale = 1;
    lastUsage = null;
    addNote(visionLoaded
      ? `${modelInfo(loadedModel).label} と画像モデル（${VISION_MODEL.label}）の準備ができました。`
      : `${modelInfo(loadedModel).label} の準備ができました。`);
    progress.hidden = true;
  } catch (error) {
    console.error(error);
    loadedModel = null;
    visionLoaded = false;
    if (!engine && worker) {
      worker.terminate();
      worker = null;
    }
    progressText.textContent = '';
    progress.hidden = true;
    const message = String(error.message ?? error);
    // Some browsers fail to store certain model files in the Cache API; OPFS takes them, so switch once and retry.
    if (/Cache/.test(message) && settings.cacheBackend === 'cache') {
      retryWithOpfs = true;
      settings.cacheBackend = 'opfs';
      saveSettings();
      try {
        const webllm = await import(WEBLLM_URL);
        for (const id of models) await webllm.deleteModelAllInfoInCache(id, appConfig(webllm, 'cache'));
      } catch (_) { /* leftovers in the Cache API only waste space */ }
      addNote('ブラウザーの Cache Storage にモデルを保存できなかったので、保存先を OPFS に切り替えて読み込み直します。');
      return;
    }
    const storageHint = /Cache|Quota/i.test(message)
      ? ' ブラウザーの保存容量が足りない可能性があります。⚙設定で使わないモデルの保存データを削除してから、もう一度読み込んでください。'
      : '';
    addNote(`モデルを読み込めませんでした：${message}${storageHint}`, 'error');
  } finally {
    loading = false;
    updateUi();
    if (loadedModel) input.focus();
    if (retryWithOpfs) loadModel();
  }
}

function visibleText(text) {
  return text.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '').trim();
}

/**
 * One call to the model, in the browser or through the external provider. Image parts in messages go to the browser's
 * image model when useVisionModel is set. onText receives the reply so far while it streams. Returns { text, usage }.
 */
async function complete({ messages, maxTokens, temperature, onText, useVisionModel = false, grammar = false }) {
  if (isRemote()) {
    abortController = new AbortController();
    return getRemoteClient().chat({ messages, maxTokens, temperature, onText, signal: abortController.signal });
  }
  const model = useVisionModel ? VISION_MODEL.id : loadedModel;
  const request = {
    // Required once two models are loaded.
    model,
    messages: toOpenAiMessages(messages),
    temperature,
    max_tokens: maxTokens,
    ...(/^Qwen3/.test(model) ? { extra_body: { enable_thinking: false } } : {}),
    ...(grammar ? { response_format: { type: 'grammar', grammar: LOGO_GRAMMAR } } : {})
  };
  if (!onText) {
    const reply = await engine.chat.completions.create(request);
    return { text: reply.choices[0]?.message?.content ?? '', usage: null };
  }
  let text = '';
  let usage = null;
  const chunks = await engine.chat.completions.create({ ...request, stream: true, stream_options: { include_usage: true } });
  for await (const chunk of chunks) {
    text += chunk.choices[0]?.delta?.content ?? '';
    onText(text);
    if (chunk.usage) usage = { input: chunk.usage.prompt_tokens, output: chunk.usage.completion_tokens };
  }
  return { text, usage };
}

async function generate(messages, bubble, attempt) {
  // A thinking model may stay silent for a long time, so show that it is still working.
  const started = Date.now();
  let answering = false;
  const thinking = isRemote() && settings.remote[settings.provider].thinking !== 'none';
  const timer = thinking ? setInterval(() => {
    if (!answering) bubble.textContent = `考えています…（${Math.round((Date.now() - started) / 1000)}秒）`;
  }, 1000) : null;
  let result;
  try {
    result = await complete({
      messages,
      maxTokens: outputLimit(),
      // At a low temperature a retry tends to reproduce the same broken program, so loosen it a little each time.
      temperature: Math.min(1, settings.temperature + attempt * 0.3),
      grammar: settings.grammar && !isRemote(),
      onText: sofar => {
        answering = true;
        bubble.textContent = visibleText(sofar) || '…';
        scrollLog();
      }
    });
  } finally {
    clearInterval(timer);
    if (thinking && !answering) bubble.textContent = '（返事の本文がありませんでした）';
  }
  const { text, usage, truncated } = result;
  // Retrying would hit the same limit, so stop and say which setting to change.
  if (truncated && (text.match(/```/g)?.length ?? 0) < 2) {
    // Stopping short of the output limit means the server's context ran out first; a larger output limit cannot help then.
    if (usage && usage.output < outputLimit() * 0.98) {
      const server = settings.provider === 'local'
        ? 'サーバー側で文脈を長くするか（Ollama なら OLLAMA_CONTEXT_LENGTH=16384 などを付けて起動し、⚙設定の「文脈の長さ」も合わせる）、'
        : '';
      throw new Error(`考えている途中で、サーバーの文脈の長さ（入力 ${formatNumber(usage.input)} ＋ 出力 ${formatNumber(usage.output)} トークン）に達して止まりました。最大出力トークン数を増やしても直りません。${server}考える量を none にしてください。`);
    }
    throw new Error(`考えている途中で最大出力トークン数（${formatNumber(outputLimit())}）に達し、プログラムまで届きませんでした。⚙設定で最大出力トークン数を増やすか、考える量を減らしてください。`);
  }
  if (usage) {
    lastUsage = usage;
    tokenScale = usage.input / estimateMessages(messages);
  }
  return visibleText(text);
}

// ---------- Requests ----------

function extractCode(reply) {
  const fenced = [...reply.matchAll(/```[A-Za-z]*[ \t]*\n?([\s\S]*?)```/g)];
  let code = reply;
  if (fenced.length) code = fenced.at(-1)[1];
  else if (reply.includes('```')) code = reply.slice(reply.indexOf('```')).replace(/^```[A-Za-z]*/, '');
  return code.split('\n')
    .map(line => (/\blabel\s+"/i.test(line) ? line : line.replace(/;.*$/, '')).replace(/\s+$/, ''))
    .join('\n')
    .trim();
}

function isTextReply(reply) {
  return !reply.includes('```') && checkProgram(extractCode(reply)) !== null;
}

let translated = { key: '', program: '' };

function inEnglish(program) {
  const language = currentLanguage();
  if (language === 'English') return program;
  // The gauge asks on every keystroke, so remember the last translation.
  const key = `${language}\n${program}`;
  if (translated.key !== key) {
    let english = '';
    try {
      english = translateProgram(program, language, 'English') ?? '';
    } catch (_) { /* a program that cannot be read is not sent */ }
    translated = { key, program: english };
  }
  return translated.program;
}

function currentProgram() {
  if (!settings.includeCode) return '';
  const program = editor.value.trim();
  if (!program) return '';
  // In whole-program mode, skip resending what is already in the last reply (or left over from before "New chat").
  if (!isStepMode()) {
    if (history.length && program === history.at(-1).applied.trim()) return '';
    if (program === programAtNewSession) return '';
  }
  // The prompt teaches English commands, so Japanese or Spanish programs are translated first.
  return inEnglish(program);
}

function buildUserMessage(request) {
  const program = currentProgram();
  if (isStepMode()) {
    if (!program) return `依頼: ${request}\n（この指示分のコマンドだけを書いてください。画面を消去する cs は入れないでください。）`;
    return `ここまでのプログラム:\n\`\`\`logo\n${program}\n\`\`\`\n\n次に足す依頼: ${request}\n（ここまでのプログラムは繰り返さず、この依頼で末尾に足すコマンドだけを書いてください。）`;
  }
  if (!program) return request;
  return `現在のプログラム:\n\`\`\`logo\n${program}\n\`\`\`\n\n依頼: ${request}\n（今の絵を変える依頼なら現在のプログラムを直し、新しい絵の依頼なら新しく書いてください。）`;
}

function undoStep(entry) {
  if (generating || entry.undone || history.at(-1) !== entry || editor.value.trim() !== entry.applied.trim()) {
    refreshUndoButtons();
    addNote('そのあとにプログラムが変更されているため、この1歩だけは取り消せません。', 'warn');
    return;
  }
  let restored = entry.previousProgram;
  if (restored.trim() && currentLanguage() !== entry.previousLanguage) {
    try {
      restored = translateProgram(restored, entry.previousLanguage, currentLanguage()) ?? restored;
    } catch (_) { /* keep the original text if translation fails */ }
  }
  applyLocalProgram(restored);
  entry.undone = true;
  history.pop();
  if (restored.trim()) {
    interpreter.run({ clearFirst: true, fastForwardUntil: Infinity });
  } else {
    interpreter.clear();
  }
  addNote(`「${entry.marker}」を取り消して、直前の状態に戻しました。`);
  updateUi();
}

function onSuccess(request, code, mode) {
  if (mode === 'step') {
    const previousProgram = editor.value;
    const previousLanguage = currentLanguage();
    const stepNumber = nextStepNumber(previousProgram);
    const marker = formatStepComment(stepNumber, request);
    const applied = appendStepProgram(code, marker);
    const entry = { request, code, applied, mode: 'step', previousProgram, previousLanguage, marker, undone: false, undoButton: null };
    history.push(entry);
    stepEntries.push(entry);
    const runStep = () => interpreter.run({ clearFirst: true, fastForwardToLastComment: marker });
    const actions = [
      { label: 'ブロックで見る', onClick: () => selectView('blocks') },
      { label: 'コードで見る', onClick: () => selectView('text') },
      { label: 'この1歩を取り消す', onClick: () => undoStep(entry), bind: button => { entry.undoButton = button; } }
    ];
    if (settings.autoRun) {
      runStep();
      addNote(`✓ ${marker} を追記して実行しました。`);
    } else {
      actions.unshift({ label: '実行', onClick: runStep });
      addNote(`✓ ${marker} を追記しました。`);
    }
    addActions(actions);
    refreshUndoButtons();
    return applied;
  }
  const applied = applyProgram(code);
  history.push({ request, code, applied, mode: 'whole' });
  const actions = [
    { label: 'ブロックで見る', onClick: () => selectView('blocks') },
    { label: 'コードで見る', onClick: () => selectView('text') }
  ];
  if (settings.autoRun) {
    interpreter.run();
    addNote('✓ ブロックに変換して実行しました。');
  } else {
    actions.unshift({ label: '実行', onClick: () => interpreter.run() });
    addNote('✓ ブロックに変換しました。');
  }
  addActions(actions);
  refreshUndoButtons();
  return applied;
}

function penProblemNote(problem) {
  if (problem.kind === 'invisible') return `線がすべて背景（${problem.background}）と見分けにくい色（${problem.color}）なので、ほとんど見えません`;
  return problem.kind === 'nothing'
    ? 'ペンが上がったまま（pu）なので、線が1本も描かれません'
    : `ペンが上がったまま（pu）で${problem.moves}回続けて動いていて、その部分の線が描かれません`;
}

function penProblemFeedback(problem) {
  if (problem.kind === 'invisible') {
    return `Every line is drawn in color ${problem.color}, which is very hard to see on the background (color ${problem.background}). Use a darker pen color (setpc), such as 0 black, 1 blue, 2 green, 4 red or 13 purple.`;
  }
  return problem.kind === 'nothing'
    ? 'This program draws nothing: the pen is up (pu) every time the turtle moves. After moving to a starting point with pu, put pd before drawing.'
    : `Part of the picture is not drawn: the turtle moves ${problem.moves} times in a row with the pen up (pu), so that shape is invisible. After moving to the start of each part with pu, put pd before drawing it.`;
}

// ---------- Vision review ----------

function viewerName() {
  return isRemote() ? 'AI' : '画像モデル';
}

// Small browser models answer these in one line; external models may think first, so they get the usual output limit.
function shortReplyLimit() {
  return isRemote() ? outputLimit() : 120;
}

function addSnapshot(image) {
  const box = document.createElement('div');
  box.className = 'chat-vision';
  const img = document.createElement('img');
  img.src = image;
  img.alt = `${viewerName()}に見せた絵`;
  const text = document.createElement('p');
  text.textContent = `${viewerName()}が絵を確認しています…`;
  box.append(img, text);
  log.append(box);
  scrollLog();
  return text;
}

async function describeDrawing(image) {
  const { text } = await complete({
    useVisionModel: true,
    temperature: 0.2,
    maxTokens: shortReplyLimit(),
    messages: [
      { role: 'system', content: settings.visionPrompt },
      {
        role: 'user',
        content: [
          { type: 'image', url: image },
          { type: 'text', text: 'Describe the shapes in this line drawing.' }
        ]
      }
    ]
  });
  return visibleText(text);
}

// The code model reasons better in text than the small vision model, so it compares the description with the request.
async function judgeDrawing(request, description) {
  const { text } = await complete({
    temperature: 0,
    maxTokens: shortReplyLimit(),
    messages: [
      { role: 'system', content: 'You check whether a line drawing matches a drawing request, using a description of the drawing.' },
      {
        role: 'user',
        content: `Request: "${request}"\nDescription of the drawing: "${description}"\n` +
          'Does the drawing contain the main parts of what was requested? Reply with one line: "OK", or "FIX:" followed by at most three short, concrete things to add or change.'
      }
    ]
  });
  return visibleText(text);
}

function parseJudgement(text) {
  const line = text.split('\n').map(part => part.trim()).find(Boolean) ?? '';
  if (/^OK\b/i.test(line)) return { ok: true, problems: '' };
  return { ok: false, problems: line.replace(/^FIX:\s*/i, '') };
}

/** Shows the finished drawing to the vision model and, if it finds problems, lets the code model fix them once. */
async function reviewWithVision(request, code, base) {
  const status = addSnapshot(renderSnapshot(code));
  const description = await describeDrawing(status.previousElementSibling.src);
  if (interrupted) return;
  const seen = `見えたもの（${viewerName()}）：${description}`;
  status.textContent = `${seen}\n判定中…`;
  const verdict = parseJudgement(await judgeDrawing(request, description));
  if (interrupted) return;
  if (verdict.ok) {
    status.textContent = `${seen}\n判定：依頼どおりに見えます。`;
    return;
  }
  const problems = verdict.problems || 'It does not look like what was asked.';
  status.textContent = `${seen}\n判定：${problems}`;
  addNote('指摘をもとに、AIに1回だけ直してもらいます。');
  const messages = [
    ...base,
    { role: 'assistant', content: `\`\`\`logo\n${code}\n\`\`\`` },
    { role: 'user', content: `I looked at the drawing this program makes. It shows: ${description}\nProblems: ${problems}\nImprove the program to fix them. Reply with the complete program in one code block.` }
  ];
  const reply = await generate(messages, addMessage('assistant', '…'), 0);
  if (interrupted) return;
  const improved = extractCode(reply);
  const error = isTextReply(reply) ? 'プログラムがありませんでした。' : checkProgram(improved);
  const penProblem = error ? null : findPenUpProblem(improved);
  if (error || penProblem) {
    addNote(`直したコードに問題があったので、最初の絵のままにします（${error ?? penProblemNote(penProblem)}）。`, 'warn');
    return;
  }
  const applied = applyProgram(improved);
  history[history.length - 1] = { request, code: improved, applied };
  if (settings.autoRun) interpreter.run();
  addNote(settings.autoRun ? `✓ ${viewerName()}の指摘をもとに直して実行しました。` : `✓ ${viewerName()}の指摘をもとに直しました。`);
}

function onFailure(code, error) {
  addNote(`エラーが残りました：${error}`, 'error');
  addActions([{
    label: 'コードタブで直す',
    onClick: () => { editor.value = code; selectView('text'); }
  }]);
}

async function handleRequest(request) {
  const mode = settings.mode;
  generating = true;
  interrupted = false;
  updateUi();
  addMessage('user', request);
  // In step mode, make sure any existing editor code can be parsed before asking the model to append to it.
  let existingEnglish = '';
  if (mode === 'step' && editor.value.trim()) {
    try {
      const existing = editor.value.trim();
      existingEnglish = currentLanguage() === 'English'
        ? existing
        : (translateProgram(existing, currentLanguage(), 'English') ?? existing);
      const existingError = checkProgram(existingEnglish);
      if (existingError) throw new Error(existingError);
    } catch (error) {
      addNote(`今のプログラムにブロック変換できない箇所があるため追記できません：${error.message ?? error} コードタブで直すか、「コードを消去」してから試してください。`, 'error');
      generating = false;
      updateUi();
      return;
    }
  }
  // With no earlier program the model would "redraw" one of the samples in the system prompt, so answer here instead.
  if (!history.length && !currentProgram() && EARLIER_PICTURE.test(request)) {
    addMessage('assistant', 'この会話ではまだ何も描いていないので、前の絵が分かりません。描きたいものを教えてください。');
    generating = false;
    updateUi();
    return;
  }
  if (isRemote() && settings.provider !== 'local' && !notifiedProviders.has(settings.provider)) {
    notifiedProviders.add(settings.provider);
    addNote(`依頼文と今のプログラム${settings.useVision && mode === 'whole' ? '、描いた絵の画像' : ''}を ${PROVIDERS[settings.provider].shortLabel} の API に送ります。`);
  }
  fitHistory(request);
  const base = buildMessages(request);
  if (estimate(base) + outputLimit() > contextWindow()) {
    addNote(`依頼（と今のプログラム）に最大出力トークン数（${formatNumber(outputLimit())}）を足すと文脈の長さ（${formatNumber(contextWindow())}）を超えるため、AIに渡せません。依頼を短くするか、⚙設定で最大出力トークン数を減らしてください${settings.provider === 'local' ? '（サーバー側で文脈を長くできるなら、設定の「文脈の長さ」も合わせて増やせます）' : ''}。`, 'error');
    generating = false;
    updateUi();
    return;
  }
  let messages = base;
  try {
    for (let attempt = 0; attempt <= settings.maxRetries; attempt++) {
      const bubble = addMessage('assistant', '…');
      const reply = await generate(messages, bubble, attempt);
      if (interrupted) return;
      const textOnly = isTextReply(reply);
      const code = extractCode(reply);
      const noCommands = !textOnly && !hasCommands(code);
      const combinedEnglish = mode === 'step' && existingEnglish ? `${existingEnglish}\n${code}` : code;
      const error = textOnly
        ? 'AIの返事にプログラムがありませんでした。'
        : noCommands
          ? 'AIの返事に命令がありませんでした。'
          : checkProgram(combinedEnglish);
      const unwantedClear = !error && mode === 'step' && hasUnwantedClear(code, request);
      const rawPenProblem = error || unwantedClear ? null : findPenUpProblem(combinedEnglish);
      // In step mode, a short pen-up move such as "pu fd 50" is a legitimate single step.
      const penProblem = (mode === 'step' && rawPenProblem?.kind === 'nothing' && rawPenProblem.moves <= 3) ? null : rawPenProblem;
      if (!error && !unwantedClear && !penProblem) {
        onSuccess(request, code, mode);
        if (mode === 'whole' && visionReady()) await reviewWithVision(request, code, base);
        return;
      }
      if (attempt === settings.maxRetries) {
        if (textOnly || noCommands) {
          addNote(`エラーが残りました：${error}`, 'error');
        } else if (error) {
          onFailure(code, error);
        } else if (unwantedClear) {
          onFailure(code, '絵を消す命令（cs / clean）が入ったままになりました。');
        } else {
          // The program is valid, so show it anyway rather than throwing the work away.
          onSuccess(request, code, mode);
          addNote(`注意：${penProblemNote(penProblem)}`, 'warn');
          if (mode === 'whole' && visionReady()) await reviewWithVision(request, code, base);
        }
        return;
      }
      const note = error
        ? `エラー：${error}`
        : unwantedClear
          ? '絵を消す命令（cs / clean）が入っていました'
          : penProblemNote(penProblem);
      addNote(`${note} → AIに修正を頼みます（${attempt + 1}/${settings.maxRetries}）`, 'warn');
      const feedback = textOnly || noCommands
        ? 'Your reply has no executable commands. Write the LOGO commands for the request, in one code block.'
        : error
          ? `That program has an error: ${error}\nFix it. Use only the commands in the rules, and reply with ${mode === 'step' ? 'only the corrected commands to append' : 'the complete corrected program'} in one code block.`
          : unwantedClear
            ? 'Do not use cs or clean in step-by-step mode, because it erases the drawing made so far. Reply with only the new commands to append in one code block.'
            : `${penProblemFeedback(penProblem)}\nReply with ${mode === 'step' ? 'only the corrected commands to append' : 'the complete corrected program'} in one code block.`;
      messages = [
        ...base,
        { role: 'assistant', content: `\`\`\`logo\n${code}\n\`\`\`` },
        { role: 'user', content: feedback }
      ];
    }
  } catch (error) {
    if (!interrupted) {
      console.error(error);
      addNote(`生成中にエラーが起きました：${isRemote() ? describeError(error, settings.provider) : error.message ?? error}`, 'error');
    }
  } finally {
    generating = false;
    updateUi();
  }
}

function submit() {
  if (generating) {
    interrupted = true;
    if (isRemote()) abortController?.abort();
    else engine.interruptGenerate();
    addNote('生成を中止しました。');
    return;
  }
  const request = input.value.trim();
  if (!request) return;
  input.value = '';
  handleRequest(request);
}

// ---------- Init ----------

function init() {
  runPenCheckTests({ findPenUpProblem });
  runSnapshotTests({ renderSnapshot });
  runProviderTests({ toOpenAiMessages, toAnthropicContent, readEvents, apiRoot, describeError, ProviderError, claudeThinking });
  setupSettings();
  loadButton.addEventListener('click', loadModel);
  $('chat-form').addEventListener('submit', event => {
    event.preventDefault();
    submit();
  });
  input.addEventListener('input', updateUi);
  $('chat-new').addEventListener('click', startNewSession);
  $('chat-mode-step').addEventListener('click', () => setMode('step'));
  $('chat-mode-whole').addEventListener('click', () => setMode('whole'));
  const syncWithEditor = () => {
    refreshUndoButtons();
    updateGauge();
  };
  // The program can change in the other tabs or toolbar, so refresh the estimate and undo buttons.
  editor.addEventListener('input', syncWithEditor);
  $('tab-chat').addEventListener('click', syncWithEditor);
  $('logo-clear-code').addEventListener('click', () => setTimeout(syncWithEditor, 0));
  $('logo-examples').addEventListener('change', () => setTimeout(syncWithEditor, 0));
  $('logo-languages').addEventListener('change', () => setTimeout(syncWithEditor, 0));
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      // While a reply is being written, Enter must not stop it by accident; Esc does that.
      if (!generating && !sendButton.disabled) submit();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && generating && !dialog.open && !event.isComposing) {
      event.preventDefault();
      submit();
    }
  });
  showSuggestions();
  if (!navigator.gpu && !isRemote()) {
    addNote('このブラウザーはWebGPUに対応していないため、ブラウザー内のモデルは使えません。Chrome または Edge の最新版で開くか、⚙設定で外部のモデル（ローカルサーバーやAPI）に切り替えてください。', 'error');
  }
  updateUi();
}

init();
