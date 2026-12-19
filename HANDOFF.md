# HANDOFF（内部向け）

vibe-tg : Vibe Turtle Graphics の実装メモです。次に作業する人（人間・AI どちらも）が、コードを読む前に全体像と落とし穴をつかめるように書いています。利用者向けの説明は [README.md](README.md)、出典とライセンスは [UPSTREAM.md](UPSTREAM.md) を見てください。

最終更新: 2026-10-15

## 現状

- 公開先: https://qramo.github.io/vibe-tg/ （GitHub Pages。`main` の `/(root)` を配信。ビルド工程なし）
- `main` にプッシュすると数十秒で公開サイトに反映されます。
- 編集欄は「Chat｜ブロック｜コード」の3タブです。
  - Chat: LLM が LOGO を生成します。モデルはブラウザー内（WebLLM）か、外部（ローカルサーバー・Claude・OpenAI・Gemini、`js/providers.js`）を ⚙設定の「接続先」で選びます。
  - ブロック: Scratch Blocks によるドラッグ＆ドロップ編集です。
  - コード: LOGO テキストを直接編集します。
- Scratch Blocks は `vendor/scratch-blocks/` に同梱しています（npm の integrity と jsDelivr の配信ファイルの一致を確認済み。手順は同フォルダーの README）。WebLLM（約6MB）は jsDelivr から固定バージョンで読み込み、モデルの重みと wasm は Hugging Face と GitHub から Web Worker が取得します。
- **セキュリティ（2026-10-14 のレビュー対応）**:
  - `index.html` に meta の Content-Security-Policy を入れました（GitHub Pages はヘッダーを付けられないため）。スクリプトは自サイトと jsDelivr だけ、style は `unsafe-inline`（Blockly が style 要素を挿入するため）、img は `data:`/`blob:` も許可、Worker は自サイトだけです。
  - `connect-src` には、外部モデル用に `http://localhost:*`・`http://127.0.0.1:*`・`https://api.anthropic.com`・`https://api.openai.com`・`https://generativelanguage.googleapis.com` だけを足しています（固定リスト。`https:` 全体は許可しない）。ほかの OpenAI 互換サービスを使うには、ここへの追加が必要です。
  - meta の CSP は Web Worker には効きません（Worker は自分のレスポンスヘッダーの方針に従う）。そのため、Worker 内のモデル取得（huggingface.co、raw.githubusercontent.com）は制限されません。
  - インラインの `onclick` はやめ、`site.js` で登録しています。CSP を緩めずに済ませるためです。新しいボタンを足すときも同じようにしてください。
  - iframe に埋め込まれたら、アプリを隠して「新しいタブで開く」だけを出します（`site.js`）。meta の CSP では `frame-ancestors` が効かないので、この形にしています。
  - `eval`・`innerHTML`・`new Function` は使っていません。動的な表示はすべて `textContent` です。
  - 実行は10万ステップで止まります（`Parser.maxSteps`、エラー `STEP_LIMIT_EXCEEDED`）。

## ファイル構成と責務

| ファイル | 役割 |
|---|---|
| `index.html` | 画面構成。タブ、各パネル、Chat 設定ダイアログ |
| `css/logo.css` | 全スタイル。上部の操作列と作業領域は同じ2列グリッド（左＝エディタ可変、右＝実行画面 `--stage-width` 固定）。描画枠と編集欄の高さは `--work-height`。1100px / 850px / 600px でレスポンシブ切り替え |
| `js/logo.js` | 上流由来の LOGO インタプリタ（Tokenizer / Parser / Turtle / Interpreter）。グローバルに `interpreter` を作る |
| `js/logo.i18n.js` | 上流由来の英語・スペイン語に、日本語を追加。コマンド別名、エラー文、サンプル |
| `js/site.js` | 日本語 UI の補助。初期コード、⌘/Ctrl+Enter（コードタブ） |
| `js/blocks.js` | ES module。ブロック定義、ブロック⇔テキスト変換、3タブの切り替え、Chat 向け API |
| `js/chat.js` | ES module。Chat UI、設定、WebLLM の読み込みと生成、検証・再試行 |
| `js/llm-worker.js` | WebLLM を Web Worker で動かすハンドラー |
| `js/webllm.js` | WebLLM の CDN URL（ページと Worker で共有） |
| `js/providers.js` | ES module。外部モデルの接続先（ローカルサーバー、Claude、OpenAI、Gemini）の定義と、それぞれの API 呼び出し |
| `js/snapshot.js` | ES module。プログラムの完成した絵を、画面外でアニメーションなしに描き、3:4 の JPEG にする（画像モデル用） |
| `js/pencheck.js` | ES module。AI が書いたプログラムを描画せずに試し実行し、ペンを上げたまま図形を描こうとしていないか調べる |
| `vendor/scratch-blocks/` | 同梱の Scratch Blocks 2.1.19（`main.js` と `media/`、Apache 2.0） |
| `test/tokenizertests.js` `test/parsertests.js` | 上流由来のテスト（Parser 側は境界ケースを追加）。`Interpreter` の生成時に自動実行され、結果は console に出る |
| `test/turtletests.js` | 色番号の範囲などタートル描画のテスト。`Interpreter` の生成時に自動実行 |
| `test/blocktests.js` | ES module。ブロック変換の受理／拒否と、全サンプルの往復変換テスト。ブロックエディターの読み込み後に `blocks.js` から自動実行 |
| `test/snapshottests.js` | ES module。`snapshot.js` のテスト。`chat.js` の初期化時に自動実行 |
| `test/penchecktests.js` | ES module。`pencheck.js` のテスト。`chat.js` の初期化時に自動実行 |
| `test/providertests.js` | ES module。`providers.js` のメッセージ変換・SSE 読み取り・エラー文のテスト。`chat.js` の初期化時に自動実行 |

