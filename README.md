# Aaja Kati? — आज कति खर्च गर्न मिल्छ?

Daily safe-to-spend hisab for students and Lok Sewa aspirants living away
from home on a fixed monthly amount.

Live: https://aaja-kati.pages.dev

Ghar bata paisa aayo, hostel/mess/internet/form fees ko paisa chhutyayo —
aba Aaja Kati? le bihana nai bhanchha: **"Aaja Rs 280 samma kharcha garna
milcha — 23 din baki."** Aaja badhi kharcha bhayo bhane bholi ko number
aafai ghatcha.

## What it does

- Monthly cycle in Bikram Sambat (AD shown alongside)
- Fixed costs (hostel/rent, mess, internet, exam form) reserved first
- Monthly category budgets to log spending against — Budget / Spent / Left
  per category (e.g. Internet Rs 1,000 budget, Rs 800 spent, Rs 200 left);
  spending inside a budget leaves the daily number alone, overspending a
  category eats into the daily pool
- One number every morning: today's safe amount, money left, days left —
  or expense-only mode with no money added: spent today, spent this
  cycle and average per day, with no daily limit
- Prepaid categories: pay gym/internet for several months at once and
  only the monthly share (e.g. Rs 2,500 / 3 months = Rs 834/month)
  counts against each cycle, while the account drops by the full
  amount once
- 2-tap quick add — chiya, khaja, bus, recharge, photocopy
- Extra money in, history grouped by BS day, edit/delete with undo
- India shopping in INR too — converted to NPR at the 1 ₹ = Rs 1.6 peg
  (Rs 500 in Nepal + ₹500 in India = Rs 1,300 total, not 1,000)
- Cycle-end summary, past cycles, start next cycle carrying fixed costs
- Nepali / English, dark mode, evening reminder
- Accounts (Cash, Bank, eSewa, Khalti, custom) with balances, transfers
  between accounts (ATM withdrawal = bank → cash, not spending)
- Udharo: person-wise lent/borrowed with partial repayments
- Event planner: big expenses (e.g. marriage) with vendor totals, advances
  paid, remaining payable, days left and saving needed per day/month;
  advances reduce account balance, not the daily spending limit
- Recurring monthly categories carry into the next cycle
- Search by merchant/category/account, plus charts: category and
  account bars for the cycle, daily spending columns, and the last
  12 BS months
- Backup export/import (JSON), passphrase-encrypted backup, CSV export
- IndexedDB storage with localStorage migration backup
- Paste a bank/eSewa/Khalti/FonePay message to pre-fill an entry (read on-device, reviewed before saving; no SMS permission)
- Receipt reader: PDF or photo (JPEG/PNG) — amount, merchant, date and category are read on-device (PDF text layer / Tesseract OCR in `vendor/ocr`, never uploaded) and filled for review; receipts live in an IndexedDB vault (not the main hisab JSON) and backups re-attach them
- Shopping list with in-app edit modal, quantity steppers and price history
- Salary/money-received account picker, so cycle money credits the right account
- Statement and shopping PDFs keep Nepali/Devanagari text correctly
- Subscriptions & bills due list with mark-paid (internet, gym, recharge…)
- Android app (offline WebView build in `android/`, same data model and features)
- Updates: basic fixes arrive OTA inside the Android app (signed + hash-verified); feature updates download the APK and open Android installer. Updating keeps your data (same signing key, install over old app); Settings has Check for updates, backup-before-update, and an automatic yesterday snapshot

## Privacy

No account, no ads, no analytics, no server. Your hisab stays in your own
browser/phone (IndexedDB, with a localStorage migration backup).
Nothing is sent anywhere. Installable as a
PWA (browser menu → Add to Home screen) and works fully offline after the
first load.

## Run / test

Static site — serve the folder with any static host.

```sh
node --test tests/app.test.js   # calculation engine + BS calendar tests
```

## Credit

Created by Ravi Yadav (github.com/08raviyadav). If you copy, fork or
redistribute this project, keep the copyright notice and give visible
credit: "Created by Ravi Yadav (github.com/08raviyadav)" in the footer,
About page, or README. See LICENSE and NOTICE.
