# LINE — 五個獨立產品

> **LINE LIFF 自動管理與憑證使用（已實際成功建立/修改）**：請先查看 [LIFF 管理作業手冊](./.github/scripts/LINE-LIFF-MANAGEMENT.md)。原有 GitHub Actions 可利用加密的 LINE Login 憑證建立新 LIFF、修改名稱與檢查其他 LIFF 無異動；不要誤稱必須手工新增。

這個 repository 不是單一產品，而是五個面向不同客群、可獨立部署與銷售的 LINE 相關產品。其中原「LINE 預約」產品的正式名稱為 **Queue Monster（候位怪獸）**，專案識別名稱為 [**`QueueMonster`**](./QueueMonster/)。

| 目錄 | 產品 | 主要客群 | 技術 |
|---|---|---|---|
| [`AntiScam/`](./AntiScam/PRD.md) | **AntiScam — LINE OpenChat AI 防詐社群管理**（PRD 階段） | LINE OpenChat 社群管理員 | 規則引擎／AI 分析／Web 管理後台（規劃中；管理權限待實測） |
| `group-cleanup/` | LINE 群組清理工具 | 一般 LINE 重度使用者 | Python / Windows UI Automation / LINE Bot |
| `recurring-billing/` | LINE 定期收款對帳小幫手 | 社團、團購、家長群、固定分攤團體 | Next.js / LIFF / Messaging API / PostgreSQL |
| [`QueueMonster/`](./QueueMonster/) | **Queue Monster（候位怪獸）** — 原 LINE 預約 | 需要預約、取號、叫號的店家與顧客 | GitHub Pages / LINE LIFF / Supabase |

各產品維持獨立的資料模型、部署與商業模式，不要求同一使用者同時使用。Queue Monster 完整專案已更名至 `QueueMonster/`，網站原始碼在 `QueueMonster/saas/`；公開網站維持 `/LINE/booking/` 以相容既有 LINE LIFF 與外部連結。

## 完成標準

本 repo 的「完成」分成兩層：

1. **程式碼完成**：需求書中的流程已實作、可建置、測試可執行、沒有預設樣板頁或明顯 TODO stub。
2. **正式上線完成**：仍需使用者自行提供 LINE Developers / LINE OA / LINE Pay / DB 等正式憑證與商家資格，並完成實機驗收。第三方憑證不會提交到 Git。


## 產品入口

- [AntiScam（LINE OpenChat AI 防詐社群管理，PRD）](./AntiScam/PRD.md)

- [Queue Monster（候位怪獸，原 LINE 預約）](./QueueMonster/)
- [group-cleanup](./group-cleanup)
- [recurring-billing](./recurring-billing)
