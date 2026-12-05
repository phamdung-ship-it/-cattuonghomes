# Internal control (Kiểm soát nội bộ)

Phụ lục H §8.2 (IC-01…04), Phụ lục E QT-KS-01 and QT-KS-02, reports BC-D-05, BC-M-06, BC-Q-03, BC-Y-04, the KSNB
indicators of Phụ lục F and its «Trang KSNB». Menu groups and labels follow the Khối's inspection app CTG-Inspector.
Code: `apps/api/src/control/`, screens under `apps/web/src/app/(app)/`.

## Screens

| Route | Function |
|---|---|
| `/ksnb` | Dashboard: recommendations closed on time this month (< 90 % yellow), alerts older than 3 days without a conclusion (> 0 yellow), high risks without a measure, risks not yet reported to the group, late recommendations |
| `/so-rui-ro` | IC-01 register: Khối and project risks, likelihood × impact, owner seat, measure, due date; IC-01's independent review; «Đã báo cáo Tập đoàn» |
| `/canh-bao` | IC-02 alerts from the rules; «Quét ngay»; take for checking; conclude cleared (reason) or violation (a finding in a chosen open check or a new ad hoc one) |
| `/ke-hoach-kiem-soat` | IC-03 annual plan by quarter, items linked to risks; draft → submitted → approved (IC-01 records the Ban Kiểm soát decision number and date); «Trả lại soạn thảo» |
| `/mau-checklist` | Checklist templates; three are seeded on first install (payment, procurement, sales) by `seedChecklistTemplates` |
| `/kiem-tra-noi-bo`, `/kiem-tra-noi-bo/[id]` | Checks: notice, fieldwork (checklist, working notes, evidence files), findings, recommendations, draft to the unit, unit feedback, official conclusion |
| `/theo-doi-kien-nghi` | Open to everyone: the recommendations owned by the seats a person holds (all for `ic.view`); progress notes, «Báo hoàn thành», IC-01 verifies or reopens |
| `/nhat-ky-truy-cap` | IC-04: failed sign-ins in bursts, sign-ins and sensitive reads outside 06:00–22:00, heavy readers, refused calls; seat rights changes and holder changes |
| `/bao-cao-ksnb` | BC-M-06 / BC-Q-03 / BC-Y-04 beside the period before; Excel and print |

## Rules as built

- **Risk score**: likelihood × severity, each 1–5. ≥ 16 is high, ≥ 9 medium; the stored `level` follows the score so
  `/rui-ro` and the reports read the same. A project risk with no score keeps the level it was given.
- **High risk** (QT-KS-02 step 4): on first reaching 16 (or entered as high, also from `/rui-ro`) `highSince` is set and
  BOD-01 and IC-01 are told at once; the risk is flagged «báo cáo Tập đoàn trước …» (2 days) until BOD-01 or IC-01
  records the report; the hourly run reminds both once when late.
- **Who writes risks**: holders of `ic.risks` file under their own seat's department and edit their department's risks;
  `ic.work` (IC-01) writes any. Reading the whole register needs `ic.view`.
- **Rules** (`rules.ts`, pure functions with unit tests), run hourly and by «Quét ngay», one anomaly per `refKey`:
  split requests (same rule, partner and package within 30 days, each under a tier's ceiling, together above it; the
  total is the anomaly's amount), a request at ≥ 90 % of its ceiling, contract payments without a payment claim beyond
  the contract's advance or for an unsigned contract, payments above the contract value (settled value, else value plus
  appendices), partners sharing a representative / phone / email / bank account, a partner paid within 30 days of being
  entered, an extra sale discount above 7 % or a contract discount above what its booking allowed, a commission paid
  twice for a contract or split between payees for one customer. IC-01 hears of each new alert once (BC-D-05).
- **Checks** (QT-KS-01): a planned check is notified at least 5 days before it starts, an ad hoc one may start at once;
  the draft gives the unit 5 days; the conclusion is due 15 days after fieldwork ends and needs the unit's answer or its
  deadline passed. Working papers are internal; the unit sees the draft, the conclusion and its recommendations.
- **Recommendations**: owners see them once the check is concluded. One day late: the owner and IC-01; three days late:
  BOD-01. Only the owner reports done; only IC-01 verifies. On time = reported done by the due day.
- **Audit** (IC-04): `audit_log` is append-only (trigger). GETs under `/payroll/` (not one's own slips), `/staff`,
  `/sale/customers`, `/sale/bank-lines` and downloads from private dossier folders are logged with `kind = READ`; so are
  refused reads, and calls the permission guard refuses.
- **Seat rights**: a PATCH that changes `permissions` or `approvalRole` creates an `AccessChange` and an `ACCESS_CHANGE`
  approval (BOD-01) and answers 202; the change applies on approval, the other fields at once. The director's own change,
  or any change while nobody holds HOME-BOD-01, applies directly and is still recorded.

## Not built

- AI cross-check of contract – quantity – payment – invoice and MISA data (IC-02 «AI đối chiếu chéo»).
- A separate reporting channel to the group's Ban Kiểm soát; reports are printed or exported.
