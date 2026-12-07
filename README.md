# UI のノウハウ集

画面デザイン（UI）の進め方・決まり・つまずきを、Claude Code の**スキル**（必要なときに読み込む手順書）としてまとめるリポジトリ。

| アプリ | スキル | 開発者向けの手順 |
|---|---|---|
| 家庭内家計簿アプリ（`Ryogo-Nao/household-account-book-for-N-M-family`） | `.claude/skills/kakeibo-designer/` | `docs/kakeibo/手順_デザインの相談.md` |

## 使い方

- このリポジトリで Claude Code を開くと、`.claude/skills/` のスキルが自動で使える
- 家計簿アプリのリポジトリで使うには、`kakeibo-designer` フォルダを家計簿アプリの `.claude/skills/` に置く（写す）
- スキルの中のパス（`docs/...`・`web/...`）は、対象のアプリのリポジトリの中の場所

## 更新の決まり

- ノウハウが増えたら、ここのスキルを正本として直す。家計簿アプリ側に写しを置く場合は、同じ内容に揃える