読み込み順: classic script（`test/*`、`logo.i18n.js`、`logo.js`、`site.js`）→ module（`blocks.js`、`chat.js`）。

module からは、classic script のトップレベル宣言（`interpreter`、`Tokenizer`、`Parser`、`i18n`）をグローバルとしてそのまま参照しています。

## データの流れ（重要）

**`textarea#logo-editor` の値が唯一の実行ソース**です。インタプリタは常にここを読みます（`interpreter.run()`）。

- **ブロック → テキスト**: ワークスペースが変わるたびに `generateCode()` で LOGO を生成し、textarea に書き込みます。生成されるコマンドは、言語欄で選んだ言語の短い別名（`fd` / `av` など）です。
- **テキスト → ブロック**: ブロックタブへ切り替えるとき、textarea が最後の同期内容（`lastSyncedText`）と違えば `textToWorkspaceState()` で変換します。
  - 変換できない場合は `ConversionError`（日本語メッセージ）を出し、タブを切り替えません。
- **サンプル選択・言語切替・「画面を消去」**: いずれも `interpreter.setEditor()` を通ります。`blocks.js` がこれをフックし、ブロック表示中ならブロックも作り直します。
- **Chat**: 次の順で処理します。
  1. 生成した英語 LOGO を `checkProgram()` で検証する。
  2. 通れば `applyProgram()` で、英語 Tokenizer でブロック化してから現在の言語でコードを再生成し、textarea とブロックに反映する。
  3. 自動実行がオンなら `interpreter.run()` を呼ぶ。

ブロックの実行意味論は Scratch と同じで、**「旗が押されたとき」の下につながったスタックだけ**がメインのコードになります。

- 定義ブロック（`to … end`）は位置に関係なく、生成コードの先頭にまとめて出力します。
- どちらにもつながっていない迷子ブロックは無視します。

## この LOGO 方言の制約（LLM プロンプトにも反映済み）

- 数値は 0 以上の整数のみ（Tokenizer が `.` と単項の `-` を扱えない）。
- 変数は定義の引数（`:name`）だけです。`make`、`repcount`、`setxy`、`arc` はありません。
  - 定義の外で `:x` を使うと、インタプリタは TypeError で止まります。変換器（`textToWorkspaceState`）はこれを事前にエラーにします。
- `;` から行末まではコメントです（`Tokenizer.tokenTypes.COMMENT`）。`Parser` は実行時にコメントを除外し、ブロックエディターでは `logo_comment`（「メモ」ブロック）と 1対1 で往復変換します。`label "TEXT` の中の `;` は文字列のままです。
- `label "TEXT` と `;` コメントは行末までがテキストです。そのため、ブロック → テキスト生成ではこれらを含む `repeat`/`if` を複数行で出力します。
- 実行速度は 10 ステップ/秒です（`parser.fps`）。

## 上流コードへの変更（`js/logo.js`）

- 式で括弧 `( )` を使えるようにした。ブロックの入れ子の計算を表すために必要。
- 偽の `IF` を読み飛ばすとき、入れ子の `[ ]` を数えるようにした（上流のバグ修正）。
- `parse()` の先頭で前回の `setInterval` を止めるようにした。実行中に再実行すると2つのループが同時に走る上流のバグの修正。
- 色番号は小数を切り捨て、0〜15 の外なら黒にする（以前は 16 や 3.5 で TypeError になり停止）。
- 実行前に `[` と `]` の対応を調べ、閉じていなければ `CODEBLOCK_EXPECTED_CLOSING_BRACKET` エラーにする（以前は黙って成功扱い）。
  - 実行終了時のブロックスタックでは判定しないこと。定義内の `stop` で抜けた `if`/`repeat` の記録が残るケースがあったため。
- 定義の外の `stop` は、プログラム全体を止める（以前は「END がない」という見当違いのエラー）。ブロックの表示は「止める」。
- 定義を呼んだ時点のブロックスタックの深さを記録し、`end` でそこまで戻す。以前は `if … [stop]` で抜けると、呼び出し側の `repeat` が1回で終わっていた。
- 定義の外の単独の `end` は無視する（以前は TypeError）。
- 日本語のコマンドに対応した（`i18n.Japanese`）。
  - `Tokenizer.isLetter` がひらがな・カタカナ（長音符を含む）・漢字も文字として扱う。そのため、定義名・変数名にも日本語が使える。
