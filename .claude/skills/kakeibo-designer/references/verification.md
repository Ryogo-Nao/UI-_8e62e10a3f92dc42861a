# 確かめ方

## 1. ビルドとテスト（毎回）

```powershell
cd web; npm run build        # 型検査つき。dev が動いても公開しない（D1）
npx supabase test db         # DB を変えたとき。全件成功が前提
```

## 2. 画面の大きさ（バンドル）を測る

`web/src/lib/supabase.ts` は、接続先が無いとエラーを投げる。接続先の無い環境でビルドすると、
ビルドの仕組みが「その先は動かない」と判断して画面をまるごと外すため、**実際より小さい値（約230KB）**が出る。
測るときは仮の接続先を、その場限りの環境変数で与える（ファイルは作らない・本物の鍵は使わない）。

```bash
# Linux（クラウドの作業環境）
VITE_SUPABASE_URL=http://127.0.0.1:54321 VITE_SUPABASE_ANON_KEY=dummy npm run build
```
```powershell
# Windows（開発者の PC。ふだんは .env.local があるので不要）
$env:VITE_SUPABASE_URL='http://127.0.0.1:54321'; $env:VITE_SUPABASE_ANON_KEY='dummy'; npm run build
Remove-Item Env:VITE_SUPABASE_URL, Env:VITE_SUPABASE_ANON_KEY
```

2026-12-07 の値：本体 581KB（gzip 164KB）、支出のペースのグラフ 363KB（gzip 105KB、遅延読み込み）。
重い部品を足したら、前後の値を変更記録に書く。

## 3. 試し表示（ハーネス）で見た目を確かめる

ログインできない環境でも、部品だけをブラウザで表示して確かめられる。**リポジトリの外**（作業用の一時フォルダ）に作る。

```
<一時フォルダ>/harness/
  node_modules → web/node_modules へのリンク
  index.html   … <div id="root"> と main.tsx を読むだけ
  h.css        … web/src/index.css の写し。@import "tailwindcss"; の次に
                 @source "<リポジトリ>/web/src"; を足す（これが無いと部品のクラスが作られず、文字が崩れて見える）
  main.tsx     … 部品を例の数字で並べる（予算より少ない例・多い例など、場合分けを全部）
  vite.config.mjs … web/node_modules の @vitejs/plugin-react と @tailwindcss/vite を絶対パスで読む。
                    server.fs.allow にリポジトリと一時フォルダ
  shot.cjs     … Playwright で 390×900 を撮る。console の error も出す
```

- 起動：`web/node_modules/.bin/vite --port 5199 --strictPort`（一時フォルダで）
- 撮った画像は自分で見て、**文字の折り返し・軸の目盛りの欠け・重なり・はみ出し**を確かめる
  （2026-12-07：目盛りの「1日」が自動で間引かれた → `interval={0}`、端の目盛りが切れた → グラフの左右の余白 14px）
- 終わったらサーバーを止め、リポジトリに画像などが紛れ込んでいないか `git status` で確かめる
- 開発者に見せる画像は deviceScaleFactor 2 で撮る

## 4. グラフの色

`dataviz` スキルの検査を実行する：

```bash
node <dataviz>/scripts/validate_palette.js "#4338ca,#64748b" --mode light
```

- 系列の色（実際の値）は藍。予算などの「基準の線」はグレーの点線にし、色だけに頼らず線の形と凡例でも区別する
- 基準の線のグレーは「鮮やかさが足りない」と出るが、意図した中立の色なので可。ただし白地との差（3:1 以上）は守る

## 5. 認証に触れていないことの確認

```bash
git diff <基点> -- web/src | grep -n "auth\.\|signIn\|signOut\|getSession\|onAuthStateChange"
```

0件であることを変更記録に書く。

## 6. 本番での確認

- 開発者が iPhone（Safari）で確認する。すりガラスの見え方・浮いたナビ・キーボード表示中にナビが隠れるか・安全領域
- テスト方針書 4.1 の画面別チェックリストに、その段階の確認項目を足してから頼む
