# Quản lý vận hành — feature list

Owner: HOME-ADM-01. Sources: Phụ lục H §6 (OP-01…07), Phụ lục E (QT-NS-01…05, QT-HC-01…03),
Phụ lục D QC-06 (KPI/BSC rules), Phụ lục B and `Thang_bang_luong_Khoi_Home_2027.xlsx` (3P pay),
Phụ lục F BC-Q-01, Đề án §6 (proposed KPIs per seat), meeting 10/11 (`meeting-2026-11-10.md`).

HTQT's EMP module was read as a reference only. What carries over is logic the customer already
accepted there; everything else follows the Khối's documents, which differ from EMP in two ways:
pay is 3P (P3 quarterly from the KPI grade) where EMP is 2P, and KPIs go down to each seat with a
five-level grade and calibration, where EMP stops at department objectives.

## Features

| Code | Feature (Phụ lục H) | What we build | Taken from EMP | Order |
|---|---|---|---|---|
| OP-03 | BSC/KPI & work plans | Yearly KPI sets at three levels (Khối BSC in 4 perspectives → department → seat), each KPI with weight, target, direction, data source, frequency; readings taken automatically from ERP data every quarter, qualitative KPIs (≤ 20 % weight) scored by the direct superior with evidence; the QT-NS-03 quarter: close → superior proposes a grade → ADM-01 calibrates (Xuất sắc ≤ 20 %) → BOD-01 approves → publish → complaint within 5 days, answer within 10; grade → P3 rate (Phụ lục B 5.2); BC-Q-01 report. Monthly–weekly work plans per seat (Phụ lục L 5.1) at `/ke-hoach-thang`, shown beside project work in «Nhiệm vụ của tôi» | score formula and traffic light (`bsc/scoring.ts`), unmeasured KPIs left out of averages | 1 |
| OP-07 | Meetings – decisions – follow-up | Meeting calendar (weekly executive, monthly project, quarterly BSC per QC-02), agenda, minutes, each conclusion becomes a task with owner and due date **when the minutes are saved** (EMP waited for the meeting to close and conclusions stalled), follow-up list, decision register. AI draft minutes (AI-06) | conclusion → task, unowned conclusion goes to the unit head | 2 |
| OP-02 | Attendance – pay | Mobile/GPS check-in, lenient (meeting 10/11: no strict rules, a punch off-site is flagged, not refused), leave and business-trip requests, month close on day 1 with department confirmation, 3P payroll (P1 by days worked, P2 fixed allowances, P3 from the quarter grade), FIN-01 check and BOD-01 approval, e-payslip, export for MISA | GPS fence rule, leave split across years, payroll engine structure (insurance, tax brackets, dependants) | 3 |
| OP-01 | Staff & organisation | Staff file on top of accounts and seats: labour contracts, certificates with expiry alerts, training records, grade/step (N1–N5 × 5) | certificate expiry alert | 4 |
| OP-04 | Records office | Incoming/outgoing letters, numbering, handler and deadline, state letters about a project routed at once to PMO-02/ADM-02, AI classification through the existing intake reader, overdue report weekly | letter register fields, numbering | 5 |
| OP-06 | Admin purchasing | Purchase request → CTG-PROCURE (HTQT Mua hàng) → order back → spend request (FI-02) | — | 6 |
| OP-05 | Assets – vehicles («nên có») | Asset register with holder, handover/return, maintenance, vehicle orders, year-end count | asset/vehicle fields | 7 |