- 名前の中の数字：変数名は1文字目以外に数字を使える（`:r1`）。定義名は英字で始まる場合だけ数字を使える（`square2`）。日本語で始まる単語は数字で区切る（`まえ100` → `まえ` と `100`）。そのため、英語の `fd100` は1つの名前になる（UCBLogo と同じ）。
  - `tokenize()` の最初に NFKC 正規化をかけ、日本語入力で混ざる全角の数字・`［］`・`：`・全角スペースを半角に揃える。
  - 別名の最後の要素が、ブロックや AI のコードから生成するときの表記になる（日本語はひらがな）。
  - 日本語サンプル8つは英語版と同じ描画イベント列になることを確認済み。
- 言語を切り替えたとき、新しい言語の保存済みプログラムがなければ、元の言語のプログラムを新しい言語に翻訳して引き継ぐ（`blocks.js`。上流は空にしていた）。
- 「画面を消去」（`Interpreter.clear()`）は絵とペンの状態だけを戻し、エディタは消さない。エディタを消すのは新しい `clearCode()`（「コードを消去」ボタン。中身があれば `site.js` で確認ダイアログを出す）。上流の `clear()` はエディタも消していた。言語切り替え時の `clear()` → `setEditor(保存済みの最後の実行)` の流れはそのまま動く。
- 「実行」と「画面を消去」のたびに、ペンを初期状態に戻す（`Turtle.resetPen()`：ペンを下ろす、色は黒、太さ1、文字の大きさ既定、タートル表示）。以前は前回の `pu` や色が持ち越され、`pu` で終わるプログラムの次の実行で線が描かれなかった。描いた絵と背景色は残る。
- `;` コメント対応：`Tokenizer` が `COMMENT` トークンを出し、`Parser.initializeParsing()` で実行対象から除外する（ステップ数も消費しない）。
- ステップ追記用の早送り実行：`Parser.parse(tokens, fastForwardUntil)` と `Interpreter.run({ clearFirst, fastForwardUntil, fastForwardToLastComment })` を追加。追記時は画面を初期化したあと直前のコメント位置まで同期実行で一気に再現し、今回足した手順だけを通常速度でアニメーションする。早送り中は `wait` の待機をスキップする。

## テスト

ページを開くと全テストが自動で実行され、結果が console に `TEST PASSED/FAILED` で出ます（計175件、全件合格）。各 `run…Tests` は全件合格なら `true` を返します。

| 種類 | 件数 | 手動で実行するとき（console） |
|---|---|---|
| Tokenizer | 35 | `runTokenizerTests(i18n)` |
| Parser | 32 | `runParserTests(Tokenizer, Parser, i18n)` |
| Turtle | 9 | `runTurtleTests(Turtle)` |
| ブロック変換 | 55 | `(await import('./test/blocktests.js')).runBlockTests(await import('./js/blocks.js'))` |
| ペン判定 | 25 | `(await import('./test/penchecktests.js')).runPenCheckTests(await import('./js/pencheck.js'))` |
| 撮影 | 4 | `await (await import('./test/snapshottests.js')).runSnapshotTests(await import('./js/snapshot.js'))` |
| 外部モデル | 15 | `await (await import('./test/providertests.js')).runProviderTests(await import('./js/providers.js'))` |

- Parser テストの補助は、期待したイベントと**件数まで一致**することを確かめます。また、アプリと同じくエラーが出たら実行を止めます。
  - 以前は件数を比べておらず、エラー後に余計な描画をしても合格していました。
- 上流のテスト補助は、失敗すると例外を投げます。`Interpreter` の生成中に投げると `interpreter` が作られず、アプリ全体が動かなくなります。テストを変えたら、ページが正常に開くことも確認してください。
- 往復変換テストは、画面に出していないワークスペース（`roundTripProgram`）で行います。ユーザーのブロックには影響しません。

## Scratch Blocks（`scratch-blocks@2.1.19`、`vendor/` に同梱）の落とし穴

Scratch Blocks 2.x は Blockly 12 を同梱した単一の ESM（`dist/main.mjs`）で、外部依存はありません。次の点はハマりどころです。

- **テーマは自前で渡す必要がある**: Scratch GUI 側がテーマを定義する前提のため、渡さないと `Invalid colour: "undefined"` で inject に失敗します。`createTheme()` で Scratch 3 の配色を定義しています。
  - Blockly の Classic テーマを `base` にすると、色相だけのスタイルが混ざって同じエラーになります。base は指定しないでください。
- **ツールボックスの再描画**: `workspace.updateToolbox()` だけではフライアウトが更新されません。Scratch 版の `toolbox.forceRerender()` が必要です（`refreshSelection()` は no-op）。
- **フライアウトのブロック再利用を無効化**: 有効だと、型が同じなら古いブロックがフィールド値ごと流用され、引数ブロックの名前が古いままになります（`setRecyclingEnabled(false)`）。
- **フライアウトは幅 250px・倍率 0.675 で固定**: スマホでは作業領域が消えるので、600px 以下ではインスタンスの `getWidth` / `getFlyoutScale` を上書きしています（`fitFlyoutToNarrowScreen`）。
- **Blockly のイベント配信は `requestAnimationFrame` 経由**: タブが非表示だと配信されず、ブロック → テキストの同期が止まったように見えます。
  - 実ブラウザーでは問題になりません。自動テスト（非表示のヘッドレスペインなど）では `window.requestAnimationFrame = cb => setTimeout(cb, 16)` で差し替えると動きます。
