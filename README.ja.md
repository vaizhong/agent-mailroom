# Agent Mailroom

[公式サイト](https://agent-mailroom-site.goodyueding.workers.dev/ja.html) · [简体中文](README.md) · [English](README.en.md) · [Español](README.es.md) · [Apache 2.0](LICENSE)

Gmail、Outlook、QQ メール、NetEase 163、自社ドメインのメールをひとつの受信トレイで管理できる、セルフホスト型のオープンソースソフトウェアです。メールボックスごとに担当の AI エージェントを決め、タスクを引き継ぎ、返信の下書きを送信前に確認できます。

![統合受信トレイと担当エージェント](apps/site/assets/screens/ja/mailbox.png)

## V2.6 · チームでのメール確認と承認（リリース候補版）

`node setup.mjs demo:trusted` を実行し、[ローカルデモ](http://127.0.0.1:8826/) に `.mailroom/preview-v26/admin-token` でログインします。注文 4111 の下書きを開き、追加のメールを読んで本文を修正し、差分を確認してから承認してください。送信はシミュレーションです。返信待ちの会話を絞り込み、別のメールアプリで返信したことも記録できます。

D1 をバックアップし、V2.5 のコピーで 0010 と 0011 の移行を確認してください。Gmail 同期は既存の権限も含め、初期設定ではエージェントの利用を制限します。一時アクセスには別の Google MCP クライアントを使います。追加の許可で下書きを作成し、Gmail で確認、送信します。[承認の手順](docs/trusted-collaboration.md) · [Google の設定](docs/google.md)

## ローカルで試す

Git と Node.js 22.18 以降をインストールし、ターミナルで次のコマンドを実行します。初回は依存パッケージもインストールされます。

```sh
git clone https://github.com/vaizhong/agent-mailroom.git
cd agent-mailroom
node setup.mjs demo:unified
```

1. [デモ画面](http://127.0.0.1:8804/) を開き、右上の言語メニューで **日本語** を選びます。`.mailroom/preview-v24/admin-token` の内容を管理者トークン欄に貼り付けてログインします。
2. `1056` を検索すると、配送日時の変更と請求書の依頼が別々のメールボックスに届いています。配送の依頼を開き、本文の下の **引き継ぐ** から担当を変更できます。
3. **送信承認** で下書きを開き、宛先と本文を確認します。デモでは外部にメールは送信されず、実際のアカウントも接続できません。

言語はサイドバーから、スマートフォンでは **その他** から変更できます。言語の設定はブラウザーに保存されます。メール本文、ラベル、エージェント名は原文のままです。

## エージェントを接続する

**エージェント → 新規エージェント** で `support@example.test` だけを許可します。件名だけを確認する場合は **ヘッダーのみ** を選び、本文の要約も任せる場合は **ヘッダーと本文** を選びます。発行時に表示されるエージェントキーを保存します。

MCP クライアントを使う端末で、このリポジトリのディレクトリから `node setup.mjs connect` を実行します。接続先とエージェントキーを入力し、出力された設定を MCP クライアントに追加します。管理者トークンをエージェントに渡さないでください。

## 実際のメールを取り込む

[デプロイ手順（英語）](README.en.md#deploy) に従って、ご自身の Cloudflare アカウントに Worker と D1 を作成します。メールボックスの接続には独立した `MAILROOM_SOURCE_KEY` が必要です。**管理 → 接続診断** で設定を確認し、**既存のメールを接続** を選びます。

Gmail と Outlook には OAuth、QQ メールと NetEase 163 には IMAP 用の認証コードを使用します。取り込みは読み取り専用です。既読やアーカイブの操作は接続元には反映されません。取り込んだメールに対して自動返信や Webhook が実行されることはありません。

[メールボックスの接続と同期（中国語）](docs/sources.md) · [MCP・REST・SDK・CLI（中国語）](docs/integration.md) · [翻訳への参加（英語）](apps/site/README.md#contributing-translations)
