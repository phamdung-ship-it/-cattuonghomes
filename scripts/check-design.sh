#!/bin/sh
# Fails when a screen bypasses the design system (DESIGN_SYSTEM.md, "Hard rules").
# Old violations (hand-built tables, browser date pickers, unpaged lists, lists without row actions) sit in
# scripts/design-debt.txt so the check stays green and only a new one turns it red: a check that is always red stops
# being read. Fix a file, then drop its line.
status=0
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root" || exit 1
files=$(git ls-files 'apps/web/src/**' 'packages/ui/src/**' | grep -E '\.(tsx?|css)$' | grep -v 'packages/ui/src/theme.css')

colours=$(echo "$files" | xargs grep -nE "#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\(|-\[#" 2>/dev/null)
[ -n "$colours" ] && { echo "Colour values outside packages/ui/src/theme.css:"; echo "$colours"; status=1; }

# Personal screens live on the desk only (DESK in modules.tsx); a subsystem menu listing one sends people hunting for
# their own work inside a module.
menu=apps/web/src/lib/modules.tsx
desk=$(awk '/^export const DESK/{on=1} on{print} on&&/^};/{exit}' "$menu" | grep -oE "href: '/[^']+'" | grep -v "href: '/'$")
# Exceptions, the Khối's own menus chosen 1:1 by the user on 30/11: QLDA's «Hộp duyệt tập trung», Kinh doanh's «Việc của tôi»,
# HCNS's «Việc chờ tôi duyệt».
leaked=$(awk '/^export const DESK/{on=1} !on{print} on&&/^};/{on=0}' "$menu" | grep -nF "$desk" 2>/dev/null | grep -vF "{ href: '/phe-duyet', label: 'Hộp duyệt tập trung', icon: <BadgeCheck />, section: 'Tập đoàn và Điều hành' }" | grep -vF "{ href: '/nhiem-vu', label: 'Việc của tôi', icon: <ListTodo />, section: '01 Tổng quan điều hành', perm: null }" | grep -vF "{ href: '/phe-duyet', label: 'Việc chờ tôi duyệt', icon: <Inbox />, group: 'TỔNG QUAN', perm: null }")
[ -n "$desk" ] && [ -n "$leaked" ] && { echo "Personal screen listed in a subsystem menu; keep it in DESK only ($menu):"; echo "$leaked"; status=1; }

# The account list is the admin's; a people picker elsewhere gets 403 and shows «Không tìm thấy». Use loadPeople.
accounts=$(echo "$files" | grep '^apps/web/' | grep -v 'tai-khoan/' | xargs grep -nF "'/api/accounts" 2>/dev/null; echo "$files" | grep '^apps/web/' | grep -v 'tai-khoan/' | xargs grep -nF '`/api/accounts' 2>/dev/null)
[ -n "$accounts" ] && { echo "Account list called outside account admin; pick people with loadPeople (lib/people.ts):"; echo "$accounts"; status=1; }