- **読み込み中のイベント**: ワークスペースへの読み込みは `Events.disable()` 中に行い、終わったら `clearUndo()` しています。`isLoading` フラグで変更リスナーを抑止しています。
- **定義と呼び出しの同期**: 呼び出しブロックの引数構成は `extraState`（`{name, params}`）で保持しています。
  - 変更イベントのたびに `syncProcedureCalls()` で定義に合わせます。
  - 定義名を変えたときは、`BLOCK_CHANGE` イベントから呼び出し側の名前も変えます。
- **非表示中の `scrollToStart()` は効かない**: Blockly が寸法を測れないため、表示してから呼びます。
- **日本語ロケールで既定の右クリックメニューが落ちる**: `ScratchMsgs.setLocale('ja')` には `COLLAPSE_BLOCK` / `EXPAND_BLOCK` / `COLLAPSE_ALL` / `EXPAND_ALL` が定義されていないため、既定の `blockCollapseExpand`・`collapseWorkspace`・`expandWorkspace` が `undefined` を返して `showContextMenu()` が `TypeError` で落ちます。`setupContextMenu()` でこれらを外し、日本語の分割・外す・複製（単体／ここから下）・削除（単体／ここから下）を登録しています。複製は `SB.serialization.blocks.append(state, ws, { recordUndo: true })` で Undo に対応させています。
- **ホイール操作**: `move: { scrollbars: true, drag: true, wheel: true }` と `zoom: { controls: true, wheel: true, pinch: true }` を両方指定することで、通常のホイール／トラックパッドはスクロール、`Ctrl`/`⌘`＋ホイールとピンチはズームになります。
- **商標**: Scratch の名称・ロゴは Scratch Foundation の商標です。UI では「ブロック」とだけ表記し、「Scratch」を宣伝的に使わないこと。

## AI Chat（WebLLM `@mlc-ai/web-llm@0.2.85`）

- WebGPU 必須（Chrome / Edge 推奨）。
- モデルの保存先は設定 `cacheBackend`（既定は WebLLM の Cache API）。
  - Claude の検証用ブラウザーでは、Qwen3.5 系の重みの保存が Cache API で途中失敗しました（`Failed to execute 'add' on 'Cache'`。同じ位置で毎回起き、容量を空けても同じ。HTTP ヘッダーにも差はなかった）。
  - そのため、Cache 系のエラーで読み込みに失敗したら、自動で `opfs`（Origin Private File System）に切り替えて保存し、読み込み直します。切り替えは設定に保存されます。
  - 保存済み判定と削除も、同じ保存先に対して行います。`navigator.gpu` がなければ Chat は無効表示になります。
- モデルは「モデルを読み込む」を押したときだけ取得します。
  - 初回は HF からダウンロードし（4B で約2.2GB、M 系 Mac で約4分）、ブラウザーの Cache Storage に保存します。
  - 2回目以降の読み込みは数秒です。
- 選べるモデルは10種類です。9B（Qwen3.5 9B）が1つ、残りは 4B 以下です。一覧と VRAM 目安は `chat.js` の `MODELS` にあります。文脈長はどれも 4096 トークンです。
  - 設定画面のモデル選びは、ラジオボタンの一覧です（`select` の選択肢は太字にできないため）。
  - `recommendedFor` を持つ3つが、メモリ別のおすすめです。太字・バッジ付きで先頭に並びます。
    - メモリ8GB → Qwen3.5 2B（小型で最新世代）
    - 16GB → Qwen3 4B（4B級で軽く、検証済み・既定）
    - 24GB〜 → Qwen3.5 9B（最新・最大。VRAM 約6.4GB、ダウンロード約5.1GB、文脈長 4096）
  - 設定ダイアログの保存は、画面にない設定（`cacheBackend` など）を残すために `{ ...settings, … }` で上書きする。以前は保存のたびに保存先が既定に戻っていた。
- Worker（`llm-worker.js`）は WebLLM を動的 import するので、読み込み完了前に届いたメッセージをバッファしています。
  - トップレベル await で書くと、最初の `reload` メッセージを取りこぼす恐れがあります。
