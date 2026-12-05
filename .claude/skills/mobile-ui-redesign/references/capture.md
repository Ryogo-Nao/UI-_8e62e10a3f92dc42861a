# 今のアプリの画面を撮る

案を描く前に、今のアプリを動かして全画面を撮る。項目の洗い出しにも使う。

## 手順

1. ソースを手元に置く(リポジトリを読み込む)。
2. README と package.json などから起動方法を確認し、開発用サーバーを起動する(Web アプリなら `npm ci` → `npx vite` など)。
3. 下の雛形で、スマホの画面サイズ(390×844)のスクリーンショットを撮る。データが空の画面だけでは項目が見えないので、作成・保存の操作を1〜2回してから撮る。
4. 縦に長い画面は fullPage で撮る。
5. 撮った画像を見て、画面ごとに「情報」と「操作」を一覧にする。足りないところはコードの見出し・ラベル・ボタンを読んで補う(確認ダイアログ、空の状態、エラー、上限に達したときの表示など)。
6. 撮り終えたらサーバーを止める。

ネイティブアプリなど起動できない場合は、本人にスクリーンショットをもらい、コードから項目を拾う。

## Playwright の雛形

```js
// 使い方: node capture.js  (BASE と操作の部分をアプリに合わせて書き換える)
const { chromium } = require('playwright');

const BASE = 'http://localhost:5173/';
const OUT = './shots/';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const shot = (name) => page.screenshot({ path: OUT + name + '.png', fullPage: true });

  await page.goto(BASE);
  await page.waitForTimeout(1500);
  await shot('01-home');

  // 例: 新しく作る → 保存 → 一覧に戻る
  await page.getByRole('button', { name: /新しく作る/ }).click();
  await shot('02-editor');
  await page.getByRole('button', { name: /保存/ }).first().click();
  await page.getByRole('button', { name: /一覧|戻る/ }).first().click();
  await shot('03-list');

  // 例: 下のタブを順に開く
  for (const [i, label] of ['チーム', '設定'].entries()) {
    await page.getByRole('button', { name: label }).last().click();
    await page.waitForTimeout(400);
    await shot(`1${i}-${label}`);
  }

  await browser.close();
})();
```

## 項目一覧の書き方(例)

| 画面 | 区分 | 項目 | 今の部品 | 新しい置き場所 |
|---|---|---|---|---|
| 個体の編集 | 入力 | 性格 | 選択欄 | 選ぶ行 |
| 個体の編集 | 入力 | 能力ポイント | 増減ボタン＋スライダー | 増減ボタン(値を押すと直接入力) |
| 個体の編集 | 説明 | メガシンカの注意 | 選択欄の下の文 | メガシンカを選ぶ画面へ移す |
| 全画面 | 説明 | 非公式の注意書き | 各画面の下 | 設定画面だけ |

「新しい置き場所」の列が埋まれば、情報を減らしていないことの確認になる。外したもの・移したものは、引き渡しのときに「判断をお願いしたい点」として出す。