screens=$(echo "$files" | grep '^apps/' | xargs grep -l "<DataTable" 2>/dev/null)
found=$(
  echo "$files" | grep -v 'packages/ui/src/components/data-table.tsx' | xargs grep -l "<table" 2>/dev/null | sed 's/^/table /'
  echo "$files" | xargs grep -lE 'type="(date|datetime-local|month|time|week)"' 2>/dev/null | sed 's/^/native-date /'
  # The browser's own file box shows English («Choose File»); FilePicker or a hidden input behind a button instead.
  echo "$files" | grep -v 'packages/ui/src/components/file-picker.tsx' | xargs grep -nE 'type="file"' 2>/dev/null | grep -vE 'hidden|sr-only' | cut -d: -f1 | sort -u | sed 's/^/native-file /'
  # A list screen pages on the server. Only a list that stays short by nature (a seat's holders) may skip it, and says so.
  echo "$screens" | xargs grep -L "paging=\|short list:" 2>/dev/null | sed 's/^/paging /'
  # A row that opens a record also carries its main step on the row (approve, send, edit, delete), so nobody has to open
  # the record to act. A list with nothing to do on a row says so with a 'read only:' comment.
  echo "$screens" | xargs grep -l "onRowClick" 2>/dev/null | xargs grep -L "kind: 'actions'\|RowAction\|read only:" 2>/dev/null | sed 's/^/row-actions /'
  # Every list can be searched: nobody scrolls a table to find a row. A list loaded whole gets its own box from
  # DataTable; a list paged on the server must pass `search` (its API reads q), or say why not with 'no search:'.
  echo "$screens" | xargs grep -l "paging={[a-z]" 2>/dev/null | xargs grep -L "search=\|no search:" 2>/dev/null | sed 's/^/search /'
  # Records that lapse (ủy quyền, hợp đồng, hạn mức, chính sách) can be told apart: a column naming an end date sets
  # `expires: true`, which gives the «Còn hiệu lực / Hết hiệu lực» filter; otherwise say why with 'no expiry filter:'.
  echo "$screens" | xargs grep -lE "header: '[^']*(hết hạn|Hết hạn|hiệu lực đến|Hiệu lực đến|Ngày kết thúc|Hạn uỷ quyền|Hạn ủy quyền)" 2>/dev/null | xargs grep -L "expires: true\|no expiry filter:" 2>/dev/null | sed 's/^/expiry /'
  # DataTable keeps every row one line and cuts text with «…»; a cell that wraps or clamps itself makes rows ragged again
  # (02/12/2026, «tiring to look at»). Prose read in place, such as two clauses side by side, marks its column `wrap: true`.
  # Every list exports what it shows («Xuất Excel» in DataTable); one turned off says why, so it is a choice, not a slip.
  echo "$screens" | while IFS= read -r f; do [ -n "$f" ] && awk -v f="$f" '/^[[:space:]]*noExport([^A-Za-z]|$)/ && prev !~ /no export:/ { print "no-export " f; exit } { prev = $0 }' "$f"; done
  # A pick-list reads by name: «Kế toán – Tài chính», not «FIN»; the code goes in `hint` (small print, still searchable).
  # Option lists of codes alone, or code first, came back on department and project filters (03/12/2026).
  echo "$files" | grep '^apps/web/' | xargs grep -lE 'label: *[a-zA-Z_.]*(\.code|Code) *[,})]|label: `\$\{[a-zA-Z_.]+\.code\} · \$\{[a-zA-Z_.]+\.(name|title|displayName)' 2>/dev/null | sed 's/^/code-label /'
  # One tab row per page: TabLinks and Tabs (packages/ui tab-links.tsx) draw any second row as a segmented control. A
  # hand-built tab row skips that and brings back two rows of underlined tabs (03/12/2026).
  echo "$files" | grep -v 'packages/ui/src/components/tab-links.tsx' | xargs grep -l 'role="tablist"' 2>/dev/null | sed 's/^/tab-row /'
  # An AI action is shown greyed with its reason when no key is set (AiButton), never hidden: hiding it read as «not built»
  # to testers on a server without the key (03/12/2026).
  echo "$files" | grep '^apps/web/' | grep -v 'components/ai-button.tsx' | xargs grep -lE "(aiReady|\\.ai|canRead) && *<Button" 2>/dev/null | sed 's/^/ai-hidden /'
  echo "$files" | grep '^apps/web/' | xargs grep -nE "header: '" 2>/dev/null | grep -E 'line-clamp-[0-9]|whitespace-(normal|pre)|break-words' | grep -v 'wrap: true' | cut -d: -f1 | sort -u | sed 's/^/cell-wrap /'
  # Settled 03/12/2026 after the owner found QLDA screens cluttered, empty and dead-ended (57-60.png); each kind is checked
  # app-wide. stat-cards: past four cards in one row they stop answering «what needs me»; merge the rest into hints or a filter.
  echo "$files" | grep '^apps/web/src/app/' | xargs grep -l "<StatCard" 2>/dev/null | xargs node scripts/check-stat-rows.mjs
  # flush: a Card without padding whose first child is not a padded piece puts text against the border.
  echo "$files" | grep '^apps/web/src/app/' | xargs grep -lE "<Card( |>)" 2>/dev/null | xargs node scripts/check-flush-cards.mjs
  # empty-col: a column that can never hold a value only widens the table; leave it out until the data exists.
  echo "$files" | grep '^apps/web/src/app/' | xargs grep -lE "header: '.*value: \(\) => (null|undefined|'')" 2>/dev/null | sed 's/^/empty-col /'
  # dead-end: a list whose rows neither open nor carry an action; a report that is only read says so with 'read only:'.
  echo "$screens" | grep '^apps/web/src/app/' | xargs grep -L "onRowClick\|kind: 'actions'\|RowAction\|read only:" 2>/dev/null | sed 's/^/dead-end /'
)
debt=$(grep -v '^#' scripts/design-debt.txt 2>/dev/null | grep .)
new=$(echo "$found" | grep . | grep -vxF "$debt")
[ -n "$new" ] && { echo "New design-rule violations (table: use DataTable; native-date: use DatePicker or DateTimePicker; native-file: use FilePicker; paging: add paging or a 'short list:' note; row-actions: add a row action column or a 'read only:' note; search: give the DataTable a search box or a 'no search:' note; cell-wrap: let DataTable cut the text, or mark the column wrap: true; no-export: put a '// no export: <reason>' line right above noExport; expiry: mark the end-date column 'expires: true' or add a 'no expiry filter:' note; stat-cards: keep at most four StatCards in a row; flush: pad the Card or wrap its content in CardContent; empty-col: drop the column that is always empty; dead-end: open the row, give it an action, or add a 'read only:' note; tab-row: use TabLinks or Tabs from @home/ui; code-label: label an option by name and put the code in hint; ai-hidden: use AiButton ready={…} instead of hiding the AI action):"; echo "$new"; status=1; }
paid=$(echo "$debt" | grep . | grep -vxF "$found")
[ -n "$paid" ] && { echo "Fixed, remove from scripts/design-debt.txt:"; echo "$paid"; status=1; }
[ -n "$debt" ] && echo "Design debt left: $(echo "$debt" | grep -c 'paging ') unpaged lists, $(echo "$debt" | grep -c 'row-actions ') lists without row actions, $(echo "$debt" | grep -c 'search ') lists without search."
node scripts/check-picklists.mjs || status=1
# A hook after an early return crashes the screen only when the data arrives (React error #310), which no build catches.
apps/web/node_modules/.bin/oxlint -c .oxlintrc.json --quiet apps/web/src packages/ui/src || { echo "Hook order broken (rules of hooks): move the hook above any early return."; status=1; }

# Menu items and tabs resolve by path and query (packages/ui/src/lib/nav-match.ts): a screen listed in several subsystem
# menus keeps the subsystem it was opened from, and a tab or menu item with a query lights itself, not its sibling.
(cd apps/web && ../../node_modules/.bin/vitest run --silent >/dev/null 2>&1) || { echo "Menu or tab resolves to the wrong subsystem or item (cd apps/web && npx vitest run)."; status=1; }

# The chat answers "where do I enter this" from a map of menus, the user guide and API routes; it must follow them.
node scripts/build-chat-guide.mjs --check || status=1

exit $status