- Qwen3 / Qwen3.5 は `extra_body.enable_thinking = false` で思考モードを切っています。出力に `<think>` が混ざっても表示前に除去します。
- 生成の流れ（`handleRequest`）:
  1. システムプロンプト ＋ 依頼を送る。設定がオンで言語が英語なら、現在のプログラムも添える。
  2. 返答から最後のコードブロックを抜き出し、`;` コメントを除去する。
  3. `checkProgram()` で検証する。通ったら `findPenUpProblem()`（`js/pencheck.js`）で描画せずに試し実行し、ペンの上げ忘れを調べる。
     - 判定：線が1本も描かれない（`nothing`）、またはペンを上げたまま4回以上続けて動く（`shape`。移動は普通3回以内なので）。`label` は上げたままでも描かれるので区切りとして扱う。
     - 実行時エラーや2万ステップを超えるものは判定しない（本番の実行に任せる）。Parser の `raiseEvent` をインスタンスで差し替えて、本物のキャンバスには描かせない。
     - 再試行しても直らなければ、正しい構文のプログラムなのでそのまま実行し、注意を表示する。
  4. 失敗したら「直前のコード＋エラー文」を返して再試行する（既定2回）。同じ誤りの繰り返しを避けるため、再試行ごとに温度を +0.3 する。
  5. 会話履歴は、成功したやり取りだけを `{request, code, applied}` で保持し、毎回「システム＋過去の依頼とコード＋今回の依頼」を送る。
     - 送るのは直近2往復まで（`MAX_HISTORY_EXCHANGES`）。小型モデルは古いコードに引きずられるため。それとは別に、文脈長に収まらなければさらに古いものを外す。
     - 「現在のプログラム」は、言語欄が日本語・スペイン語でも、ブロック経由で英語に変換して渡す（`translateProgram`。読めないプログラムは渡さない）。以前は英語以外だと黙って渡していなかった。
     - 依頼と今のプログラムだけで文脈長を超える場合は、AI を呼ばずにエラーを表示する。
     - 失敗した試行や説明文は履歴に入れない。小型モデルが過去の失敗を真似るため。
     - 「現在のプログラム」は、エディタの内容が直前の AI 出力（`applied`）と違うとき、つまり人が手で直したときだけ添える（二重送信を避ける）。
     - 送信前に `fitHistory()` で「推定入力＋最大出力＋再試行の余白 350」が 4096 を超えないよう、古いやり取りから外す。
     - 「新しい会話」ボタンで履歴と表示を消す。エディタのプログラムは残すが、その時点の内容（`programAtNewSession`）は、手で直されるまで AI に渡さない（前の絵を覚えているように見えるのを防ぐ）。履歴はメモリーにだけ持ち、再読み込みで消える。
- **画像モデルによる見直し（設定「描いた絵のスクリーンショットを画像モデルに見せて…」、既定 OFF）**:
  - オンのときは、コード用モデルと Phi-3.5-vision（`VISION_MODEL`。WebLLM 0.2.85 で唯一の画像対応モデル。VRAM 約4GB、ダウンロード約2.8GB）を、1つのエンジンにまとめて読み込みます（`reload([code, vision])`）。
    - 2つ以上読み込んだときは、リクエストに `model` が必須になるので、コード用の生成でも常に指定しています。
  - 流れ（`reviewWithVision`）:
    1. コードが検査を通る（またはペン注意つきで採用される）。
    2. `renderSnapshot()` で完成図を撮る。
    3. 画像モデル（`describeDrawing`）に、**依頼を伝えずに**、何が描かれているかだけを説明させる。
    4. コード用モデル（`judgeDrawing`）に「依頼」と「説明」を渡し、`OK` か `FIX: 足すもの・直すもの` で判定させる。
    5. `OK` 以外なら、説明と指摘を添えて、コード用モデルに1回だけ直させる。
    6. 直したコードが検査を通れば差し替えて実行し、履歴の最後も差し替える。
  - 役割を分けた理由：画像モデルに依頼文を見せると、白っぽい四角1つにも「家 (house)」と依頼をなぞって合格にした。依頼を見せずに説明だけさせ、文章の推論が得意なコード用モデルに判定させると、「長方形と三角形 → 屋根を上に、ドアか窓を足して」のように、まともな指摘になった。
  - 画像サイズの制約：WebLLM は Phi-3.5-vision の画像を、縦横比に応じて最大16枚の 336px タイルに分けます。正方形だと16枚・約2,509トークンになり、モデルの prefill チャンク（2,048、ライブラリに組み込み済み）を超えて `PrefillChunkSizeSmallerThanImageError` になります。3:4 の縦長だと12枚・約1,933トークンで収まるので、`snapshot.js` は正方形の絵の上下に背景色を足して 336×448 にしています。
  - 画像モデルへの指示は、⚙設定で編集できるシステムプロンプト（`settings.visionPrompt`、既定は `DEFAULT_VISION_PROMPT`）です。
    - 「turtle」という語はわざと入れていません。「turtle graphics の絵」と伝えると、丸1つの絵を「ウミガメの頭とヒレ」と説明したためです。
  - `snapshot.js` は、描かれた範囲（背景色と違う画素の範囲）を切り出し、余白15%を付けて拡大してから渡します。最小は120px 四方です。`fd 5` の小さな丸が、336px の画像では点のようになり、画像モデルが誤解していたためです。
  - `navigator.storage.persist()` で保存データの保持を頼んでいます。検証用ブラウザーでは保存容量の上限に達して、OPFS のモデルが消され、何度も取り直しになりました。
  - 判定の質：Phi-3.5-vision は判定が甘く、描かれていないもの（煙突など）を説明することがあります。ラベルの文字（"HOUSE" など）を読んで合格にしたため、「文字は無視」「まず説明」と聞き方を工夫しています。見本の星を「五芒星」と正しく見抜き、指摘から直させるところまでは確認済みです。
- **Chat の2つのモード（`settings.mode`: `'step'` 既定 / `'whole'`）**:
  - `少しずつ足す`（`'step'`、既定）：`STEP_MODE_ADDENDUM` をシステムプロンプト末尾に足し、今回の指示分のコマンドだけを出力させる。今のプログラム末尾に `; チャットN: <依頼文>` のコメント付きで追記し（`appendStepProgram`）、直前までを早送りしてから今回分だけアニメーション実行する。`cs`/`clean` が意図せず混ざった場合は再試行で除き、ペン上げ移動3回以下の単発ステップはペン判定で弾かない。画像見直しはスキップ。各ステップには「この1歩を取り消す」ボタンを付け、直前のコード・キャンバスに即戻せる。
  - `まとめて作る`（`'whole'`）：従来どおり依頼に合わせてプログラム全体を生成する。
  - モード切替に合わせて入力欄のプレースホルダーと初期文例チップも切り替わる。
