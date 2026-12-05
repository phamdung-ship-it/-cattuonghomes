# Pháp chế – Kiểm soát nội bộ

Phụ lục H §8 (LG-01…04, IC-01…04), Phụ lục E QT-PC-01/02 and QT-KS-01/02, Phụ lục D QC-05 (contract rules),
reports BC-W-05, BC-M-05, BC-M-06, BC-Q-03, BC-Y-04 and BC-D-05. The KSNB screens keep the groups and labels of the
Khối's own inspection app (CTG-Inspector, framed in HTQT at `/inspection`).
The KSNB half is described in [control.md](control.md).

## Pháp chế screens

| Route | Function |
|---|---|
| `/phap-che` | Desk: this week's on-time review rate (Phụ lục F, < 90 % yellow), open and late reviews, cleared contracts awaiting signature, open cases, procedural limits in 14 days, duties and licences falling due, files at the authorities; ADM-01 edits the numbers («Thông số») |
| `/ra-soat-phap-ly` | LG-02 queue: requests with SLA, AI-03 draft report, template diff, checklist, conclusion, rounds, files; sales contracts edited away from the template listed beside it |
| `/thu-vien-mau` | LG-01: templates of groups A–D with versions and the seats allowed to use them; standard clauses. `/mau-hop-dong` (sales) redirects to group A |
| `/ho-so-phap-ly` | LG-03 tabs: licences/certificates/registrations/seals, compliance calendar, law changes with AI summary and review tasks, «Việc rà soát được giao» (open to every seat that gets a task) |
| `/tranh-chap` | LG-04: case file, assessment, plan, journal, costs, procedural limits, close, lessons, AI summary |
| `/bao-cao-phap-che` | BC-W-05 (week) and BC-M-05 (month) beside the period before |
| `/nop-ho-so-tuan-thu` | P05-05: the caller's own duty periods to file, sent back, late, waiting for Pháp chế, accepted (`GET /legal/periods?mine=true`) |
| `/du-lieu-ca-nhan` | P05-08: personal data, software and AI activities, impact assessments, breaches (72-hour notice) |
| `/the-rui-ro` | P05-09: LEGAL risks of the Khối register with links to cases, periods, duties, reviews, licences, data activities |
| `/canh-bao-lien-thong` | P06-02: alerts computed from the legal registers (`legal/watch.ts`), nothing stored |
| `/chat-luong-du-lieu` | P06-04: data-quality checks over the legal registers (`legal/watch.ts`) |
| `/so-hop-dong` (sheet) | PM-14 contract: draw the text from a template, edit, send for review, see the opinion's state |

## Rules as built

- **Templates** (`contract_template`, was `sale_template`): rows sharing `code` are versions; ADM-02 drafts, `LEGAL_TEMPLATE` (ADM-01)
  issues, the version in force is retired. Group A keeps the kind as code because SL-04 looks templates up by kind.
- **Who must ask** (QC-05 Điều 3): groups A and D always; B and C from `legal_setting.review_from` (100 million). A PM-14
  contract leaving «dự kiến ký» needs a CLEARED review, and its text must equal the reviewed draft. Contracts typed in as
  already signed (old books) are not stopped.
- **Review** (QT-PC-01): due in 3 working days, 7 when complex (office calendar Mon–Fri minus holidays). ADM-02 concludes;
  the requester cannot. «Đủ điều kiện ký» goes to `LEGAL_OPINION` (FIN-01 checks, ADM-01 approves, BOD-01 above 5 billion),
  `LEGAL_OPINION_MATERIAL` when ticked material or group D, `LEGAL_OPINION_DOC` for outgoing letters. Other results return it;
  the edited draft is the next round, earlier rounds kept in `history`. ADM-01 refusing sends it back to ADM-02.
- **Diff**: a template line with `{{fields}}` matches any filling, so only real departures show.
- **Disputes** (QT-PC-02): assessment due 3 working days after intake, plan 10; `DISPUTE_PLAN` BOD-01 (group CEO above
  1 billion), `DISPUTE_PLAN_MATERIAL` when material; `DISPUTE_CLOSE` FIN-01 then BOD-01; lessons due 30 days after closing go
  to IC-01 and BOD-01.
- **Duties**: a recurring duty rolls to the next period when done (same day of month, clipped to month end); a renewal may
  set the licence's new expiry.
- **Bells** (hourly, `legal/reminders.ts`): review due tomorrow / late (ADM-01 too); assessment, plan and lessons late;
  procedural limits 7 days and 1 day ahead and passed; duties and licences 30 and 7 days ahead and late; late law tasks.
- **BC-W-01 tile** «Pháp chế – tuân thủ» also turns red on passed procedural limits, expired licences or late duties, yellow
  on late reviews.

## Not built

- AI-03 reads text only: a draft that exists only as a scanned file is reviewed by hand.
- E-signature and the group's own legal channel: need the Khối's accounts.
