# Cloudflareから更新・監視を起動する

このWorkerは定期実行専用。取得・ビルド・公開の処理は既存のGitHub Actionsに残す。

| Cron (UTC) | 実行先 | 用途 |
|---|---|---|
| `17 * * * *` | `update-site.yml` / `main` | 毎時17分に取得・検証・公開 |
| `47 */2 * * *` | `watch-site.yml` / `main` | 2時間ごとに公開データと保護設定を確認 |

## GitHub Appの設定

1. GitHubの個人アカウント `koya-sato-017` で非公開のGitHub Appを作る。Webhookは無効、ユーザー認証は不要。リポジトリ権限は `Actions: Read and write` と自動で付く `Metadata: Read-only` に限定する。
2. インストール時は `Only select repositories` で `kizukino-gakkou-web` だけを選ぶ。アプリ設定のClient IDと、インストール設定のURL末尾の数値(Installation ID)を確認する。
3. GitHub Appで秘密鍵を生成し、安全な環境でPKCS#8形式に変換する。Workerの本番環境に `GITHUB_APP_CREDENTIALS` という1つのSecretを登録する。値は次の3項目を持つJSON文字列。通常の環境変数やJSONバインディングは使わない。

| 項目 | 値 |
|---|---|
| `clientId` | Client IDの文字列 |
| `installationId` | Installation IDの整数 |
| `privateKeyPkcs8` | PKCS#8のDERを標準Base64にした文字列。Node.jsでは `createPrivateKey(pem).export({ format: "der", type: "pkcs8" }).toString("base64")` で変換できる |

秘密鍵やJSONはコード・ログ・チャットへ記載しない。Workerは定期実行のたびにGitHub Appとして署名し、対象リポジトリだけに有効な短期トークンを取得する。トークンは保存しない。Pages公開用のCloudflareトークンは従来どおり手動更新し、GitHubの週次検査で期限を監視する。

## 切り替えと動作確認

1. `node --test automation/cloudflare-scheduler/worker.test.mjs` を実行する。
2. 旧認証で動くバージョンを控え、新しいSecretを設定してからWorkerをデプロイする。切り替え中は旧認証を残す。
3. 更新と監視の両方について、Cron EventsとGitHub Actionsの `workflow_dispatch` の時刻を照合し、GitHub Appによる起動と処理の成功を確認する。
4. 失敗時は旧バージョンに戻す。成功後に旧認証のSecretと不要な期限通知を削除し、旧トークンを失効させる。

Workerと設定はこのフォルダを正とする。Wranglerのバージョンは既存の公開処理と同じ `4.152.0` を使う。管理方法を切り替える際も、この設定とCloudflare上のCronが一致するようにする。

```bash
cd automation/cloudflare-scheduler
npx wrangler@4.152.0 deploy --dry-run --outdir dist
```

## 動作と障害時

- 起動できるリポジトリ、ワークフロー、ブランチはコードで固定する。
- `workers.dev` とプレビューURLは無効。HTTPハンドラーも常に404で、リクエストからの任意実行はできない。
- 20秒で通信を打ち切る。一時的な障害は最大3回まで再試行し、レート制限の待ち時間を尊重する。認証・権限エラーは繰り返さない。
- 成功時はワークフロー名、予定時刻、試行回数だけを記録する。認証情報、レスポンス本文、通信例外の原文は記録しない。
- CloudflareのCron Events / Workers LogsとGitHubのActions実行履歴を照合する。APIへの起動要求の成功だけでは、後続の公開成功を意味しない。
- 認証失敗時はAppのインストール状態・対象リポジトリ・Actions権限・IDと署名鍵を確認する。秘密鍵を計画的に交換する際は新しい鍵で起動を確認し、旧鍵をGitHubから削除する。漏えいが疑われる鍵は直ちに失効させる。
- 障害復旧のため自動更新を止める場合は、GitHub Actionsの `Update and deploy site` をDisableする。再開時はEnableしてから手動実行する。
- CloudflareやGitHub全体の障害を、この構成だけで完全に検知・解消する保証はない。

公式資料: [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)、[GitHub workflow_dispatchと必要権限](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event)。
