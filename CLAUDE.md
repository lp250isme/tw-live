# CLAUDE.md — tw-live（台灣即時 / TW Live）

台灣政府開放資料即時 hub。前端 `live.kvcc.me`（Vite+React，CF Workers 靜態 assets）＋ 資料代理
Worker `live-api.kvcc.me`（`worker/`，Cloudflare）。前身是 reservoir-view 單一水庫
儀表板，已重構成多源 hub（11 源）+ Linear 風暗色設計。跨 repo 鐵則見 `~/workspace/CLAUDE.md`。

## 指令

```bash
cd worker && npm test                                   # Worker 單元測試（改完邏輯必跑）
npm run dev        # Vite dev（前端，base '/'）。本地要連 worker：VITE_API_BASE=http://127.0.0.1:8799
npm run build      # 前端 production build → dist/
npm run build && npx wrangler deploy                      # 部署前端（CF Workers assets；SPA fallback＝wrangler.jsonc、/assets 快取＝public/_headers；push 不自動部署）
cd worker && npx wrangler deploy                          # 部署資料代理 Worker
```

## 架構重點
- 前端 config `src/lib/sources/<id>.js` ＋ Worker adapter `worker/src/sources/<id>.js` 兩檔一個源；新增源還要加 `worker/src/index.js` ROUTES、`src/lib/sources/index.js`、`summary.js` 的 `LIST_HANDLERS`。欄位規格（含 `worse` 何時不能標）見 `docs/architecture.md`。
- 首頁只打 `/api/summary`（約 1KB），不要抓 11 個完整清單（約 143KB）。

## Worker 重點（worker/）
- `lib/cwa.js`/`lib/wra.js`：共用上游 helper（瀏覽器 header 過 F5 WAF、控制字元清理、
  WRA 的 **TWD97→WGS84** 逆投影）。CWA key 從 `env.CWA_KEY`（無則公開示範 key）。
- `cache.js withEdgeCache`：**fresh(TTL) + stale(24h) 雙層**；上游失敗回 stale，
  暫時性 5xx 不變使用者錯誤。**零 KV 寫入**（KV 只存 TDX OAuth token，≈1 寫/日）。
- `summary.js`：`/api/summary` 聚合端點——呼叫 11 個 list handler→`.json()`→**通用數值 reduce**
  （count/sum/mean/min/max，不碰 tier，避免與前端 config 漂移），整包 `withEdgeCache('summary',300)`。
  首頁吃它（~1KB，**別**讓首頁抓 11 個完整清單＝~143KB）。**新增源時 `LIST_HANDLERS` 要加一筆。**
- `push.js`：**自架 Web Push**（VAPID + RFC8291 aes128gcm，全用 WebCrypto，無第三方、零成本）。
  `/api/push/subscribe` 存訂閱進 KV `push:*`；`/api/push/test` 對 body 的訂閱發一則（只能測自己，免 gate）；
  `pushToAll` fan-out + 清 410/404 死訂閱。VAPID 私鑰 secret `VAPID_PRIVATE_JWK`、`VAPID_SUBJECT`；
  前端公鑰在 `src/lib/push.js`（base64url uncompressed point，公開）。**加密已用 http_ece 互通驗證過**。
- `oil-watch.js`：`checkOilUpdate` 抓 oil 比對 KV `oil:lastTs`，**生效日變動才推**（首次只 seed 不推、推完寫 lastTs 不重推）。
  不加自己的 cron（定時工作一律借車）：`/api/cron/oil-check`（`OIL_CRON_KEY` header）由 shortlink 的 */5 排程觸發：每日 02:00 UTC＋週日 05–09 UTC 每小時；預測推播另有時段（`shortlink/src/index.js` 約 780 行起）。
- 前端 PWA：`public/sw.js`(push/notificationclick)、修正後的 `manifest.json`、油價頁 `<OilNotify>` 訂閱入口
  （**iOS 必須先「加到主畫面」**才有 PushManager，元件會偵測 standalone 給對應指引）。
- `track.js`：`/api/track` 點擊情報寫 KV `twlog:*`（每 session 每源一次，含使用者授權定位的 la/ln）、
  `/api/track-stats` 聚合；go.kvcc.me Console 的「TW Live」分頁讀它。
- `cors.js` / 限流：資料雖公開，但 CORS Allow-Origin **只允許 kvcc 家族**
  （`kvcc.me`/`*.kvcc.me`/`kvcc.dpdns.org`/localhost——含 go.kvcc.me Console 跨來源讀
  `/api/track-stats`；**只放 live.kvcc.me 會把 Console 擋成「讀取失敗」**），別站瀏覽器
  嵌入會被擋（curl/server-side 仍可——CORS 只是瀏覽器控制）。`index.js` 用 Workers
  **原生 `ratelimits` binding**（`env.API_RL`，100 req/60s/IP，edge-local **零 KV 寫入**）擋量級白嫖。
  單一收口 `withCors(resp,request)` 覆寫所有回應（含快取回應，header 本來不可變）的 Allow-Origin。
- secrets：`CWA_KEY`、`MOENV_KEY`(選)、`TDX_CLIENT_ID/SECRET`（`wrangler secret put`）。

## 設計（DESIGN.md）
Linear 風：近黑 `#08090a`、indigo accent、hairline border、Inter；環形量表（value/max 比例弧）；
無霓虹/動態邊框。主題 light/dark/auto 寫 `<html data-theme>`（index.html 有 pre-paint script）。
改 UI 先讀 `DESIGN.md` + 載 liquid-glass-design / ui-ux-pro-max skill。

## 已知坑
- **WRA/台電/中油上游偶發暫時性 5xx**（WRA 520、台電 202）：fetch 各重試一次 + Cache stale 兜底。
- **多上游聚合的源頭失敗要 throw、別回空**：parking 併兩市，舊版 `allSettled` 後只取 fulfilled，
  **兩市全失敗會回 `[]` 被 withEdgeCache 當成功快取住** → 一段時間所有人「車位不出來」。修法＝全失敗
  就 throw（走 stale/前端重試）。新增「多 upstream 併合」的源頭都要照辦，別讓空結果被當成功。
- **opendata.wra / data.moenv 有 F5 WAF**：要帶完整瀏覽器 header（CF Worker edge 打得過）。
- **CWA 紫外線(O-A0005)** 只有 StationID+UV，要 join 氣象站(O-A0001) 拿名稱座標。
- **油價 endpoint** 要小寫 `/opendata/mainprodlistprice`（大寫會 302）。
- 搜尋輸入用 local state（非 URL 往返）才不會打斷中文 IME；URL 改 debounce 同步。
- 前端 Worker 名 tw-live-web；repo 預設分支 **master**。
- 公車/捷運/台鐵即時到站、發票號碼、預報類不適合「站點+值+地圖」模型，要另設計版面。

## 動某塊前先讀

| 要改什麼 | 先讀 |
|---|---|
| 新增資料源、正規化 item 形狀、source config 欄位（`worse`、`overview`、tiers） | `docs/architecture.md` |
| 首頁 tile、彙總列、密集列表、「只看異常」 | `docs/architecture.md` |
| 外觀與主題 | `DESIGN.md` |
| Turnstile | `docs/turnstile.md` |