Not carried over from EMP (no use in production or not in the Khối's documents): SWOT, fishbone,
RASCI, strategy map, succession, guest service, stationery stock quotas, the 1,100-item standard
work library.

## OP-03 rules as built

- A KPI belongs to a year. Levels: `BLOCK` (the Khối BSC, BOD-01's scorecard), `DEPARTMENT`,
  `POSITION`. The 2027 set is seeded from Đề án §6; the Khối edits it (`ops.bsc`).
- Score of a reading = actual ÷ target for «higher is better», target ÷ actual for «lower is
  better» (an actual of 0 scores in full; a target of 0 with an actual above 0 scores 0), capped at
  150 % so a grade above Xuất sắc (≥ 120 %) stays reachable.
- A seat's quarter score mixes its own KPIs and its department's by Phụ lục B 5.1: heads (L2)
  70 % department + 30 % own; everyone else 80 % own + 20 % department. Weights inside a set are
  normalised over the KPIs that have a reading.
- Grade bands: ≥ 120 Xuất sắc · 100–120 Đạt tốt · 85–100 Đạt · 70–85 Cần cải thiện · < 70 Không
  đạt. P3 rate inside a band is linear (Đạt tốt 100→115, Đạt 70→95, Cần cải thiện 40→60); a grade
  moved by calibration takes its band's floor.
- Who proposes: the seat's `reportsTo`. Who calibrates: ADM-01 (`ops.rating`). Who approves:
  BOD-01 through the approval engine (`KPI_RATING`).

### Department year plans (Phụ lục L tầng 2, `ops/deptplan.controller.ts`)

- The cascade is BSC Khối → department KPIs (year set) → department plan actions → monthly plan lines
  → «Công việc của tôi». One plan per department and year at `/ke-hoach-phong`: mission, BSC
  targets as worded, resources, coordination, risks, outputs; actions are a quarter's focus tasks
  (quarter 1–4) or monthly actions (quarter empty). Plans, KPI years and KPI cycles run on the fiscal
  year (1 April – 31 March, named by the year it starts, Quy chế tài chính Điều 7): quarter 1 is
  April–June, quarter 4 is January–March of the next calendar year.
- `seedDeptPlans(prisma, 2027)` lays down Phụ lục L mục 4 for PMO, SAL, FIN, ADM, IC once; a plan
  already there is the department's own and is kept.
- The head (L2 seat of the department), BOD-01 or `ops.bsc` edits it and ties each action to one
  of the department's KPIs. An action with work under it cannot be deleted, only marked done.
- A monthly line carries `actionId` when taken from the department plan; the action must belong to
  the owner's department and year, be open, and be of the month's quarter or monthly. Source shown
  everywhere: «Kế hoạch phòng», «Sau họp», or «Phát sinh» (anything else, e.g. a card added on the
  board). Carry-over keeps the action. The monthly plan lists what the department plan has for that
  month and is not in yet («Đưa vào»), so the month is filled from the year plan, not typed blank.
- Roll-up: each action shows the work handed down (who, month, state) and done/total; each KPI
  shows its actions done/total.

### Monthly work plans (Phụ lục L 5.1, `ops/workplan.controller.ts`)

- One plan per person and month, in the seat they hold Khối-wide (a project holding only when
  there is no other). Made by the 25th of the month before; reminded from that day, the head
  told when late.
- Six parts as the template: up to five goals, each optionally tied to a seat or department KPI;
  deliverables (title, expected result, due date inside the month, week 1–5, collaborators,
  state); work done with AI and hours saved; risks (one needing help notifies the head at once);
  the four-week schedule (drag a deliverable to another week); the month-end review.
- Deliverables come from the holder, from the head handing work down (`userId`; the plan is
  opened for that person if needed), or from a meeting conclusion owned by the holder (linked,
  and closed when the deliverable is accepted).
- `WORK_PLAN` [MANAGER]: the head approves; goals are fixed after that, AI use and risks stay
  editable. A seat with no `reportsTo` approves and confirms its own plan. Rejected or withdrawn
  in «Chờ tôi duyệt» → back to draft.
- Deliverable states: TODO → DOING → REVIEW (result note required) → DONE when the head accepts;
  the head may send it back with a reason (kept in the thread). Cancelling needs a reason.
  Collaborators read and comment only. Result files hang on owner type `work-item`.
- Next month's plan starts with what was left open, due on the 7th; the old lines become MOVED.
- From the 25th the holder self-scores (0–100); the head confirms the score by the 5th of the next
  month. KPI metric `workplan.score` averages the confirmed scores over a period.

## OP-07 rules as built

- The site briefing stays NK-07 (`/giao-ban`, per project). The Khối's meetings share its tables
  with a `kind` (EXECUTIVE, PROJECT, BSC, OTHER); standing meetings are `meeting_series` rows
  (QC-02 Điều 2: weekly executive Monday, monthly project in the first week, quarterly BSC, quarterly
  risk and compliance) and their dates are worked out, not stored. A yearly meeting is entered as a
  one-off.
- `/lich-hop` shows the month; a standing date without minutes opens a form prefilled from its
  series and from what earlier meetings of the same kind left open. `/lich-hop/bien-ban` holds one
  meeting's minutes; `/viec-sau-hop` lists every task and the decision register.
- A conclusion is a task (owner and due date), a task for a unit (its L1/L2 seat holder at the time of
  saving becomes the owner) or a decision (no owner, no date). Tasks are live and the owners are told
  **when the minutes are saved**; an edit tells only the owners whose task changed, and keeps tasks by
  id so a reported «done» survives. Removing a done task or deleting the minutes is refused.
- The chair confirms the minutes (QC-02 Điều 3, within 2 hours of the end). Past that, the chair hears
  once (`meeting-confirm:<id>`). A late task goes to its owner, then ADM-01, then BOD-01 at 3 days.
- `ops.meetings` (ADM-01, ADM-03, BOD-01, PMO-01) keeps the calendar and writes minutes; the chair may
  edit, confirm and reopen; everyone signed in reads.

## AI-06 rules as built

- Executive assistant on OP-03 and OP-07 (Phụ lục H §10). Every AI output only fills a form; the person
  who receives it edits and saves it and owns the content. The AI is shown only what the screen itself
  shows that person. When `DocumentReader.configured()` is false the buttons are hidden and the API
  answers 409.
- Minutes (`POST /ops-meetings/ai-draft`, `ops.meetings`): the notes box and an optional file (text,
  docx, pdf, pptx; an audio transcript as text) go to `DocumentReader.minutes` on the light model. It
  returns the discussion, decisions and conclusions with a seat and a date; the seat becomes its holder
  today. Nothing is saved; conclusions become tasks on save as before. The weekly executive meeting's
  agenda starts with a link to that week's BC-W-01.
- Quarter (BC-Q-01): the suggested grade is the score band (`gradeOf`, shown as «Gợi ý» and preset in
  the superior's proposal). «AI tóm tắt quý» (`ops.rating`) drafts part 2 (causes of the biggest
  variances, from the readings' evidence) and part 4 (lessons, adjustments) through
  `DocumentReader.brief`; ADM-01 saves them on the cycle (`causes`, `lessons`), shown on `/bsc`.
- BC-W-01 (`/bao-cao-dieu-hanh`, `ops/exec-report.ts`): one row per week (`exec_report.week_of`).
  Parts 1, 2, 5 and 6 come from the data: project progress from the weekly figures, cash and the
  12-month plan, approvals past their due day, overdue letters, overdue meeting conclusions, filled
  seats, late legal lines and filings, open risks and last week's incidents. Sales reads «no data»
  until the module exists. «Tuần trước» is what last week's report said.
- Lights: project green within 5 points of plan, yellow within 10, red beyond; cash red on a shortfall
  inside 60 days, yellow on a later one; staff yellow with an empty seat, red with three; legal red on a
  late legal line or state letter, yellow on other overdue letters or filings; risk red on a high risk
  or severe incident, yellow on a medium risk or any incident.
- Monday 08:00 the hourly run drafts the week and tells ADM-03 once (`exec-report-draft:<week>`).
  ADM-03 (ADM-01 standing in) writes parts 3–4, with «AI soạn» if wanted, and «Gửi Giám đốc» takes the
  figures again, freezes the report and notifies BOD-01. Readers: `ops.meetings`.

## OP-02 rules as built

- Punch in and out on `/cham-cong` (phone browser, GPS when the person allows it). A punch away
  from every active place on «Hồ sơ lương › Địa điểm chấm công», or without a position, is kept and
  flagged; with no place set nothing is flagged (meeting 10/11: lenient). Any punch that day counts the
  day as worked, whatever the hour.
- Working week of NQ-01 Điều 3: a full day Monday to Friday, half on Saturday, none on Sunday or a
  holiday of «Ngày nghỉ». That sum is the month's standard days (công chuẩn).
- Requests (leave of each kind, half-day leave, business trip, overtime hours, forgotten punch) go to
  the head through the matrix line `ATTENDANCE` (`MANAGER`); a seat without a superior files them
  approved. The person withdraws one until the month is closed. Annual leave: 12 days (15 for N1–N2)
  + 1 per 3 full years from «Ngày vào làm» + days carried over; shown, not blocked.
- `/bang-cong`: ADM-03 «Chốt công» works out every seat holder's month (worked, trip, paid leave,
  unpaid, missing, overtime by weekday/weekly rest/holiday, days off site), days outside the holding
  counted unpaid. ADM-03 corrects a row with a reason (the row is then kept on refresh and must be
  confirmed again). Each row is confirmed by a holder of the seat's `reportsTo`; when that seat is
  vacant or there is none, by `ops.payroll`. Nobody confirms their own row. Heads are reminded on the 1st.
- `/bang-luong` (`ops.payroll` runs, `ops.payroll.view` reads — FIN-01, FIN-02, BOD-01):
  P1 = scale × (paid days ÷ standard), probation days at 85 %; P2 lines × the same share; overtime
  on P1 per hour at 150/200/300 %, only the normal hours taxed; P3 in January, April, July, October =
  P1 × P3 % × 3 × the published `p3Rate` of the quarter before; one-off lines (bonus, commission, 13th
  month, deductions). Insurance 8/1.5/1 % (company 17.5/3/1 % + 2 % union fee) on P1 + insured P2,
  capped at 20 × 2.34 M, none in a month with 14 or more unpaid or missing days. PIT: 15.5 M personal,
  6.2 M per dependant, 5 brackets. Every figure rounded to the đồng where shown.
- Flow: confirm all → «Tính lương» (repeatable) → «Trình duyệt» on `PAYROLL` (FIN-01 checks, BOD-01
  approves) → each person gets the bell and `/phieu-luong` → FIN-02 or ADM-03 «Đã chi lương». Files:
  bank transfer list and a MISA payroll sheet (MISA keeps the books, Phụ lục H).
- Not built: monthly P3 for Sales, union dues, payroll by legal entity, salary history by date (a
  paid month keeps its frozen payslip).

## OP-01 rules as built

Built against Phụ lục H OP-01, Phụ lục A and Phụ lục E QT-NS-01, 04, 05. What HTQT's EMP did well and the
Khối's documents also ask for was carried over: employee codes, the edit reason, masked ID numbers, the
renewal limit, the Excel load and the missing-data card.

- Staff file: `/ho-so-nhan-su` lists everyone who holds or held a seat (`ops.staff`: ADM-01, ADM-03; read
  also `ops.payroll.view`; the person reads their own, a head reads their people's). Cards: on probation,
  contracts and certificates lapsing within 30 days, missing data (phone, birth date, ID, address, joining
  date, contract, social insurance number), leavers. Every change after the first is kept with who, when
  and a required reason («Lịch sử sửa»). ID and social insurance numbers show their last three digits to
  readers who cannot edit.
- Employee codes: an account made with a seat gets the next `NV0001…` unless one is typed (Quản trị,
  template 13, hiring); the migration numbered the existing staff accounts in creation order.
- Labour contracts: a third fixed-term contract is refused (Labour Code art. 20). Template «18 Hồ sơ nhân
  sự» loads files and contracts by employee code or e-mail for people template 13 already made.
- Competency framework (`/khung-nang-luc`, everyone reads, `ops.competency` edits): the nine shared
  competencies with behaviours at levels 2–4, each seat's required levels, its 4–6 specialist
  competencies and its job description, seeded from Phụ lục A and Đề án §6 by
  `scripts/competency/extract.py` → `competency.json`.
- Yearly review (`/danh-gia-nang-luc`): HR opens a round; everyone in a seat rates themself with evidence,
  the head of the seat it reports to rates (no head in place: HR), HR calibrates, BOD-01 approves the round.
  Score = core 30 % + leadership 20 % (when the seat needs any) + specialist 50 % of achieved / required;
  ≥ 100 % eligible for a step, 85–99 % needs an IDP, < 85 % review in 6 months. Approval turns every gap of
  a level or more into a development goal due in 6 months («Kế hoạch phát triển» on the file).
- Hiring (`/tuyen-dung`): the head of the seat asks (BM-NS-01), ADM-01 checks, BOD-01 approves; HR adds
  applicants with their CV, the AI reads the CV against the seat's competencies (shortlists from 60 %),
  the panel rates each competency and the app applies Phụ lục A §7.1 (every specialist level met, at
  most two others one short); the offer takes grade and step from the scale, needs the background and
  conflict checks and BOD-01; «Nhận việc» makes the account, seat, file, probation contract (60 days, 180
  for N1–N2) and grade, and tells IT and the head. Reminder at 45 days from approval.
- Onboarding and probation: the head or HR ticks the six onboarding items; five days before probation
  ends the head records pass, extend or fail, BOD-01 approves; a pass records the grade from the next day
  and tells HR to sign the contract.
- Training (`/dao-tao`): the year's plan and budget, suggested from course goals and required
  certificates lapsing that year, approved by BOD-01 (reminder 31 January); a course of 10 million or more
  needs a commitment date and goes to BOD-01 as a training contract; the head reviews each course three
  months after it ends; the quarterly report gives hours per person against 40 a year, cost, plan held,
  required certificates in force and goals met.
- Leaving (tab «Nghỉ việc»): kind, date received, last day, receiver and handover plan go to BOD-01; the
  notice the law asks (45 / 30 / 3 days) is shown against what was given. Seats end on the last day and the
  account closes at 18:00 that day. The head confirms the handover. The settlement is drafted from the
  data (days unpaid, leave earned pro rata less taken, open advances, training refund on resignation)
  and goes to FIN-01 and BOD-01 within 14 days, then is marked paid; exit interview within 7 days.
- Grade or step changes are recorded by `ops.payroll`; the pay profile follows the latest in force.
- Not built: the succession list (Phụ lục A §7.4) beyond the exit interview's successor field.

## OP-04 rules as built

Built against Phụ lục H OP-04, Phụ lục E QT-HC-01, Phụ lục D QC-10 and QĐ-05/QĐ-07. It extends the
project register of letters (PL-06, `/cong-van`) instead of starting a second one: a project's letters
show in both places. HTQT's EMP records office was read for what to carry over: the running register
numbers, the handler with helpers (chủ trì, phối hợp), urgent and confidential flags, record files with a
retention term.

- Rights: `ops.letters` (ADM-01, ADM-03) registers, numbers, sends, keeps the seal book and the record
  files; `ops.letters.assign` (BOD-01) assigns. ADM-03 assigns «theo ủy quyền» through an ordinary
  delegation of BOD-01's seat. Everyone holding a seat writes letters out and sees the letters they
  write, handle or help on; project staff see their projects' letters; a confidential letter only its
  writer, handlers and the office.
- Letter in (`/van-thu`): registered the day it arrives with the next number of the year (số đến, also
  given by the project register). With a scan attached, the AI (`DocumentReader.letter`, light model)
  fills what the clerk left empty: kind, sender's number and date, sender, subject, project, state body,
  urgent, a two-sentence summary, and the seat it suggests with a due date (QĐ-07). A state body's letter
  about a project is sent at once to PMO-02 and Pháp chế (ADM-02) and stays visible to them.
- Assignment: BOD-01 names the handler, helpers, the due date and a direction; not assigned by the end of
  the day it arrived, BOD-01 is reminded, then ADM-01. Late handling goes to the handler, then ADM-01,
  then BOD-01. The handler closes it with the result, or answers it with a letter out.
- Letter out: written on `/van-thu/soan`, draft file attached on its page, then submitted — rule
  `LETTER_OUT` (the writer's head checks, BOD-01 signs) or `LETTER_OUT_LEGAL` when «Cần Pháp chế rà
  soát» is ticked (head, Pháp chế, BOD-01). Rejected or withdrawn, it goes back to draft. Signed, the
  office numbers it `[loại]-[số]/[năm]-HOME` (QĐ-05; one running number a year for all kinds), records
  paper-and-seal or digital signature, and the letter in it answers becomes answered. Not sent the day
  after signing, ADM-03 is reminded, then ADM-01.
- Seal book (QC-10 Điều 3): every sealed letter out is written in it with the signer; other sealed papers
  (contracts, minutes) are added by hand.
- Overdue report (step 5): the «Quá hạn» tab lists letters not assigned in the day, past their handling
  date, and signed but not sent, exportable; each Monday from 08:00 ADM-01 and ADM-03 get the count.
- Search: words match the register number, the sender's number, sender, subject, the AI summary and the
  draft's text.
- Record files (`/ho-so-luu-tru`, QC-10 Điều 4): a yearly list by project or department, code
  `HS-[năm]-[dự án|bộ phận]-[số]`, retention in years or for good (a project's files default to for good),
  where the paper is kept; next year's list is copied from last year's. Letters are filed into a file
  from their page. A file closed and past its term is destroyed by a council: minutes attached, rule
  `RECORD_DESTROY` (ADM-01 checks, BOD-01 approves).

## OP-06 rules as built

Built against Phụ lục H OP-06 and §8 (CTG-PROCURE interface), Phụ lục E QT-HC-02 and Phụ lục D QC-13.
Quotes, pooling and the order approval happen in CTG-PROCURE (HTQT Mua hàng); the ERP holds the need, the
hand-over to CTG-PROCURE, the receipt and the payment. The link is manual for now: the office types the
CTG-PROCURE reference and the order that comes back; an automatic link needs an endpoint on the HTQT side.

- Request (`/mua-sam`, everyone in a seat): lines with an estimated price, the date needed, an approved
  operating budget line (the budget panel shows what is left). Rule `PURCHASE`: the requester's head.
  Within 50 million, when the department's requests of the last 30 days add up past 50 million, the
  approver sees it in the title and on the page (QC-13 Điều 2, no splitting).
- `ops.purchase` (ADM-01, ADM-03): sends approved requests to CTG-PROCURE — several under one reference
  are pooled; records the order (number, supplier, tax code, amount with VAT, quotes). Above 50 million
  it needs three quotes (QC-13 Điều 3). Not ordered within 3 days of approval (10 days above 50 million),
  ADM-03 is reminded, then ADM-01.
- Receipt: only the requester accepts, never the person who recorded the order; «Chưa đạt» keeps it open
  and tells the buyer.
- Payment: «Lập đề nghị thanh toán» drafts an FI-02 `EXPENSE` spend request on the same budget line to the
  supplier; the office attaches the invoice and submits it as any spend request.
- Supplier score (QC-13 Điều 5): quality, delivery, price 1–5 after each order; an average below 3 over
  the last 12 months leaves the supplier out for 12 months — its next order is refused.

## OP-05 rules as built

Built against Phụ lục H OP-05 («nên có»), Phụ lục E QT-HC-03 and Phụ lục D QC-12; disposal on the
matrix line «Mua sắm, thanh lý TSCĐ, CCDC» (Quy chế tài chính Chương II).

- Rights: `ops.assets` (ADM-01, ADM-03) keeps the book; `ops.assets.view` (FIN-01, FIN-02, BOD-01,
  IC-01) reads it, the operating costs, and marks the count. Everyone sees the assets they hold and asks
  for cars.
- Book (`/tai-san`): code `TS-[TSCĐ|CCDC|IT|XE|PM]-[số]`, serial or plate, purchase date and cost, the
  MISA fixed-asset code for matching (the book exports to Excel), location, service interval, fuel norm
  for a vehicle. An asset bought through OP-06 is recorded from its purchase («Ghi sổ tài sản»).
- Hand-over (QC-12 Điều 2): the receiver confirms the record in the app; unconfirmed hand-overs, assets
  due for service and assets held by someone who has left are counted on top. Taking back sets the asset
  in stock or under repair. A leaver's assets are chased to ADM-03 on the last day.
- Service and repair are logged with their cost; the next service follows the interval and is chased on
  its date.
- Vehicle orders (QC-12 Điều 3): anyone in a seat asks with destination, purpose and times; ADM-03
  dispatches a free car (no overlapping trip) and a driver, site and state-body trips marked first; the
  trip log records kilometres, fuel and tolls, flagging fuel more than 10 % over the norm.
- Operating costs per asset and year: service, repair, fuel, tolls, km and litres per 100 km against the
  norm.
- Year-end count: opened for every asset not disposed of or lost; each marked found or not; rule
  `ASSET_COUNT` (ADM-01 checks, BOD-01 approves); what was not found is written off as lost. Reminded from
  1 December, due 31 December.
- Disposal: the council's minutes attached, then rule `ASSET` on the value the council set (≤ 20 million
  ADM-01, ≤ 500 million BOD-01, above it the group CEO; FIN-02 checks first).

## Close-out against the spec (21/11)

Checked again against Phụ lục H §6, Phụ lục D NQ-01, Phụ lục E QT-NS-03/05 and Phụ lục F. Added:

- NQ-01 leave and attendance rules (`ops/leave.ts`). A request filed with too little notice (3 working days
  before a leave of under 3 days, 7 before a longer one), overtime asked after the day, a forgotten punch or a
  trip reported afterwards is kept, never refused (meeting 10/11), and carries a `flag` the approver sees in
  the approval title and the person sees on `/cham-cong`. Sick leave carries none.
- Remote work, request kind `REMOTE`: grades N3–N5 only, registered before the day, one day in a
  Monday–Sunday week, single day; approved, it counts as a day worked.
- Carry-over: at most 5 days, usable until 31 March. On the first January run of the hourly job each
  profile's unused leave of last year (pro rata for a first year, nothing for someone who joined this year)
  becomes `leaveCarried` with `leaveCarriedYear`; after 31 March only what was taken by then still counts. HR
  can type at most 5, and only a change of the number re-stamps the year. The leaver's settlement uses the
  same rule.
- Trip advance: an approved trip on `/cham-cong` opens a new FI-02 advance with payee, date and purpose filled
  in. ĐM-01 rates are not in the documents, so the amount is typed.
- Staff reports `/bao-cao-nhan-su` (`ops/staff-reports.ts`): BC-M-04 by the 5th, BC-Q-05 by the 15th after
  a fiscal quarter, BC-Y-03 by 31 March (period = the competency round's year, over the fiscal year ending
  then). Drafted by the hourly job when the period ends (the year's in March), ADM-03 or ADM-01 adds the
  comment, only ADM-01 sends it to BOD-01, which freezes the figures; reopened by ADM-01. Reminders: ADM-01
  from the due day, BOD-01 three days after. «Vi phạm nội quy» counts the NQ-01 flags; there is no
  disciplinary register.
- Succession `/ke-nhiem` (QT-NS-03 step 5, Phụ lục A): candidates for the L1 and L2 seats with readiness (now,
  within 1 year, within 2 years), shown beside their latest competency score, verdict and IDP progress; ADM-01
  edits (`ops.rating`), BOD-01 reads. A candidate who has left is marked.
- BC-W-06: the Monday 08:00 office bell now also goes to BOD-01 and carries letters in hand, purchases waiting
  for approval or an order, and the Khối's meetings that week.
- Template «19 Tài sản» in «Nạp dữ liệu từ Excel» (`ops.assets`): a blank code is coded `TS-…` on load with a
  RECORD event, a known code or MISA code or serial updates the asset; a holder is matched by employee code or
  email and the asset becomes in use.

Still open: ĐM-01 per-diem rates, a disciplinary register, holidays in «Ngày nghỉ» must be kept current for the
notice count, CTG-PROCURE automatic link.