- **文脈ゲージ**: 内訳は「指示文・履歴・依頼と今のプログラム・出力用の枠」です。
  - 推定は文字数ベースで、ASCII は 3.5 文字＝1トークン、それ以外は 1 文字＝1トークン、1メッセージあたり +8 として計算します。
  - 生成のたびに、WebLLM が返す実際の `usage.prompt_tokens`（`stream_options.include_usage`）との比で倍率 `tokenScale` を補正します。補正後は実測とおおむね数%以内で一致しました。
  - ゲージにマウスを乗せると、内訳と前回の実測値を表示します。
- **文法制約モード（設定で ON/OFF、既定 OFF）**: WebLLM の `response_format: {type: "grammar"}`（XGrammar の EBNF）で、変換器が受け付ける構文に出力を縛ります。
  - 文法は「説明1行（80文字まで）→ ```logo → プログラム → ```」の形です。
  - 最初はプログラムだけを強制していましたが、モデルが説明文を書こうとして `atches` のような断片を命令として出力したため、この形にしました。
  - 説明行の長さを制限しないと、謝罪文を延々と繰り返す暴走が起きました。
- 設定（モデル、温度、再試行回数、最大トークン、文法制約、現プログラム同梱、自動実行、システムプロンプト）は ⚙設定ダイアログから変えられ、localStorage に保存されます。
  - システムプロンプトが既定のままなら `null` として保存し、既定を変えたときに自動で新しい既定が使われるようにしています。
  - 以前の版で既定文がそのまま保存されていた場合に備え、過去の既定文のハッシュを `RETIRED_DEFAULT_PROMPTS` に並べ、一致したら既定扱いにします。**既定のシステムプロンプトを変えたら、変更前の文のハッシュ（`promptHash()`、FNV-1a）をここに追加すること。**
- **見本と「さっきの絵」**: システムプロンプトの見本（星・木）は「参考用で会話の一部ではない」と明記しています。
  - 依頼と返答の形で書くと、小型モデルは見本を過去の会話と取り違えます。新しい会話で「さっきの絵を描いて」と頼むと、見本の星を描いていました。
  - 前のプログラムが何もない状態で、前の絵を指す依頼（`EARLIER_PICTURE` の正規表現：さっき、前回、もう一度など）が来たら、AI を呼ばずに「まだ何も描いていない」と答えます。
  - 「前の」単独は「前の足」などと区別できないので含めていません。
  - プロンプトで「前の絵がなければコードなしで答えてよい」と教える方式も試しました。しかし 2B モデルが普通の依頼にもコードなしで答えるようになったため、採用していません。AI の返事にコードがなければ、常に頼み直させます。

## 外部モデル（`js/providers.js`）

⚙設定の「接続先」で、ブラウザー内（WebLLM）と外部モデルを切り替えます。`settings.provider` が `'browser'` なら WebLLM、`PROVIDERS` のキー（`local` / `anthropic` / `openai` / `gemini`）ならその API を呼びます。

- **共通の呼び出し口**: `chat.js` の `complete({ messages, maxTokens, temperature, onText, useVisionModel, grammar })` です。生成・絵の説明・判定のすべてがここを通り、WebLLM か外部クライアントに振り分けます。
  - メッセージは `{ role, content }` で、`content` は文字列か `[{ type: 'text', text }, { type: 'image', url: データURL }]`。各 API の形への変換は `providers.js` が行います。
  - `usage` は `{ input, output }` にそろえ、文脈ゲージの補正（`tokenScale`）に使います。
- **ローカルサーバー・OpenAI・Gemini** は、どれも OpenAI 互換の `/chat/completions` を `fetch` で呼び、SSE を `readEvents()` で読みます。Gemini は OpenAI 互換エンドポイント（`/v1beta/openai`）を使います。
  - OpenAI は推論モデルが `temperature` の既定値以外を受け付けず、出力上限が `max_completion_tokens` なので、`sendsTemperature: false` と `maxTokensField` で切り替えています。
  - 「考える量」は `reasoning_effort`（none / low / medium / high）として送り、「サービスの既定」なら送りません。推論しない OpenAI のモデル（gpt-4.1 など）は `reasoning_effort` を付けると 400 になるためです。
  - ローカルの既定は none です。Ollama の Qwen3 は、これがないと出力枠 2048 をすべて思考に使い、本文が空になりました。考えないモデルは無視し、gpt-oss は none を無視して考え続けます。
  - CORS は 2026-10-14 に確認済み：api.openai.com と Gemini は `Origin: https://qramo.github.io` を許可。Gemini の preflight は、`Authorization` と `Content-Type` 以外のヘッダーを含めると 403 になります。
