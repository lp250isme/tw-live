# TW Live 架構與資料源

2026-12-22 從 CLAUDE.md 搬出來。新增資料源、改 source config 欄位、改首頁與源頁呈現前讀。

## 架構

```
瀏覽器 (Vite SPA, live.kvcc.me)  ──fetch VITE_API_BASE+/api/<source>──▶  Worker (live-api.kvcc.me)
  src/lib/sources/<id>.js (前端 config)                                   worker/src/sources/<id>.js (adapter)
  通用元件吃 config 驅動                                                   打上游 + 正規化 + CORS + Cache API
                                                                          各政府 API（WRA/CWA/MOENV/TDX/台電/中油/YouBike）
```

### 新增一個資料源（兩個檔）
1. **Worker adapter** `worker/src/sources/<id>.js`：打上游、正規化成共用形狀、
   `return withEdgeCache('<tag>', ttl, build, ctx)`；在 `worker/src/index.js` 的 ROUTES 加 `/api/<id>`。
2. **前端 config** `src/lib/sources/<id>.js`：export default 一個 source 物件；在
   `src/lib/sources/index.js` 的 `sources[]` 與分類登記。完成。通用元件自動套用。

### 共用 normalized item 形狀
`{ id, name, group, lat, lng, value, ts, meta }`（lat/lng 可為 null=不上地圖）。
worker 回的是「已正規化的陣列」，前端 `fetchList` 直接 `fetch().json()`。

### source config 關鍵欄位
`id, category, name{zh,en}, tagline, accent, Icon(lucide), unit(字串或{zh,en}),
gauge('fill'|'ring'), max 或 gaugeMax(item)（比例弧分母）, views(['grid','map']),
refreshMs, tiers[{lt,key}], tierMeta{key:{label,color}}, formatValue, metricLabel,
searchFields(it)→[...含地址], sortOptions[{key,label}], hasDetail, fetchList, detailFields(item)`。
tier 由 `getTier(value, tiers)` 算（low-is-bad 或 high-is-bad 靠 tiers 排序）。
- **`worse: 'high'|'low'`（必填，若有 tiers 且單調）**：哪個極值是「該注意」的，決定
  ① 首頁/彙總列秀 max 還是 min ② 「只看異常」的 all-clear tier（high→tiers[0]、low→末項）。
  **weather 的 tier 非單調（冷↔熱兩端極端）、river/oil 無 tier → 不要標 `worse`**
  （→ 無「只看異常」、headline 改顯示範圍 min–max）。`src/lib/summary.js` 是唯一判斷處。
- **`overview(summary,{t})`（選填）**：覆寫首頁 tile headline 文案（youbike/parking 用
  `summary.sum` 顯示「共 X 可借/空位」）；不填走通用（worse 極值 + getTier 上色，或範圍）。

### 呈現模型（2026-06 改版：戰情室化）
- **首頁 = 即時 console**：`overview.jsx` 抓 worker `/api/summary`（一次 ~1KB，**別**抓 11 個
  完整清單＝~143KB），每 tile 顯示即時 headline + 狀態色點。`overviewHeadline()` 在 summary.js。
- **源頁 = 彙總列 + 密集列表**：`<SummaryBar>`（count·多數狀態·極值/範圍·N需注意）在最上；
  `<DataList>`/`<DataRow>` 一行一站（點/名/距離/比例條/值/徽章），一螢幕 8-12 筆。
  **環形 gauge 只在點開的 detail dialog 當主角**（清單不再用大 gauge 卡）。
- **「只看異常」**：源頁 toggle（`?only=alert`，僅 `hasSeverity`=有 tiers+worse 的源顯示），
  用 `isAbnormal()` 濾掉 all-clear tier。`src/lib/summary.js`：summarize/overviewHeadline/
  bestTierKey/isAbnormal/hasSeverity。
