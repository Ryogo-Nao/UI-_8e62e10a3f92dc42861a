# デザインのきまり 早見表

正本は `docs/基本設計書_家計簿アプリ.md` の 5.3.1。ここは実装するときに手元で見るための写し。食い違ったら設計書に合わせてこちらを直す。

## 1. 変数（`web/src/index.css`）

```css
@theme {
  --color-accent: #4338ca;        /* 藍。アクセントはこれ1色 → text-accent / bg-accent */
  --color-accent-soft: #eef2ff;   /* 藍の薄い地（札・選択中）→ bg-accent-soft */
  --color-member-1: #4338ca;      /* 入力した人の色（参加順）③ */
  --color-member-2: #0e7490;      /* cyan-700 */
  --color-member-3: #475569;      /* slate-600 */
  --radius-card: 1rem;            /* カード 16px → rounded-card */
  --radius-control: 0.75rem;      /* 小さな枠・ボタン 12px → rounded-control */
}
@theme inline {
  --color-income: var(--color-emerald-600);   /* 収入 → text-income */
  --color-expense: var(--color-red-400);      /* 支出 → text-expense */
}
:root { --nav-space: calc(5.5rem + env(safe-area-inset-bottom)); }  /* 浮いたナビの分の余白 */
```

- `.glass`：すりガラス（白 62%＋ぼかし 18px）。対応しない端末は白。上部のバーと下部ナビで使用中
- `.bottom-nav`：キーボード表示中にナビを隠す。消さない
- 本文の下の余白・右下の＋ボタンの位置は `var(--nav-space)` を使う

## 2. 色

| 用途 | クラス／値 |
|---|---|
| 画面の地 | `bg-slate-100` |
| カード | `rounded-card border border-slate-200 bg-white`（影はなし） |
| 本文 | `text-slate-900` |
| 補足 | `text-slate-500`（11px でも白地で 4.5:1 以上） |
| 区切り線 | `border-slate-100` |
| 収入／支出 | `text-income` ／ `text-expense`（変更禁止 D12） |
| 黒字／赤字 | 0円以上は緑、マイナスは red-400 |
| 予算のバー | 80%未満 `bg-accent`、80%以上 `bg-amber-400`（文字 `text-amber-600`）、100%以上 `bg-red-400` |
| 構成比のバー | indigo-900・700・500・400・300、6番目以降 slate-300 |
| グラフの補助の線 | slate-500 `#64748b` 以上の濃さ（slate-400 は白地で 3:1 未満） |

## 3. 文字（5段階。10px・12px は使わない）

| 大きさ | クラス | 用途 |
|---|---|---|
| 36px 太字 | `text-[36px] leading-none font-bold` | ホームの今月の収支（1か所だけ） |
| 18px 中 | `text-[18px] font-medium` | 大事な金額 |
| 15px 太字 | `text-[15px] font-bold` | カードの見出し・一覧の項目名 |
| 13px | `text-[13px]` | 補足・説明・メッセージ |
| 11px 中 | `text-[11px] font-medium` | 最小。カレンダーの金額・ナビ・ラベル |

- 金額には必ず `tabular-nums`
- 入力欄はスマホで 16px（`index.css` の `pointer:coarse` の指定。D10）

## 4. 金額の書き方

| 場面 | 関数 | 例 |
|---|---|---|
| 主役・一覧の金額 | `formatYen` | ¥164,800 |
| 符号付き（収支・残高） | `+`／`-` ＋ `formatYen` | +¥164,800 ／ -¥3,200 ／ ¥0 |
| 狭い場所（カレンダー・グラフの説明） | `formatYenShort` | 1.2万 ／ 9,800（1万未満はそのまま） |
| 入力欄 | `AmountInput`（中は数字だけ、表示でカンマ） | |

## 5. 余白・角・押せる大きさ

- 余白は 4 の倍数。画面の端 16px、カードの間 16px（`space-y-4`）、カードの中 16〜20px（`p-4`〜`p-5`）
- 角：カード 16px、小さな枠 12px、カレンダーのマス 8px、下部ナビ 28px
- 押せる範囲 44px 四方以上（`min-h-11`）

## 6. 決まった表示（画面別。詳細は設計書）

- **ホーム（5.4）**：バナー → 今月の収支カード（収支36px・収入/支出・収入の○%・支出のペース・12か月の残高。既定の財布、常に今月）→ 予算（のこり○円）→ カレンダー → お財布
- **取引一覧（5.5、段階3）**：カテゴリのアイコンの右下に入力した人の頭文字の丸（表示名の1文字目、重なれば2文字、色は参加順）。人で絞り込み（URL の `member`）。人ごとの合計は DB 関数（段階4。一覧は200件までしか読まないため画面で合計しない）
- **カテゴリ別（5.6、段階5）**：構成比の積み上げバーは藍の濃淡
- **読み込み表示（段階6）**：「読み込み中...」をやめ、形を灰色で先に見せる共通部品 `components/Skeleton.tsx`。`aria-busy`。認証の読み込み表示（`App.tsx`・`HouseholdContext.tsx`・`Layout.tsx` の外枠）は対象外
  - `useFirstLoad(loading)` が true の間（最初の1回）だけ、画面ごとの形（`<Skeleton className="h-4 w-24 rounded" />` を並べた関数）を出す
  - 2回目以降（月の切り替えなど）は `<Refreshing busy={loading}>` で今の表示を薄くして待つ。中身を消さないので画面が跳ねない
  - 光の帯は `index.css` の `.skeleton`。「動きを減らす」設定では止まる。`animate-pulse` は新しく使わない