- **Claude** は公式 SDK（`@anthropic-ai/sdk@0.129.0`、jsDelivr の `+esm`）を `dangerouslyAllowBrowser: true` で使います。SDK が `anthropic-dangerous-direct-browser-access: true` を付けます。
  - 現行の Claude は `temperature` を送ると 400 になるので送りません。
  - 「考える量」（既定 low）は `claudeThinking()` で変換します。low / medium / high は `output_config.effort` です。none は、Haiku 5.5 なら `thinking: {type: 'disabled'}`、Sonnet 5.5 なら `{type: 'between_tools'}`（Sonnet 5.5 は disabled が 400）、Opus 5.5 は思考を切れないので effort low にします。
  - 返答の本文は `text_delta` だけを使います（思考は表示しない）。`stop_reason: 'refusal'` はエラーとして表示します。
  - SDK クライアントは作成時の `fetch` を使い続けます。テストで `fetch` を差し替えるときは、モデル名を変えるなどしてクライアントを作り直させてください（`remoteClientKey`）。
- **接続先ごとの値**（`PROVIDERS`）: 文脈の上限（ローカル 8192、Claude 200,000、OpenAI・Gemini 128,000）、送る履歴（ローカル 3往復、クラウド 4往復）、最大出力トークンの既定（ローカル 2048、クラウド 8000。思考も出力枠を使うため）、考える量の選択肢と既定。
  - ローカルの文脈の長さは設定で変えられます（`settings.remote.local.contextWindow`）。サーバーの設定と合わせる必要があり、Ollama は超えたプロンプトの**先頭（システムプロンプト）を黙って切ります**。
  - 考える量を上げると思考で出力枠を使い切ることがあります。返答が `finish_reason: length` / `stop_reason: max_tokens` で終わり、コードブロックが閉じていなければ、再試行せずに「最大出力トークン数を増やすか、考える量を減らす」よう表示します（`truncated`）。
  - 本文が届くまでの間は、吹き出しに「考えています…（N秒）」と経過時間を出します。
  - 確認：Ollama の qwen3:8b で high・出力 2048 だと上限で止まり（約56秒）、出力 6000 にすると屋根付きの家を描きました（none では四角だけだった）。
  - **Ollama の Qwen3 系は考える量の段階を区別しません**（2026-10-15 計測、「家を描いて」、システムプロンプト込みで入力約850トークン）。`reasoning_effort` は正しく届いていますが、none 以外はただ「考える」になります。
    - qwen3:8b：none 128、low 5,341、medium 6,297、high 6,523、指定なし 4,606 トークン（出力の合計）。
    - qwen3.6:35b：none 108、low 7,335（サーバーの文脈 8192 に達して `finish_reason: length`）、high 6,281。
  - サーバーの文脈で止まった場合（出力トークンが最大出力に届いていないのに `length`）は、「最大出力を増やしても直らない。サーバーの文脈を長くするか none に」と表示します。最大出力で止まった場合とは文言を分けています。
  - Ollama の OpenAI 互換 API では、リクエストで文脈の長さ（`num_ctx`）を指定できません。そのため接続テストのあとに `/api/ps` を読み、読み込まれたモデルの `context_length` を設定の「文脈の長さ」に入れます（`ollamaContextLength()`。LM Studio などでは何もしない）。
  - qwen3.8:27b-mlx（Ollama 0.34.2 の MLX ランナー）は、システムプロンプト程度の長さの入力で `Maximum threads per threadgroup is 896 but requested 960` の 500 になります。Ollama 側の不具合で、短い入力では動きます。
- **画像での見直し**は、外部モデルでは同じモデルに絵の画像を渡して説明させ、同じモデルで判定させます（Phi は読み込まない）。画像の読めないモデルではエラーになります。
- **文法制約モード**は WebLLM 専用で、外部では無効表示にします。
- **API キー**:
  - 既定ではメモリーにだけ持ち（`apiKeys`）、タブを閉じると消えます。「このブラウザーに保存する」を選んだものだけ `vibe-tg-api-keys` に保存します。設定 JSON には入れません。
  - GitHub Pages では `qramo.github.io` の他のリポジトリのページも同じオリジンなので、保存したキーはそれらから読めます。ダイアログにもその注意を書いています。
  - キーは URL に入れません。開発中の動作確認では、ページ内で `fetch` を偽の応答に差し替えて、ヘッダーと本文の形を確かめました（本物のキーは使っていない）。
- 外部（ローカル以外）に初めて送るときは、依頼文などを送ることをチャット欄に1回表示します。
- 設定ダイアログは `novalidate` です。表示していない欄の値（例：`step` に合わない数）でフォームの検証が失敗すると、保存ボタンが何も言わずに効かなくなったためです。値は `clampNumber` で直します。
- 生成中の Enter は何もしません（誤って中止しないため）。中止は Esc キーかボタンです。

## localStorage のキー

| キー | 内容 |
|---|---|
| `oliverius_logo-English` / `-Spanish` | 最後に実行したプログラム（上流の仕組み） |
| `vibe-tg-editor-view` | 最後に開いたタブ（`chat` / `blocks` / `text`） |
| `vibe-tg-chat-settings` | Chat の設定 JSON（接続先と、接続先ごとの URL・モデル名・最大出力を含む。API キーは含まない） |
| `vibe-tg-api-keys` | 「このブラウザーに保存する」を選んだ API キー（接続先ごと） |

## ローカルでの確認

```bash
python3 -m http.server 8000
```

- `index.html` を直接開くと、ES module を読めないため Chat とブロックは動きません。
- テストは上の「テスト」の節のとおり、ページを開くと自動で実行されます。

## LLM 評価メモ

（下に記録。プロンプトは既定のシステムプロンプト、温度 0.3、Apple Silicon + Chrome 系ブラウザー）

2026-10-13 に Claude の検証用ブラウザー（Chromium 152、Apple GPU）で手動確認した結果です。各1回だけの試行なので傾向の参考です。

| モデル | 家 | 花 / 雪だるま | 六角形を色を変えながら回転 | 所見 |
|---|---|---|---|---|
| Qwen3 0.6B | ✕（例の「木」をそのまま出力） | – | – | 依頼を無視して例を写す |
| Qwen3 4B（既定） | △ 構文は正しいが四角が2つ重なるだけ | △ 五角形2つ / 三角形の組み合わせ | ✕ `:i` などのループ変数を使い、再試行でも直らない | 構文は守れる。絵の構成と位置計算が弱い。生成は1回あたり約7〜8秒 |
| Qwen3 4B＋文法制約 | △（上と同じ形） | △ | ✕（変数スコープは文法では縛れない） | 構文エラーは消えるが、形は良くならない |
| Qwen3.5 2B | ✕（例の「木」を改名して出力） | ✕（雪だるまの依頼に例の「星」） | ✕ 同じ行を延々と繰り返す暴走 | 例を写す傾向が強い |
| Qwen3.5 9B（保存先 OPFS） | ✕ 見本の星をそのまま出力／三角形と線と「TEXT: 家」の文字 | ✕ 背景と同じ色15で描いて見えない／同じ行を延々と繰り返す暴走 | ✕ 4B と同じくループ変数 `:c` を使い直らない | 読み込みは約4分（2回目以降は5秒）、生成は1回10〜30秒。4B より遅いのに、絵の質は目立って良くならなかった。`:r1` や `snowman2` のような数字入りの名前を使いがち（→ トークナイザーで対応済み） |
| Qwen3.5 4B | 未評価 | | | 検証用ブラウザーで、60/78 個目のファイルの Cache 保存が毎回失敗し、読み込めなかった（容量を空けても同じ）。通常の Chrome で要再確認 |

わかったこと:

- 4B 以下では、プロンプト内の例に強く引きずられます（例をそのまま写す・改名して使う）。例の数・内容は出力の傾向を大きく左右します。
- 「検証→エラーを返して再試行」で構文エラーはある程度直りますが、存在しない機能（ループ変数など）を使いたがる誤りは直りません。
- 文法制約は構文エラーをなくせますが、出力の形を縛りすぎると逆効果です（「AI Chat」の節を参照）。
- 9B でも見本の写しや暴走は残りました。モデルを大きくするより、`repcount`・`setxy` の追加や、暴走の検出（同じ行が続いたら打ち切る）のほうが効きそうです。
- 背景（色15）と同じ色や白で描いて、ほとんど見えないことがありました。システムプロンプトで注意し、試し実行のチェックでも検出します（`pencheck.js` の `invisible`）。
  - 判定は、背景色とのコントラスト比（WCAG）が1.5未満かどうかです。薄い灰色の背景では、白・黄・水色・灰が該当し、オレンジ・タン（約1.6）は通ります。
- 同じ行を繰り返す暴走が起きることがあります。今は最大トークン数（既定1024）と中止ボタンで止めています。`frequency_penalty` などは未検証です。

## 2026-10-14 のレビューで対応しなかった指摘

- 「新しい会話」の直後にエディタのプログラムを渡さない動き：ユーザーの依頼で入れた仕様なので、そのまま。
- 画像モデル用プロンプトの引退ハッシュ：この欄は最初から「既定のままなら null で保存」なので、古い既定が保存されることはなく不要。
- トークナイザーの文字列連結による O(n²) の心配：JS エンジンが連結を最適化するので、実際には問題にならない。
- 文法制約モードのときだけ短いプロンプトにする案：文法制約は実験的機能で既定 OFF のため、見送り。
- WebLLM のセルフホスト・import map の integrity：WebLLM は約6MBで、モデルの wasm も外部から取るため、効果が限られるので見送り。

## 既知の課題・今後の候補

- **小型モデルの弱点は「絵の構成」と「位置の追跡」**。構文エラーは検証＋再試行や文法制約で減らせますが、形の正しさは上がりません。効きそうな順に:
  1. インタプリタに `setxy`（絶対座標）と負の数を足し、位置の追跡をモデルにさせない。
  2. `repcount`（repeat の回数カウンター）を足す。モデルは `:i` のようなループ変数を使いたがって失敗しているため。
  3. LLM には部品リスト（JSON）だけを出させ、LOGO への変換はプログラムで行う。
  4. LOGO 例でのファインチューニング（LoRA による SFT、さらに「変換できるか・描画が依頼に合うか」を報酬にした強化学習）。学習後は MLC 形式に変換して WebLLM で配る必要がある。
- 上流の既知問題:
  - 実行中は1トークンごとに `console.log` が出て重い。
  - 定義外で未知の変数を使うと TypeError（コードタブから直接実行した場合）。
- ブロックの表示文言は日本語のみです。
