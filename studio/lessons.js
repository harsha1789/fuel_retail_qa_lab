/* Recon Studio - lesson content, written in plain language.
   Per step:
     title    the question, in plain words
     why      one line: why it matters
     plain    one or two sentences: how we check it (no jargon)
     sql      the query (setup = preparation that runs first)
     how      line-by-line SQL notes (folded away by default)
     tip      what to look at in the table
     insight  (results, ctx) -> { tone, headline, html }  computed from the REAL result */

const fmt = (n, d = 2) => n == null ? "NULL" : Number(n).toLocaleString("en-IN", { maximumFractionDigits: d });
const rs = n => "₹" + fmt(n, 0);
const last = res => res[res.length - 1];
const objs = res => { const r = last(res); return r.rows.map(row => Object.fromEntries(r.columns.map((c, i) => [c, row[i]]))); };
const sumOf = (arr, k) => arr.reduce((a, o) => a + (Number(o[k]) || 0), 0);

const DW_PIPE = [
  { id: "source", label: "Station sales files", sub: "sent by billing machines" },
  { id: "etl", label: "Loading job", sub: "cleans & checks" },
  { id: "target", label: "Warehouse", sub: "where data lands" },
  { id: "rejects", label: "Rejected list", sub: "refused, with a reason" },
  { id: "report", label: "Reports", sub: "Finance & dashboard" },
];
const BIG_PIPE = [
  { id: "source", label: "Old system", sub: "1.2M sales" },
  { id: "etl", label: "Migration", sub: "copy job" },
  { id: "target", label: "New system", sub: "1.2M sales" },
  { id: "report", label: "Our check", sub: "are they identical?" },
];

const FP = () => `printf('%s|%s|%s|%s|%s|%.2f|%.2f|%s|%s', txn_id, market_id, date_key,
         station_id, product_code, qty, amount, txn_type,
         COALESCE(payment_method, '<NULL>'))`;

const BIG_SETUP = `-- Give every row a fingerprint ONCE and store it (a few seconds the first time)
CREATE TEMP TABLE IF NOT EXISTS src_h AS
SELECT txn_id, market_id, date_key, hash32(${FP()}) AS h
FROM src_txn;

CREATE TEMP TABLE IF NOT EXISTS tgt_h AS
SELECT txn_id, market_id, date_key, hash32(${FP()}) AS h
FROM tgt_txn;

-- Indexes make lookups fast (like the index at the back of a book)
CREATE INDEX IF NOT EXISTS ix_src_h_part ON src_h (market_id, date_key);
CREATE INDEX IF NOT EXISTS ix_tgt_h_part ON tgt_h (market_id, date_key);
CREATE INDEX IF NOT EXISTS ix_src_h_id   ON src_h (txn_id);
CREATE INDEX IF NOT EXISTS ix_tgt_h_id   ON tgt_h (txn_id);`;

const BIG_SUSPECTS = `${BIG_SETUP}

-- The market-days whose fingerprint totals differ
CREATE TEMP TABLE IF NOT EXISTS bad_partitions AS
WITH s AS (SELECT market_id, date_key, COUNT(*) n, SUM(h) h FROM src_h GROUP BY 1, 2),
     t AS (SELECT market_id, date_key, COUNT(*) n, SUM(h) h FROM tgt_h GROUP BY 1, 2)
SELECT COALESCE(s.market_id, t.market_id) AS market_id, COALESCE(s.date_key, t.date_key) AS date_key
FROM s FULL OUTER JOIN t ON t.market_id = s.market_id AND t.date_key = s.date_key
WHERE s.h IS NOT t.h OR s.n IS NOT t.n;

-- Copy only the rows from those market-days into two small tables
CREATE TEMP TABLE IF NOT EXISTS s_sus AS
SELECT x.* FROM src_txn x
JOIN src_h h ON h.txn_id = x.txn_id
JOIN bad_partitions p ON p.market_id = h.market_id AND p.date_key = h.date_key;
CREATE TEMP TABLE IF NOT EXISTS t_sus AS
SELECT x.* FROM tgt_txn x
JOIN tgt_h h ON h.txn_id = x.txn_id
JOIN bad_partitions p ON p.market_id = h.market_id AND p.date_key = h.date_key;
CREATE INDEX IF NOT EXISTS ix_s_sus ON s_sus (txn_id);
CREATE INDEX IF NOT EXISTS ix_t_sus ON t_sus (txn_id);`;


window.INTRO = {
  what: `<b>Data reconciliation</b> means proving that the data that <b>arrived</b> is exactly the data that was <b>sent</b>: nothing lost, nothing added twice, nothing changed.`,
  analogy: `Think of checking a delivery. The invoice says <b>100 items, ₹50,000</b>. You <b>count</b> the boxes, check the <b>prices</b> match, and look for anything <b>broken or missing</b>.
    If something doesn't match, you find out <b>which item</b> and <b>why</b>. Data reconciliation is the same, for millions of records.`,
  story: `<b>Northstar Energy</b> (a made-up company) has 40 fuel stations. Every night each station's billing machine (POS) sends that day's sales as a file.
    A loading job puts them into a <b>warehouse</b> (a database), and Finance builds its revenue report and dashboard from it.
    The question every manager asks: <b>"Can I trust these numbers?"</b> You're the tester who proves it.`,
  wrongs: [
    ["Lost", "Sales that never reach the warehouse, with no error message."],
    ["Doubled", "The same sale loaded twice, so revenue is too high."],
    ["Changed", "Amounts, dates or labels altered on the way."],
    ["Hidden", "Blank fields, odd values, or whole days missing."],
  ],
  how: ["Read the <b>question</b> (top right).", "Read the <b>answer</b> in the coloured box (left).", "Look at the <b>table</b>: it's the evidence.", "Curious how? Look at the <b>SQL</b> on the right. You can edit it and press Run."],
  process: [
    ["Agree what 'correct' means", "Write down the rules first: which records should arrive, what gets rejected, how amounts are calculated."],
    ["Count", "Do the numbers of records match? Sent = arrived + rejected."],
    ["Add up", "Do the totals match: money, litres, quantities?"],
    ["Compare record by record", "Match each record by its ID. Which are missing, extra, or changed?"],
    ["Explain every difference", "Find the pattern and the root cause. That becomes your defect report."],
    ["Automate", "Turn the checks into rules that run after every load and stop bad data."],
  ],
  types: [
    { name: "Row count reconciliation", plain: "Count records on both sides. The quickest first check.", example: "File sent 24,085 sales. Do 24,085 arrive (or get rejected)?", go: ["A", 1] },
    { name: "Record-level (missing / extra) reconciliation", plain: "Match records by ID to find exactly which ones are missing or extra.", example: "Which 260 sales never arrived, and why?", go: ["A", 3] },
    { name: "Reject / exception reconciliation", plain: "Check that rejected records were rejected for a good reason.", example: "5,000 good sales rejected because of a date-format bug.", go: ["A", 4] },
    { name: "Duplicate check", plain: "Each record should appear exactly once.", example: "25 sales loaded twice, so revenue is too high.", go: ["A", 5] },
    { name: "Amount (totals) reconciliation", plain: "Add up money and quantities on both sides and compare.", example: "Total in files vs total in warehouse.", go: ["A", 6] },
    { name: "Field-level (column) reconciliation", plain: "Compare each important field of each record: amount, date, codes.", example: "Paise cut off; 5 October stored as 10 May.", go: ["A", 7] },
    { name: "Hash / checksum reconciliation", plain: "Turn each row into a fingerprint number and compare fingerprints. Checks every column of millions of rows fast.", example: "Migration of 1.2 million sales to a new system.", go: ["B", 2] },
    { name: "Drill-down (partition) reconciliation", plain: "Compare group totals (market, day) and only inspect the groups that differ.", example: "Only 3% of groups need a closer look.", go: ["B", 4] },
    { name: "Two-way (full outer join) reconciliation", plain: "Look from both sides at once and label every record: OK, missing, extra or changed.", example: "153 bad rows found out of 1.2 million.", go: ["B", 6] },
    { name: "Sample-based checking", plain: "Check a small slice in detail. Good for checking logic, but it misses rare problems.", example: "A 1% sample finds 0 of 153 problems.", go: ["B", 8] },
    { name: "Data quality (boundary) checks", plain: "Look for blanks, copies, unusual values, and days with no data.", example: "820 station-days with no sales at all.", go: ["C", 1] },
    { name: "Automated reconciliation", plain: "Rules that run after every load, with a stop button for bad data.", example: "14 rules run nightly, and a critical failure stops publishing.", go: ["D", 1] },
    { name: "Release-to-release (regression) reconciliation", plain: "Compare the old and new version's output to catch anything that broke.", example: "A 'tidy-up' wiped all fleet-card payment labels.", go: ["E", 1] },
    { name: "Report-to-source (BI) reconciliation", plain: "Recalculate dashboard numbers from the data and compare.", example: "The average-sale card is more than 10× too high.", go: ["F", 1] },
  ],
  realWorld: "In the real world you'll also meet: bank reconciliation (bank statement vs company ledger), inventory reconciliation (stock counted vs stock on paper), payment reconciliation (payments received vs invoices) and system-to-system reconciliation (e.g. SAP vs data warehouse). They all use the same steps: count, add up, compare record by record, explain the differences.",
};

window.MODULES = [
// =====================================================================================
{
  id: "A", title: "Did all the data arrive?", short: "Did it all arrive?", db: "dw", pipeline: DW_PIPE,
  learn: "Counting, finding missing sales, duplicates, wrong amounts and wrong dates.",
  story: `Every night, each station's billing machine (POS, Point of Sale) sends a file of that day's sales, and the files are loaded into the warehouse. A new version of the loading job has just gone live.
    <b>Our job:</b> prove that every sale from the station sales files is either in the warehouse or on the rejected list, with the correct amount and date.`,
  steps: [
    {
      title: "How many sales were sent, and how many arrived?", focus: ["source", "target", "rejects"],
      why: "If the numbers don't add up, sales were lost (or doubled) along the way.",
      plain: "Count the rows in each sales file, in the warehouse, and in the rejected list. <b>Sent</b> should equal <b>arrived + rejected</b>.",
      sql: `SELECT 'Sent: sales file A' AS what, COUNT(*) AS rows FROM stg_pos_feed_a
UNION ALL
SELECT 'Sent: sales file B',          COUNT(*)         FROM stg_pos_feed_b
UNION ALL
SELECT 'Arrived: warehouse',          COUNT(*)         FROM fact_sales
UNION ALL
SELECT 'Rejected list',               COUNT(*)         FROM etl_rejects;`,
      how: ["<code>COUNT(*)</code> counts the rows in a table.", "<code>UNION ALL</code> stacks the four answers into one small table."],
      tip: "Add 'Arrived' + 'Rejected' and compare with file A + file B.",
      insight: (res) => {
        const o = objs(res); const src = o[0].rows + o[1].rows, tgt = o[2].rows, rej = o[3].rows, gap = src - tgt - rej;
        return { tone: gap === 0 ? "good" : "bad",
          headline: gap > 0 ? `${fmt(gap)} sales are unaccounted for.` : gap < 0 ? `The warehouse has ${fmt(-gap)} more rows than were sent.` : "The numbers add up.",
          html: `Sent: <b>${fmt(src)}</b>. Arrived + rejected: ${fmt(tgt)} + ${fmt(rej)} = <b>${fmt(tgt + rej)}</b>.
            <br>One catch: billing machines sometimes send the <i>same</i> sale twice, so this rough count can mislead. The next step counts each sale only once.` };
      },
    },
    {
      title: "Does each sales file add up?", focus: ["source", "target", "rejects"],
      why: "A whole region can go missing while the grand total still looks 'close enough'.",
      plain: "The same check, done separately for each file and counting each <b>sale ID</b> only once. The last column, <b>unexplained</b>, must be <b>0</b>.",
      sql: `WITH sent AS (
  SELECT 'File A' AS file, COUNT(DISTINCT txn_id) AS sent FROM stg_pos_feed_a
  UNION ALL
  SELECT 'File B', COUNT(DISTINCT TransactionNo) FROM stg_pos_feed_b
),
arrived  AS (SELECT CASE source_system WHEN 'FEED_A' THEN 'File A' ELSE 'File B' END AS file,
                    COUNT(DISTINCT txn_id) AS arrived  FROM fact_sales  GROUP BY 1),
rejected AS (SELECT CASE source_system WHEN 'FEED_A' THEN 'File A' ELSE 'File B' END AS file,
                    COUNT(DISTINCT txn_id) AS rejected FROM etl_rejects GROUP BY 1)
SELECT s.file, s.sent,
       COALESCE(a.arrived, 0)  AS arrived,
       COALESCE(r.rejected, 0) AS rejected,
       s.sent - COALESCE(a.arrived, 0) - COALESCE(r.rejected, 0) AS unexplained
FROM sent s
LEFT JOIN arrived  a USING (file)
LEFT JOIN rejected r USING (file);`,
      how: ["<code>COUNT(DISTINCT txn_id)</code> counts each sale ID once, even if it was sent twice.",
        "Three small tables (sent, arrived, rejected) are made with <code>WITH</code> and then lined up by file.",
        "<b>unexplained</b> = sent − arrived − rejected."],
      tip: "Red cells in 'unexplained' are sales that went nowhere.",
      highlight: [{ col: "unexplained", when: "nonzero" }],
      insight: (res) => {
        const bad = objs(res).filter(o => o.unexplained !== 0);
        if (!bad.length) return { tone: "good", headline: "Both files add up.", html: "Every sale is either in the warehouse or on the rejected list." };
        return { tone: "bad", headline: `${fmt(sumOf(bad, "unexplained"))} sales vanished: not loaded, and not rejected.`,
          html: bad.map(o => `${o.file}: <b>${fmt(o.unexplained)}</b> missing`).join(" · ") +
            `<br>This is called <b>silent loss</b>: there's no error message, so nobody notices. Next: <i>which</i> sales?` };
      },
    },
    {
      title: "Which sales disappeared?", focus: ["source", "target", "rejects"],
      why: "To get it fixed, we need to show exactly which sales are lost and what they have in common.",
      plain: "Take every sale from the files, look for it in the warehouse and in the rejected list, and keep only the sales found in <b>neither</b> place.",
      sql: `WITH sent AS (
  SELECT DISTINCT txn_id, txn_type, '[' || product_code || ']' AS product_code, 'File A' AS file
  FROM stg_pos_feed_a
  UNION
  SELECT DISTINCT TransactionNo, Type, '[' || ItemCode || ']', 'File B'
  FROM stg_pos_feed_b
)
SELECT s.file, s.txn_type AS sale_type, s.product_code, COUNT(*) AS missing
FROM sent s
LEFT JOIN fact_sales  f ON f.txn_id = s.txn_id   -- look for it in the warehouse
LEFT JOIN etl_rejects r ON r.txn_id = s.txn_id   -- look for it in the rejected list
WHERE f.txn_id IS NULL                           -- not found in the warehouse
  AND r.txn_id IS NULL                           -- and not found in the rejected list
GROUP BY 1, 2, 3
ORDER BY missing DESC;`,
      how: ["<code>LEFT JOIN</code> keeps every sale from the files, even when there's no match. A missing match shows up as <code>NULL</code> (empty).",
        "<code>WHERE … IS NULL</code> keeps only the sales with no match in either place. Testers call this an <b>anti-join</b>.",
        "Product codes are wrapped in <code>[ ]</code> so hidden spaces become visible, e.g. <code>[LUB-HX7 ]</code>."],
      tip: "Look at 'sale_type' and 'product_code'. Which kinds of sales go missing?",
      insight: (res, ctx) => {
        const o = objs(res); if (!o.length) return { tone: "good", headline: "Nothing disappeared.", html: "Every sale is accounted for." };
        const total = sumOf(o, "missing");
        const refunds = sumOf(o.filter(x => x.sale_type === "REFUND"), "missing");
        const messy = sumOf(o.filter(x => /\[ |\s\]|\[[a-z]/.test(x.product_code)), "missing");
        const other = total - refunds - messy;
        let h = "<ul>";
        if (refunds) h += `<li><b>${fmt(refunds)} refunds</b> (money given back to customers) were thrown away. So revenue looks <b>higher than it really is</b>.</li>`;
        if (messy) h += `<li><b>${fmt(messy)} engine-oil sales</b> from the South have codes with extra spaces or small letters (<code>[lub-hx5]</code>). The job didn't recognise them, so it dropped them.</li>`;
        if (other > 0) h += ctx.release === "1.1"
          ? `<li><b>${fmt(other)} other sales</b> were made at the same station in the same second as another sale. The new version deleted them, thinking they were copies.</li>`
          : `<li>${fmt(other)} other sales: try investigating them yourself.</li>`;
        return { tone: "bad", headline: `${fmt(total)} sales disappeared. Here's what they have in common:`, html: h + "</ul>" };
      },
    },
    {
      title: "Why were sales rejected?", focus: ["etl", "rejects"],
      why: "Rejecting bad data is good. But a bug can reject thousands of perfectly good sales.",
      plain: "Count the rejected sales by reason.",
      sql: `SELECT CASE source_system WHEN 'FEED_A' THEN 'File A' ELSE 'File B' END AS file,
       reject_reason AS reason,
       COUNT(*)      AS rejected
FROM etl_rejects
GROUP BY 1, 2
ORDER BY rejected DESC;`,
      how: ["<code>GROUP BY</code> makes one row per file + reason, and <code>COUNT(*)</code> counts each group."],
      tip: "A few dozen rejects is normal. Thousands for one reason is a bug.",
      highlight: [{ col: "rejected", when: "gt", value: 100 }],
      insight: (res) => {
        const o = objs(res); const big = o.filter(x => x.rejected > 100);
        if (!big.length) return { tone: "good", headline: `Only ${fmt(sumOf(o, "rejected"))} sales rejected, all for real problems.`, html: "Unknown station, missing product, zero price and so on. That's the job doing its work." };
        return { tone: "bad", headline: `${fmt(sumOf(big, "rejected"))} good South-region sales were rejected because their dates were read wrongly.`,
          html: `The South billing machines write dates as <b>day/month/year</b> (25/10/2026). This version reads them as <b>month/day/year</b>.
            There's no month 25, so the sale is rejected as a "bad date". And 05/10/2026 (5 October) is read as <b>10 May</b>, outside the reporting period, so it's rejected too.` };
      },
    },
    {
      title: "Was any sale loaded twice?", focus: ["target"],
      why: "A sale stored twice means its money is counted twice.",
      plain: "Every sale has a unique ID. Look for IDs that appear more than once in the warehouse.",
      sql: `SELECT f.txn_id                 AS sale_id,
       COUNT(*)                 AS times_in_warehouse,
       MIN(f.amount)            AS amount,
       (SELECT COUNT(*) FROM stg_pos_feed_a a WHERE a.txn_id = f.txn_id) AS times_in_sales_file
FROM fact_sales f
GROUP BY f.txn_id
HAVING COUNT(*) > 1          -- keep only IDs that appear more than once
ORDER BY f.txn_id;`,
      how: ["<code>GROUP BY txn_id</code> + <code>HAVING COUNT(*) &gt; 1</code> is the standard way to find duplicates.",
        "The last column counts the same ID in the sales file, to show where the copy came from."],
      tip: "Each row is a sale stored more than once.",
      insight: (res) => {
        const o = objs(res); if (!o.length) return { tone: "good", headline: "No sale is stored twice.", html: "Each sale ID appears exactly once." };
        const extra = o.reduce((a, x) => a + x.amount * (x.times_in_warehouse - 1), 0);
        return { tone: "bad", headline: `${o.length} sales were loaded twice, adding ${rs(extra)} of revenue that never happened.`,
          html: "The billing machine sent them twice (a re-send after a network glitch). The loading job should keep only one copy." };
      },
    },
    {
      title: "Do the amounts match?", focus: ["source", "target"],
      why: "Even if every sale arrived, the amounts could have changed on the way.",
      plain: "For every sale found in both places, compare the amount in the file with the amount in the warehouse.",
      sql: `WITH file_amount AS (
  SELECT DISTINCT txn_id, CAST(amount AS REAL) AS amount FROM stg_pos_feed_a
  UNION ALL
  SELECT DISTINCT TransactionNo, CAST(LineAmount AS REAL) FROM stg_pos_feed_b
),
wh_amount AS (SELECT txn_id, MIN(amount) AS amount FROM fact_sales GROUP BY txn_id)
SELECT COUNT(*)                                AS sales_compared,
       ROUND(SUM(f.amount), 2)                 AS total_in_files,
       ROUND(SUM(w.amount), 2)                 AS total_in_warehouse,
       ROUND(SUM(f.amount) - SUM(w.amount), 2) AS difference,
       SUM(ABS(f.amount - w.amount) > 0.001)   AS sales_with_wrong_amount
FROM file_amount f
JOIN wh_amount w ON w.txn_id = f.txn_id;`,
      how: ["Files store numbers as text, so <code>CAST(… AS REAL)</code> turns them into numbers.",
        "<code>JOIN</code> lines up each sale's two amounts by sale ID.",
        "<code>SUM(condition)</code> counts how many rows meet the condition."],
      tip: "'difference' and 'sales_with_wrong_amount' should both be 0.",
      highlight: [{ col: "difference", when: "nonzero" }, { col: "sales_with_wrong_amount", when: "nonzero" }],
      insight: (res) => {
        const o = objs(res)[0];
        if (!o.sales_with_wrong_amount) return { tone: "good", headline: "Every amount matches the file exactly.", html: `${fmt(o.sales_compared)} sales checked.` };
        return { tone: "bad", headline: `${fmt(o.sales_with_wrong_amount)} sales have a different amount: ₹${fmt(o.difference)} lost in total.`,
          html: "The total gap looks small, but it's spread over thousands of sales. Next step: what exactly changed?" };
      },
    },
    {
      title: "What exactly changed in the amounts?", focus: ["source", "target"],
      why: "A defect report needs the exact pattern, not a guess.",
      plain: "List some sales whose amount changed, with the file amount and the warehouse amount side by side.",
      sql: `WITH file_amount AS (
  SELECT DISTINCT txn_id, CAST(amount AS REAL) AS amount FROM stg_pos_feed_a
  UNION ALL
  SELECT DISTINCT TransactionNo, CAST(LineAmount AS REAL) FROM stg_pos_feed_b
),
wh_amount AS (SELECT txn_id, MIN(amount) AS amount FROM fact_sales GROUP BY txn_id)
SELECT f.txn_id                      AS sale_id,
       f.amount                      AS amount_in_file,
       w.amount                      AS amount_in_warehouse,
       ROUND(f.amount - w.amount, 2) AS difference
FROM file_amount f JOIN wh_amount w ON w.txn_id = f.txn_id
WHERE ABS(f.amount - w.amount) > 0.001
LIMIT 20;`,
      how: ["The same comparison as before, but listing rows instead of adding them up. <code>LIMIT 20</code> shows the first 20."],
      tip: "Look at the warehouse amounts. What do they have in common?",
      highlight: [{ col: "difference", when: "nonzero" }],
      insight: (res) => {
        const o = objs(res); if (!o.length) return { tone: "good", headline: "No amount was changed.", html: "" };
        if (o.every(x => Number.isInteger(x.amount_in_warehouse)))
          return { tone: "bad", headline: "The paise are being cut off: ₹3,998.04 becomes ₹3,998.",
            html: "Every warehouse amount is a whole number. It's a small loss per sale, but it adds up, and the Finance report no longer matches the billing machines." };
        return { tone: "bad", headline: "Amounts differ.", html: "Look for a pattern: same size, same sign, same product?" };
      },
    },
    {
      title: "Are the South region's dates correct?", focus: ["source", "etl", "target"],
      why: "A sale stored on the wrong date lands in the wrong day's and month's report, and nobody notices.",
      plain: "Rebuild the real date of each South sale (written day/month/year) and compare it with the date stored in the warehouse.",
      sql: `WITH south AS (
  SELECT DISTINCT TransactionNo, TxnDateTime,
         SUBSTR(TxnDateTime,7,4) || '-' || SUBSTR(TxnDateTime,4,2) || '-' || SUBSTR(TxnDateTime,1,2) AS real_date
  FROM stg_pos_feed_b
),
wh AS (SELECT txn_id, MIN(date_key) AS date_key FROM fact_sales WHERE source_system = 'FEED_B' GROUP BY txn_id)
SELECT CASE WHEN wh.txn_id IS NULL           THEN 'Not in warehouse'
            WHEN wh.date_key = s.real_date   THEN 'Correct date'
            ELSE 'WRONG date' END                                   AS result,
       COUNT(*)                                                      AS sales,
       MAX(s.TxnDateTime || '  →  stored as ' || COALESCE(wh.date_key, '(nothing)')) AS example
FROM south s LEFT JOIN wh ON wh.txn_id = s.TransactionNo
GROUP BY 1
ORDER BY sales DESC;`,
      how: ["<code>SUBSTR</code> cuts <code>25/10/2026</code> into pieces and rebuilds it as <code>2026-10-25</code>.",
        "<code>CASE</code> gives each sale a label: correct date, wrong date, or not in the warehouse."],
      tip: "Ideally almost everything is 'Correct date'.",
      highlight: [{ col: "result", when: "in", value: ["WRONG date", "Not in warehouse"] }],
      insight: (res) => {
        const o = objs(res); const g = k => (o.find(x => x.result === k) || { sales: 0 }).sales;
        const total = sumOf(o, "sales"), wrong = g("WRONG date"), nl = g("Not in warehouse");
        if (wrong === 0) return { tone: nl < total * 0.02 ? "good" : "warn", headline: "The dates are now correct.",
          html: nl ? `${fmt(nl)} South sales are still missing, but not because of dates: they're the engine-oil code problem from step 3. Same cause, so report it as <b>one</b> defect.` : "" };
        return { tone: "bad", headline: `Only ${fmt(g("Correct date"))} of ${fmt(total)} South sales have the right date.`,
          html: `<ul><li><b>${fmt(nl)}</b> aren't in the warehouse at all (rejected as "bad date").</li><li><b>${fmt(wrong)}</b> are stored on the <b>wrong date</b>: day and month swapped, so 5 October becomes 10 May.</li></ul>` };
      },
    },
  ],
},
// =====================================================================================
{
  id: "B", title: "Checking 1 million rows, fast", short: "1 million rows", db: "big", pipeline: BIG_PIPE,
  learn: "Fingerprints (hashes), narrowing down group by group, and why samples miss things.",
  story: `Northstar is moving its sales data to a new cloud system: <b>1.2 million sales</b> across 50 markets.
    The migration team says: <i>"Counts and totals almost match. Please approve."</i>
    <b>Our job:</b> prove that every single row is identical, or find every row that isn't, without waiting hours.`,
  steps: [
    {
      title: "Do the counts and totals match?", focus: ["source", "target"],
      why: "This is where most people stop. Is it enough?",
      plain: "Count the rows and add up the money on both sides.",
      sql: `SELECT 'Old system' AS side, COUNT(*) AS rows, ROUND(SUM(amount), 2) AS total_amount,
       MIN(date_key) AS first_day, MAX(date_key) AS last_day
FROM src_txn
UNION ALL
SELECT 'New system', COUNT(*), ROUND(SUM(amount), 2), MIN(date_key), MAX(date_key)
FROM tgt_txn;`,
      how: ["Simple totals for each side: row count, money, first and last date."],
      tip: "The difference is tiny. What could still be wrong?",
      insight: (res) => {
        const [a, b] = objs(res);
        return { tone: "warn", headline: `Almost the same: ${fmt(a.rows - b.rows)} rows and ${rs(a.total_amount - b.total_amount)} apart (${fmt(Math.abs(a.total_amount - b.total_amount) / a.total_amount * 100, 3)}%).`,
          html: `Looks like noise. But totals <b>can't see</b>: two rows that swapped their amounts, a field left blank, or a date moved by one day.
            To be sure, every row must be checked. Comparing 1.2 million rows column by column is slow, so we use a trick: next step.` };
      },
    },
    {
      title: "The trick: give every row a fingerprint", focus: ["source"],
      why: "Comparing one number per row is much faster than comparing every column.",
      plain: "Join all the values of a row into one piece of text, then turn that text into a number (a <b>fingerprint</b>, also called a <b>hash</b>). Same row, same number. Change anything, even 1 paisa, and the number changes completely.",
      sql: `WITH some_rows AS (SELECT * FROM src_txn LIMIT 3),
changed AS (                       -- the first row again, with 1 paisa added
  SELECT txn_id, market_id, date_key, station_id, product_code, qty,
         ROUND(amount + 0.01, 2) AS amount, txn_type, payment_method
  FROM src_txn LIMIT 1
)
SELECT 'original' AS version, txn_id, amount, hash32(${FP()}) AS fingerprint
FROM some_rows
UNION ALL
SELECT '1 paisa added', txn_id, amount, hash32(${FP()})
FROM changed;`,
      how: ["<code>printf(…)</code> glues the row's values into one text: <code>M001-T1000044|M001|2026-09-01|ST007|…</code>",
        "<code>hash32(text)</code> turns that text into a number. In SQL Server you'd use <code>HASHBYTES</code>, and in Databricks <code>sha2</code> or <code>xxhash64</code>."],
      tip: "Compare the first row's fingerprint with the last row's. Only 1 paisa changed.",
      highlight: [{ col: "version", when: "in", value: ["1 paisa added"] }],
      insight: (res) => {
        const o = objs(res);
        return { tone: "info", headline: `1 paisa changed, so the fingerprint changed completely (${o[0].fingerprint} → ${o[o.length - 1].fingerprint}).`,
          html: `So instead of comparing every column, we compare <b>one number per row</b>. Even better: <b>add up</b> the fingerprints of a group of rows to get one number for the whole group (a <b>checksum</b>).` };
      },
    },
    {
      title: "One number for each whole table", focus: ["source", "target", "report"],
      why: "One comparison tells us whether ANY of the 1.2 million rows differ.",
      plain: "Fingerprint all 1.2 million rows on both sides (takes a few seconds), then add them up into one number per table.",
      setup: BIG_SETUP,
      sql: `SELECT 'Old system' AS side, COUNT(*) AS rows, SUM(h) AS checksum FROM src_h
UNION ALL
SELECT 'New system',         COUNT(*),         SUM(h)             FROM tgt_h;`,
      how: ["The <b>Preparation</b> part (click to open it) fingerprints every row once and saves the result, so later steps are fast.",
        "<code>SUM(h)</code> adds up all the fingerprints into one number per table."],
      tip: "Same number means identical tables. A different number means something differs.",
      insight: (res) => {
        const [a, b] = objs(res);
        return a.checksum === b.checksum && a.rows === b.rows ? { tone: "good", headline: "The two tables are identical.", html: "" } :
          { tone: "bad", headline: "The numbers differ, so at least one row is different.",
            html: "But which one, out of 1.2 million? Next: split the data into groups and compare each group's number." };
      },
    },
    {
      title: "Which markets are different?", focus: ["report"],
      why: "Any market whose number matches is proven correct, so we never need to look inside it.",
      plain: "Make one fingerprint total for each of the 50 markets, on both sides, and compare.",
      setup: BIG_SETUP,
      sql: `WITH old AS (SELECT market_id, COUNT(*) AS n, SUM(h) AS h FROM src_h GROUP BY market_id),
     new AS (SELECT market_id, COUNT(*) AS n, SUM(h) AS h FROM tgt_h GROUP BY market_id)
SELECT COALESCE(old.market_id, new.market_id) AS market,
       old.n AS rows_old, new.n AS rows_new,
       CASE WHEN old.h IS new.h AND old.n = new.n THEN 'Same' ELSE 'Different' END AS result
FROM old FULL OUTER JOIN new ON new.market_id = old.market_id
ORDER BY result, market;`,
      how: ["<code>GROUP BY market_id</code> gives one row (and one checksum) per market.",
        "<code>FULL OUTER JOIN</code> lines up the markets from both sides, keeping markets that exist on only one side."],
      tip: "'Same' markets are done. Only 'Different' ones need more work.",
      highlight: [{ col: "result", when: "in", value: ["Different"] }],
      insight: (res) => {
        const o = objs(res); const d = o.filter(x => x.result === "Different").length;
        return { tone: d ? "warn" : "good", headline: `${d} of ${o.length} markets are different.`,
          html: d > o.length / 2 ? "The problems are spread out, so this doesn't narrow things down much. Let's use smaller groups: <b>each market, each day</b> (4,550 groups)." : "Only these markets need a closer look." };
      },
    },
    {
      title: "Which market-days are different?", focus: ["report"],
      why: "Smaller groups let us prove most rows correct and focus on very few.",
      plain: "The same comparison, but one group for every market on every day: 4,550 small groups.",
      setup: BIG_SETUP,
      sql: `WITH old AS (SELECT market_id, date_key, COUNT(*) AS n, SUM(h) AS h FROM src_h GROUP BY 1, 2),
     new AS (SELECT market_id, date_key, COUNT(*) AS n, SUM(h) AS h FROM tgt_h GROUP BY 1, 2)
SELECT COALESCE(old.market_id, new.market_id) AS market,
       COALESCE(old.date_key,  new.date_key)  AS day,
       old.n AS rows_old, new.n AS rows_new,
       COALESCE(new.n, 0) - COALESCE(old.n, 0) AS rows_gained_or_lost,
       (SELECT COUNT(*) FROM (SELECT DISTINCT market_id, date_key FROM src_h)) AS total_groups
FROM old FULL OUTER JOIN new ON new.market_id = old.market_id AND new.date_key = old.date_key
WHERE old.h IS NOT new.h OR old.n IS NOT new.n     -- only groups that differ
ORDER BY market, day;`,
      how: ["Grouped by <b>two</b> columns (market and day), then only groups whose number differs are kept.",
        "<b>rows_gained_or_lost</b>: −1 = a row is missing, +1 = an extra row, 0 = same count but a value changed."],
      tip: "Note how few groups are listed compared with the total.",
      highlight: [{ col: "rows_gained_or_lost", when: "nonzero" }],
      insight: (res) => {
        const o = objs(res); if (!o.length) return { tone: "good", headline: "No group differs.", html: "" };
        const tot = o[0].total_groups, rows = sumOf(o, "rows_old");
        return { tone: "info", headline: `Only ${o.length} of ${fmt(tot)} groups differ (${fmt(o.length / tot * 100, 1)}%).`,
          html: `That proves about <b>${fmt(1201650 - rows, 0)}</b> rows correct without looking at them one by one. Only about <b>${fmt(rows, 0)}</b> rows are left to inspect.
            <br>Rows marked 0 kept the same count but changed a value. A total check would never catch that.` };
      },
    },
    {
      title: "What exactly is wrong in those rows?", focus: ["source", "target", "report"],
      why: "A defect report must name every bad row and what's wrong with it.",
      plain: "In the groups that differ, match old and new rows by sale ID (keeping rows found on only one side too) and give each row a label.",
      setup: BIG_SUSPECTS,
      sql: `SELECT CASE
         WHEN n.txn_id IS NULL                         THEN 'Missing in new system'
         WHEN o.txn_id IS NULL                         THEN 'Extra row in new system'
         WHEN o.date_key <> n.date_key                 THEN 'Date changed'
         WHEN o.payment_method IS NOT n.payment_method THEN 'Payment method changed'
         WHEN o.amount <> n.amount                     THEN 'Amount changed'
         WHEN o.qty <> n.qty OR o.product_code <> n.product_code THEN 'Other change'
         ELSE 'OK'
       END      AS result,
       COUNT(*) AS rows
FROM s_sus o
FULL OUTER JOIN t_sus n ON n.txn_id = o.txn_id
GROUP BY 1
ORDER BY rows DESC;`,
      how: ["<b>Preparation</b> copies just the ~40,000 suspect rows into two small tables.",
        "<code>FULL OUTER JOIN</code> keeps rows from <b>both</b> sides: a row only in the old system is 'missing', a row only in the new system is 'extra'.",
        "<code>CASE</code> checks the columns one by one and gives each row one label."],
      tip: "Everything except 'OK' is a defect.",
      highlight: [{ col: "result", when: "notin", value: ["OK"] }],
      insight: (res) => {
        const o = objs(res); const bad = o.filter(x => x.result !== "OK");
        return { tone: "bad", headline: `Found all ${fmt(sumOf(bad, "rows"))} bad rows out of 1.2 million.`,
          html: "<ul>" + bad.map(x => `<li>${x.result}: <b>${x.rows}</b></li>`).join("") + "</ul>You can confirm nothing was missed in <code>solutions/big_recon_answers.json</code>." };
      },
    },
    {
      title: "A closer look at the changed amounts", focus: ["source", "target"],
      why: "Some changes cancel out in totals, so only a row-by-row check can catch them.",
      plain: "List every changed amount: old value, new value, and the difference.",
      setup: BIG_SUSPECTS,
      sql: `SELECT o.txn_id AS sale_id, o.market_id AS market, o.date_key AS day,
       o.amount                      AS old_amount,
       n.amount                      AS new_amount,
       ROUND(n.amount - o.amount, 2) AS difference
FROM s_sus o JOIN t_sus n ON n.txn_id = o.txn_id
WHERE o.amount <> n.amount
ORDER BY ABS(n.amount - o.amount) DESC, o.market_id, o.txn_id;`,
      how: ["Match rows by sale ID and keep only those whose amount changed, biggest changes first."],
      tip: "Look at rows from the same market and day, and at the tiny differences at the bottom.",
      highlight: [{ col: "difference", when: "nonzero" }],
      insight: (res) => {
        const o = objs(res); const small = o.filter(x => Math.abs(x.difference) <= 0.011), big = o.filter(x => Math.abs(x.difference) > 0.011);
        return { tone: "bad", headline: "Two problems are hiding here, and totals can't see either of them.",
          html: `<ul><li><b>${small.length} rows are off by exactly 1 paisa</b> (a rounding bug). Together they change the total by only ₹${fmt(sumOf(small, "difference"))}.</li>
            <li><b>${big.length} rows come in pairs that swapped their amounts.</b> Their differences add up to <b>₹${fmt(sumOf(big, "difference"))}</b>, so the total doesn't change at all.</li></ul>` };
      },
    },
    {
      title: "Would checking a 1% sample have caught them?", focus: ["report"],
      why: "People often check a sample. Is that enough to sign off?",
      plain: "Pick 1% of the rows (the same rows every time) and compare them fully.",
      setup: BIG_SETUP,
      sql: `SELECT COUNT(*) AS rows_checked,
       SUM(CASE WHEN n.txn_id IS NULL OR n.h <> o.h THEN 1 ELSE 0 END) AS problems_found
FROM src_h o
LEFT JOIN tgt_h n ON n.txn_id = o.txn_id
WHERE o.h % 100 = 0;          -- picks about 1% of rows, the same ones every run`,
      how: ["<code>o.h % 100 = 0</code> keeps rows whose fingerprint divides evenly by 100: about 1%, always the same rows. That makes the check repeatable, unlike a random pick."],
      tip: "Compare 'problems_found' with the 153 found in step 6.",
      highlight: [{ col: "problems_found", when: "eq", value: 0 }],
      insight: (res) => {
        const o = objs(res)[0];
        return { tone: "warn", headline: `No. The sample checked ${fmt(o.rows_checked, 0)} rows and found ${o.problems_found} problems.`,
          html: "Rare problems slip through samples. Use <b>fingerprints to check 100%</b> of rows. Use samples only for a close, human look at how values were calculated." };
      },
    },
    {
      title: "Could we just compare everything in one go?", focus: ["source", "target"],
      why: "Knowing when the simple approach is fine, and when it isn't.",
      plain: "Match all 1.2 million fingerprints in one query and count the differences.",
      setup: BIG_SETUP,
      sql: `SELECT COUNT(*) AS rows_that_differ
FROM src_h o
FULL OUTER JOIN tgt_h n ON n.txn_id = o.txn_id
WHERE o.h IS NOT n.h;     -- different fingerprint, or missing on one side`,
      how: ["Matches every row by sale ID and counts rows whose fingerprint differs or that exist on only one side."],
      tip: "Look at how long it took (shown above the table).",
      insight: (res, ctx) => ({ tone: "info", headline: `Yes, here: ${fmt(objs(res)[0].rows_that_differ, 0)} differences found in ${(ctx.ms / 1000).toFixed(1)} seconds.`,
        html: "It's fast because the fingerprints are stored and indexed. With billions of rows on a cloud platform, the <b>group-by-group</b> approach is cheaper and tells you <i>where</i> to look." }),
    },
  ],
},
// =====================================================================================
{
  id: "C", title: "Finding hidden problems", short: "Hidden problems", db: "dw", pipeline: DW_PIPE,
  learn: "Blank fields, copies, unusual values, and days with no data at all.",
  story: `The warehouse can match the station sales files perfectly and <b>still be wrong</b>. Problems hide at the edges: blank fields, copies, strange values, and days with no data at all.
    <b>Our job:</b> look for these directly in the warehouse.`,
  steps: [
    {
      title: "Are important fields left blank?", focus: ["target"],
      why: "A blank payment method shows up as '(Blank)' in the dashboard, and that money can't be assigned.",
      plain: "Count the empty values in each important column.",
      sql: `SELECT COUNT(*)                     AS total_sales,
       SUM(station_id IS NULL)      AS blank_station,
       SUM(product_code IS NULL)    AS blank_product,
       SUM(amount IS NULL)          AS blank_amount,
       SUM(payment_method IS NULL)  AS blank_payment_method,
       SUM(loyalty_id IS NULL)      AS blank_loyalty_id
FROM fact_sales;`,
      how: ["<code>column IS NULL</code> is 1 when the value is empty, so <code>SUM</code> counts the empty values per column."],
      tip: "Must be 0, except loyalty_id: many customers aren't loyalty members.",
      highlight: [{ col: "blank_payment_method", when: "nonzero" }, { col: "blank_station", when: "nonzero" }, { col: "blank_amount", when: "nonzero" }],
      insight: (res) => {
        const o = objs(res)[0];
        return o.blank_payment_method ? { tone: "bad", headline: `${fmt(o.blank_payment_method)} sales have no payment method.`,
            html: "Every fleet-card payment lost its label, so the dashboard shows that revenue as '(Blank)'. Blank loyalty IDs are fine: not everyone is a member." }
          : { tone: "good", headline: "No important field is blank.", html: `Blank loyalty IDs (${fmt(o.blank_loyalty_id)}) are expected: not every customer is a member.` };
      },
    },
    {
      title: "Are there copies of the same sale?", focus: ["target"],
      why: "Copies double-count money. But removing 'copies' the wrong way deletes real sales.",
      plain: "Count extra rows for the same sale ID, and count rows that are completely identical.",
      sql: `SELECT
  (SELECT COUNT(*) - COUNT(DISTINCT txn_id) FROM fact_sales)          AS extra_rows_same_sale_id,
  (SELECT COUNT(*) FROM (SELECT txn_id, qty, amount FROM fact_sales
                         GROUP BY txn_id, qty, amount HAVING COUNT(*) > 1)) AS exact_copies;`,
      how: ["Total rows minus unique IDs gives the number of extra rows.",
        "Grouping by ID <i>and</i> values finds rows that are completely identical."],
      tip: "Both should be 0.",
      highlight: [{ col: "extra_rows_same_sale_id", when: "nonzero" }, { col: "exact_copies", when: "nonzero" }],
      insight: (res) => {
        const o = objs(res)[0];
        return o.extra_rows_same_sale_id ? { tone: "bad", headline: `${o.extra_rows_same_sale_id} sales are stored twice, all exact copies.`, html: "Re-sent by the billing machines, and they should have been loaded once." }
          : { tone: "good", headline: "No copies.", html: "But careful: Lesson 5 shows that this version deleted some <b>real</b> sales while removing copies." };
      },
    },
    {
      title: "Are there unusual fuel amounts?", focus: ["target"],
      why: "A typo like 550 litres instead of 55.0 can inflate totals.",
      plain: "Work out the average litres per sale and how spread out the sales are. Anything very far from the average (more than 3 'standard deviations', the <b>z-score</b> method) is unusual.",
      sql: `WITH fuel AS (SELECT qty FROM fact_sales WHERE category = 'FUEL' AND txn_type = 'SALE'),
stats AS (SELECT AVG(qty) AS avg_litres, SQRT(AVG(qty*qty) - AVG(qty)*AVG(qty)) AS spread FROM fuel)
SELECT ROUND(avg_litres, 1)               AS average_litres,
       ROUND(avg_litres + 3*spread, 1)    AS unusual_above,
       (SELECT MIN(qty) FROM fuel)        AS smallest_sale,
       (SELECT MAX(qty) FROM fuel)        AS largest_sale,
       (SELECT COUNT(*) FROM fuel, stats WHERE ABS(fuel.qty - stats.avg_litres) > 3 * stats.spread) AS unusual_sales
FROM stats;`,
      how: ["<b>spread</b> is the standard deviation: how far sales usually are from the average.",
        "Anything more than 3 × spread away from the average is counted as unusual."],
      tip: "Is the largest sale above the 'unusual' line?",
      highlight: [{ col: "unusual_sales", when: "nonzero" }],
      insight: (res) => { const o = objs(res)[0]; return { tone: o.unusual_sales ? "warn" : "good", headline: o.unusual_sales ? `${o.unusual_sales} unusual fuel sales to check.` : `No unusual fuel sales: all between ${o.smallest_sale} and ${o.largest_sale} litres.`, html: "Rows with a zero price or negative quantity were already rejected before reaching the warehouse." }; },
    },
    {
      title: "Is 'unusual' the same as 'wrong'?", focus: ["target"],
      why: "Flagging real sales as errors wastes everyone's time.",
      plain: "Another method (<b>IQR</b>): sort the amounts, take the middle half, and flag anything far above it. It's the same rule a box plot uses.",
      sql: `WITH ranked AS (
  SELECT category, amount,
         ROW_NUMBER() OVER (PARTITION BY category ORDER BY amount) AS pos,
         COUNT(*)     OVER (PARTITION BY category)                 AS n
  FROM fact_sales WHERE txn_type = 'SALE'
),
q AS (
  SELECT category,
         MAX(CASE WHEN pos = CAST(n * 0.25 AS INT) THEN amount END) AS q1,
         MAX(CASE WHEN pos = CAST(n * 0.75 AS INT) THEN amount END) AS q3
  FROM ranked GROUP BY category
)
SELECT q.category,
       q3 + 1.5 * (q3 - q1) AS unusual_above,
       (SELECT COUNT(*) FROM ranked r WHERE r.category = q.category AND r.amount > q.q3 + 1.5 * (q.q3 - q.q1)) AS flagged_sales,
       (SELECT MAX(amount) FROM ranked r WHERE r.category = q.category) AS biggest_sale
FROM q;`,
      how: ["<code>ROW_NUMBER()</code> sorts the amounts in each category, so we can find the 25% point (q1) and the 75% point (q3).",
        "The 'unusual' line is q3 + 1.5 × (q3 − q1)."],
      tip: "Engine oil and shop items are flagged. Are those sales really wrong?",
      highlight: [{ col: "flagged_sales", when: "nonzero" }],
      insight: (res) => ({ tone: "info", headline: "Some oil and shop sales are flagged, but they're real.",
        html: `A 4-litre oil costs ₹3,150, so buying three comes to ${rs(objs(res).find(x => x.category === "LUBRICANT")?.biggest_sale)}. Shop items include car washes.
          <br><b>Unusual ≠ wrong.</b> Flag it for a person to check, and don't delete it.` }),
    },
    {
      title: "Are there days with no sales at all?", focus: ["target", "report"],
      why: "If a station stops sending data, nothing breaks. The numbers are just quietly lower.",
      plain: "<b>Method 1</b> looks only at the sales that exist. <b>Method 2</b> first lists every station for every day, then fills in the sales, so empty days appear as 0.",
      sql: `-- Method 1: look only at the sales that exist
WITH d AS (SELECT station_id, date_key, COUNT(*) AS n FROM fact_sales GROUP BY 1, 2),
     a AS (SELECT station_id, AVG(n) AS avg_n FROM d GROUP BY 1),
m1 AS (SELECT COUNT(*) AS c FROM d JOIN a USING (station_id) WHERE d.n < 0.3 * a.avg_n),
-- Method 2: list every station x every day first, then fill in the sales
every_day AS (SELECT s.station_id, dd.date_key FROM dim_station s CROSS JOIN dim_date dd),
g AS (SELECT e.station_id, e.date_key, COUNT(f.txn_id) AS n
      FROM every_day e LEFT JOIN fact_sales f ON f.station_id = e.station_id AND f.date_key = e.date_key
      GROUP BY 1, 2),
ga AS (SELECT station_id, AVG(n) AS avg_n FROM g GROUP BY 1),
m2 AS (SELECT COUNT(*) AS c, SUM(g.n = 0) AS empty FROM g JOIN ga USING (station_id) WHERE g.n < 0.3 * ga.avg_n)
SELECT 'Method 1: only existing sales'      AS method, (SELECT c FROM m1) AS problem_days, NULL AS completely_empty_days
UNION ALL
SELECT 'Method 2: every station, every day',          (SELECT c FROM m2), (SELECT empty FROM m2);`,
      how: ["A 'problem day' is a station-day with less than 30% of that station's normal number of sales.",
        "Method 2 uses <code>CROSS JOIN</code> to make all 40 stations × 91 days = 3,640 slots, then <code>LEFT JOIN</code> fills in the sales (0 if none)."],
      tip: "Compare the two methods.",
      highlight: [{ col: "problem_days", when: "nonzero" }],
      insight: (res) => {
        const [a, b] = objs(res);
        return b.problem_days ? { tone: "bad", headline: `Method 1 finds ${a.problem_days} problem days. Method 2 finds ${fmt(b.problem_days)}.`,
            html: `${fmt(b.completely_empty_days)} station-days have <b>no sales at all</b>: the South stations whose dates were misread.
              <br><b>Lesson:</b> a query that only looks at existing rows can never show missing rows. Always compare against a complete list.` }
          : { tone: "good", headline: "Every station has normal sales every day.", html: "Both methods agree." };
      },
    },
    {
      title: "Were the first and last days loaded?", focus: ["source", "target"],
      why: "Date filters often have 'off by one' mistakes that drop the first or last day.",
      plain: "Count sales on 1 September and 30 November in the files and in the warehouse.",
      sql: `WITH sent AS (
  SELECT SUBSTR(txn_ts, 1, 10) AS day, txn_id FROM stg_pos_feed_a
  UNION
  SELECT SUBSTR(TxnDateTime,7,4) || '-' || SUBSTR(TxnDateTime,4,2) || '-' || SUBSTR(TxnDateTime,1,2), TransactionNo
  FROM stg_pos_feed_b
)
SELECT b.day,
       (SELECT COUNT(DISTINCT txn_id) FROM sent WHERE sent.day = b.day)               AS sales_in_files,
       (SELECT COUNT(DISTINCT txn_id) FROM fact_sales f WHERE f.date_key = b.day)     AS sales_in_warehouse
FROM (SELECT '2026-09-01' AS day UNION ALL SELECT '2026-11-30') b;`,
      how: ["Both files' dates are converted to the same format, then sales are counted on the two edge days only."],
      tip: "The warehouse should be close to the files (a few rejects are normal).",
      insight: (res) => { const o = objs(res); const bad = o.some(x => x.sales_in_warehouse < x.sales_in_files * 0.9);
        return { tone: bad ? "bad" : "good", headline: bad ? "Many sales are missing on the edge days." : "Both edge days are loaded.",
          html: o.map(x => `${x.day}: ${x.sales_in_files} in files → ${x.sales_in_warehouse} in warehouse`).join("<br>") }; },
    },
  ],
},
// =====================================================================================
{
  id: "D", title: "Automating the checks", short: "Automate", db: "dw", pipeline: DW_PIPE,
  learn: "Turning checks into rules that run every night, plus a stop button for bad data.",
  story: `Nobody wants to run these queries by hand every night. So each check becomes a <b>rule</b> that returns "number of bad records" (0 = pass).
    A script runs all the rules after every data load. If an important rule fails, the data <b>isn't published</b> to Finance.`,
  steps: [
    {
      title: "Run all the checks automatically", focus: ["target", "report"], type: "dq",
      why: "Manual checks get skipped on busy days. Automated ones never do.",
      plain: "14 rules are stored in a file. Press <b>Run</b> to execute them all. Switch the version (1.0 / 1.1) at the top to compare.",
      sql: `-- Each rule = a name + one query that counts bad records (0 = PASS).
-- Two of the 14 rules in tests/dq_checks.sql:

-- @check: DUP-01 | No sale stored twice | Critical
SELECT COUNT(*) - COUNT(DISTINCT txn_id) FROM fact_sales;

-- @check: RECON-01 | Sent = arrived + rejected | Critical
SELECT ABS(
  (SELECT COUNT(DISTINCT txn_id) FROM stg_pos_feed_a)
+ (SELECT COUNT(DISTINCT TransactionNo) FROM stg_pos_feed_b)
- (SELECT COUNT(DISTINCT txn_id) FROM fact_sales)
- (SELECT COUNT(DISTINCT txn_id) FROM etl_rejects));`,
      how: ["Adding a check means adding a few lines to the file. No program changes are needed.",
        "From a terminal: <code>python3 tools/dq_runner.py</code>. It also keeps a history of every run.",
        "If any <b>Critical</b> rule fails, the script stops with an error, so the nightly job doesn't publish the data."],
      tip: "Red rows failed. 'failing_records' says how many records broke the rule.",
      highlight: [{ col: "status", when: "notin", value: ["PASS"] }],
      insight: (res) => {
        const o = objs(res); const f = o.filter(x => x.status !== "PASS"), crit = f.filter(x => x.severity === "Critical");
        return { tone: crit.length ? "bad" : "good", headline: crit.length ? `Stopped: ${f.length} checks failed, ${crit.length} of them critical.` : `Passed: ${o.length - f.length} of ${o.length} checks OK.`,
          html: crit.length ? "The data would <b>not</b> be published. Finance keeps yesterday's correct report instead of today's wrong one." : "The data can be published." };
      },
    },
    {
      title: "How companies build this in SQL Server", focus: ["etl", "report"], type: "code",
      why: "Useful to explain in an interview.",
      plain: "The rules live in a table. A <b>stored procedure</b> (a saved program inside the database) runs each rule, logs the result, and raises an error if a critical rule fails. That error stops the nightly pipeline.",
      sql: `CREATE OR ALTER PROCEDURE dq.usp_run_checks AS
BEGIN
  -- loop over every active rule in dq.check_definition
  DECLARE c CURSOR FOR SELECT check_id, check_sql FROM dq.check_definition WHERE is_active = 1;
  OPEN c; FETCH NEXT FROM c INTO @id, @sql;
  WHILE @@FETCH_STATUS = 0
  BEGIN
    EXEC sp_executesql @sql, N'@n BIGINT OUTPUT', @n = @n OUTPUT;   -- run the rule
    INSERT INTO dq.check_result VALUES (@id, IIF(@n = 0, 'PASS', 'FAIL'), @n);  -- save the result
    FETCH NEXT FROM c INTO @id, @sql;
  END
  -- the stop button: any critical failure -> error -> pipeline stops
  IF EXISTS (SELECT 1 FROM dq.check_result r JOIN dq.check_definition d ON d.check_id = r.check_id
             WHERE r.status = 'FAIL' AND d.severity = 'Critical')
     THROW 50001, 'Critical checks failed - data not published.', 1;
END;`,
      how: ["Full version: <code>sql/tsql_stored_procedure_example.sql</code>. It's SQL Server code, so it doesn't run in this lab."],
      tip: "The diagram on the left shows where it sits in the nightly flow.",
      static: `<div class="flow">
        <div class="fbox">1 · Load<br><small>sales files → warehouse</small></div><div class="farrow">→</div>
        <div class="fbox hl">2 · Run all checks<br><small>save PASS / FAIL</small></div><div class="farrow">→</div>
        <div class="fbox">3 · Stop?<br><small>critical FAIL = stop here</small></div><div class="farrow">→</div>
        <div class="fbox">4 · Publish<br><small>refresh dashboard, send Finance file</small></div></div>`,
      insight: () => ({ tone: "info", headline: "How to say it in an interview:",
        html: "<i>\"I turn repeated checks into rules that run automatically after every load, through a script or stored procedure. Results are logged, and a quality gate stops publishing when a critical rule fails.\"</i>" }),
    },
  ],
},
// =====================================================================================
{
  id: "E", title: "Did the new version break anything?", short: "New version", db: "dw", fixedRelease: "1.1", pipeline: DW_PIPE,
  learn: "Checking that fixes really work, and that nothing else broke (regression).",
  story: `Developers released <b>version 1.1</b> and say they fixed 5 things: copies, refunds, South dates and amount rounding, plus a "tidy-up with no effect" on payment methods.
    <b>Our job:</b> (1) check the fixes are real, and (2) check that nothing which worked before is now broken. That second kind of bug is called a <b>regression</b>.`,
  steps: [
    {
      title: "Big picture: version 1.0 vs 1.1", focus: ["target"],
      why: "Better headline numbers aren't proof that everything is right.",
      plain: "Compare rows, unique sales, money and rejects between the two versions.",
      sql: `SELECT 'Version 1.0' AS version, COUNT(*) AS rows, COUNT(DISTINCT txn_id) AS unique_sales,
       ROUND(SUM(amount), 2) AS total_amount, (SELECT COUNT(*) FROM r10.etl_rejects) AS rejected
FROM r10.fact_sales
UNION ALL
SELECT 'Version 1.1', COUNT(*), COUNT(DISTINCT txn_id), ROUND(SUM(amount), 2),
       (SELECT COUNT(*) FROM r11.etl_rejects)
FROM r11.fact_sales;`,
      how: ["<code>r10.</code> = version 1.0's warehouse and <code>r11.</code> = version 1.1's. Both are open side by side."],
      tip: "More rows and fewer rejects look like progress. Are they the right rows?",
      insight: (res) => { const [a, b] = objs(res); return { tone: "info", headline: `Version 1.1 loads ${fmt(b.rows - a.rows)} more sales and rejects ${fmt(a.rejected - b.rejected)} fewer.`,
        html: "It looks better, and the date fix clearly worked. But looking better isn't proof. The next steps check the details." }; },
    },
    {
      title: "A change that 'shouldn't change anything'", focus: ["etl", "target"],
      why: "Changes labelled 'tidy-up' often skip testing, and that's where bugs hide.",
      plain: "Count sales per payment method in each version. A tidy-up should give the same numbers.",
      sql: `WITH both_versions AS (
  SELECT '1.0' AS v, payment_method FROM r10.fact_sales
  UNION ALL
  SELECT '1.1', payment_method FROM r11.fact_sales
)
SELECT COALESCE(payment_method, '(blank)') AS payment_method,
       SUM(v = '1.0') AS sales_in_1_0,
       SUM(v = '1.1') AS sales_in_1_1
FROM both_versions
GROUP BY 1
ORDER BY 1;`,
      how: ["Both versions are stacked with a label, then counted per payment method: a small side-by-side table."],
      tip: "Every method should have similar numbers in both columns.",
      highlight: [{ col: "payment_method", when: "in", value: ["(blank)", "FLEET"] }],
      insight: (res) => { const o = objs(res); const fl = o.find(x => x.payment_method === "FLEET") || {};
        return { tone: "bad", headline: `All ${fmt(fl.sales_in_1_0 || 0)} fleet-card sales lost their payment method in 1.1.`,
          html: "The developers said this change had no effect. The new code looks for the text <code>'FLEET CARD'</code>, but the billing machines send <code>'FLEET'</code>. That's a <b>regression</b>, caught in seconds." }; },
    },
    {
      title: "Did the new 'remove copies' rule delete real sales?", focus: ["etl", "target"],
      why: "Removing copies the wrong way deletes real customers' sales.",
      plain: "Find sales that were in version 1.0 but are gone in 1.1, and check whether another, different sale happened at the same station in the same second.",
      sql: `SELECT r.txn_id AS sale_id, r.station_id AS station, r.txn_ts AS time, r.product_code AS product, r.amount,
       (SELECT GROUP_CONCAT(a.txn_id)
          FROM r11.stg_pos_feed_a a
         WHERE a.station_id = r.station_id
           AND REPLACE(a.txn_ts, 'T', ' ') = r.txn_ts
           AND a.txn_id <> r.txn_id) AS other_sale_same_second
FROM (SELECT DISTINCT txn_id, station_id, txn_ts, product_code, amount
      FROM r10.fact_sales WHERE source_system = 'FEED_A') r
LEFT JOIN r11.fact_sales n ON n.txn_id = r.txn_id
WHERE n.txn_id IS NULL          -- was in 1.0, gone in 1.1
ORDER BY r.txn_ts;`,
      how: ["<code>LEFT JOIN … WHERE … IS NULL</code> finds sales that were in 1.0 but are missing from 1.1.",
        "The last column looks in the sales file for a <i>different</i> sale at the same station and second."],
      tip: "Different sale ID, product and amount means it wasn't a copy.",
      highlight: [{ col: "other_sale_same_second", when: "notnull" }],
      insight: (res) => { const o = objs(res); return o.length ? { tone: "bad", headline: `${o.length} real sales were deleted.`,
        html: "Version 1.1 treats two sales at the same station in the <b>same second</b> as copies. But two customers at two pumps can pay in the same second. Copies should be found by <b>sale ID</b>." }
        : { tone: "good", headline: "No sales were deleted.", html: "" }; },
    },
    {
      title: "Scorecard: fixed, still broken, or newly broken?", focus: ["target", "report"],
      why: "Defects are closed on evidence, not on release notes.",
      plain: "Measure each known problem in both versions and compare with the correct value.",
      sql: `SELECT 'Sales stored twice'                 AS problem,
       (SELECT COUNT(*) - COUNT(DISTINCT txn_id) FROM r10.fact_sales) AS in_1_0,
       (SELECT COUNT(*) - COUNT(DISTINCT txn_id) FROM r11.fact_sales) AS in_1_1, 0 AS should_be
UNION ALL SELECT 'Refunds loaded',
       (SELECT COUNT(*) FROM r10.fact_sales WHERE txn_type='REFUND'),
       (SELECT COUNT(*) FROM r11.fact_sales WHERE txn_type='REFUND'), 287
UNION ALL SELECT 'South sales loaded',
       (SELECT COUNT(*) FROM r10.fact_sales WHERE source_system='FEED_B'),
       (SELECT COUNT(*) FROM r11.fact_sales WHERE source_system='FEED_B'), 6060
UNION ALL SELECT 'Amounts with paise cut off',
       (SELECT COUNT(*) FROM r10.fact_sales f JOIN r10.stg_pos_feed_a a ON a.txn_id=f.txn_id WHERE ABS(CAST(a.amount AS REAL)-f.amount)>0.001),
       (SELECT COUNT(*) FROM r11.fact_sales f JOIN r11.stg_pos_feed_a a ON a.txn_id=f.txn_id WHERE ABS(CAST(a.amount AS REAL)-f.amount)>0.001), 0
UNION ALL SELECT 'Blank payment method',
       (SELECT COUNT(*) FROM r10.fact_sales WHERE payment_method IS NULL),
       (SELECT COUNT(*) FROM r11.fact_sales WHERE payment_method IS NULL), 0
UNION ALL SELECT 'South engine-oil sales loaded',
       (SELECT COUNT(*) FROM r10.fact_sales WHERE source_system='FEED_B' AND category='LUBRICANT'),
       (SELECT COUNT(*) FROM r11.fact_sales WHERE source_system='FEED_B' AND category='LUBRICANT'),
       (SELECT COUNT(DISTINCT TransactionNo) FROM r11.stg_pos_feed_b WHERE UPPER(TRIM(ItemCode)) LIKE 'LUB-%')
UNION ALL SELECT 'Region names with hidden spaces',
       (SELECT COUNT(*) FROM r10.dim_station WHERE region <> TRIM(region)),
       (SELECT COUNT(*) FROM r11.dim_station WHERE region <> TRIM(region)), 0;`,
      how: ["One row per problem. Each number is a small query on one version.",
        "<b>should_be</b> comes from the business rules (or from counting the station sales files)."],
      tip: "Red cells in 'in_1_1' are still wrong in the new version.",
      highlight: [{ col: "in_1_1", when: "ne_col", value: "should_be" }],
      insight: (res) => { const o = objs(res);
        const fixed = o.filter(x => x.in_1_0 !== x.should_be && x.in_1_1 === x.should_be), open = o.filter(x => x.in_1_0 !== x.should_be && x.in_1_1 !== x.should_be), neu = o.filter(x => x.in_1_0 === x.should_be && x.in_1_1 !== x.should_be);
        return { tone: "bad", headline: `Fixed ${fixed.length} · still broken ${open.length} · newly broken ${neu.length}. Don't approve version 1.1 yet.`,
          html: `<ul><li><b>Fixed:</b> ${fixed.map(x => x.problem).join(", ") || "none"}</li><li><b>Still broken:</b> ${open.map(x => x.problem).join(", ") || "none"}</li><li><b>Newly broken:</b> ${neu.map(x => x.problem).join(", ") || "none"}</li></ul>` }; },
    },
  ],
},
// =====================================================================================
{
  id: "F", title: "Is the dashboard showing the right numbers?", short: "Dashboard", db: "dw", pipeline: DW_PIPE,
  learn: "Checking Power BI numbers against SQL.",
  story: `The warehouse can be right and the <b>dashboard</b> still wrong: a wrong formula, the wrong sort order, or messy labels.
    (<a href="#" onclick="openDashboard();return false">Open the dashboard</a>. It stands in for Power BI.)
    <b>Our job:</b> calculate each number ourselves, the way the requirements say, and compare.`,
  steps: [
    {
      title: "Are the headline numbers (KPI cards) correct?", focus: ["target", "report"],
      why: "Managers make decisions on these numbers.",
      plain: "For each card, calculate the number two ways: the <b>correct</b> way (from the requirements) and the way the <b>dashboard</b> does it (its formula). Then compare.",
      sql: `WITH f AS (SELECT * FROM fact_sales),
m AS (SELECT SUBSTR(date_key,1,7) AS month, SUM(amount) AS rev FROM fact_sales GROUP BY 1),
k AS (
  SELECT 'Total revenue' AS card,
         ROUND(SUM(amount),2) AS correct, ROUND(SUM(amount),2) AS dashboard_shows FROM f
  UNION ALL SELECT 'Number of sales',
         SUM(txn_type='SALE'), SUM(txn_type='SALE') FROM f
  UNION ALL SELECT 'Average sale value',                -- revenue ÷ number of sales
         ROUND(SUM(amount)/SUM(txn_type='SALE'),2), ROUND(SUM(amount)/COUNT(DISTINCT loyalty_id),2) FROM f
  UNION ALL SELECT 'Fuel sold (litres)',                -- fuel only
         ROUND(SUM(CASE WHEN category='FUEL' THEN qty END),2), ROUND(SUM(qty),2) FROM f
  UNION ALL SELECT 'Change vs last month (%)',          -- (Nov - Oct) ÷ Oct
         ROUND((n.rev-o.rev)/o.rev*100,2), ROUND((o.rev-n.rev)/n.rev*100,2)
         FROM m n, m o WHERE n.month='2026-11' AND o.month='2026-10'
)
SELECT *, CASE WHEN ABS(correct - dashboard_shows) < 0.01 THEN 'OK' ELSE 'WRONG' END AS result
FROM k;`,
      how: ["<b>correct</b> = the formula from the requirements, calculated in SQL.",
        "<b>dashboard_shows</b> = the dashboard's own formula, copied into SQL. Click <b>DAX</b> on a card in the dashboard to see it. Open the dashboard and you'll see these same wrong numbers."],
      tip: "Every 'WRONG' row is a card showing a wrong number.",
      highlight: [{ col: "result", when: "in", value: ["WRONG"] }],
      insight: (res) => { const o = objs(res); const w = o.filter(x => x.result === "WRONG"); const g = k => o.find(x => x.card.startsWith(k));
        return { tone: w.length ? "bad" : "good", headline: w.length ? `${w.length} of ${o.length} cards show the wrong number.` : "All cards are correct.",
          html: w.length ? `<ul>
            <li><b>Average sale</b> shows ${rs(g("Average").dashboard_shows)} instead of ${rs(g("Average").correct)}: it divides by the number of <i>customers</i>, not the number of <i>sales</i>.</li>
            <li><b>Fuel sold</b> also counts bottles of oil and cups of coffee as "litres".</li>
            <li><b>Change vs last month</b> has the wrong sign: revenue went <b>down</b> ${fmt(Math.abs(g("Change").correct))}%, but the card says it went up.</li></ul>` : "" }; },
    },
    {
      title: "Is the 'Top 5 stations' list correct?", focus: ["report"],
      why: "The wrong stations could be rewarded or investigated.",
      plain: "Rank the stations by revenue (what the title promises) and by litres, then put the two lists side by side.",
      sql: `WITH s AS (SELECT station_id, ROUND(SUM(amount),2) AS revenue, ROUND(SUM(qty),2) AS litres
           FROM fact_sales GROUP BY station_id),
by_revenue AS (SELECT station_id, revenue, ROW_NUMBER() OVER (ORDER BY revenue DESC) AS pos FROM s),
by_litres  AS (SELECT station_id, litres,  ROW_NUMBER() OVER (ORDER BY litres  DESC) AS pos FROM s)
SELECT r.pos AS rank,
       r.station_id AS should_be, r.revenue,
       l.station_id AS dashboard_shows,
       CASE WHEN r.station_id = l.station_id THEN 'OK' ELSE 'WRONG' END AS result
FROM by_revenue r JOIN by_litres l ON l.pos = r.pos
WHERE r.pos <= 5 ORDER BY r.pos;`,
      how: ["<code>ROW_NUMBER() OVER (ORDER BY …)</code> numbers the stations 1, 2, 3… in order, once by revenue and once by litres."],
      tip: "The dashboard title says 'by Net Revenue'.",
      highlight: [{ col: "result", when: "in", value: ["WRONG"] }],
      insight: (res) => { const o = objs(res); const m = o.filter(x => x.result === "WRONG").length; return { tone: m ? "bad" : "good", headline: m ? `${m} of 5 positions are wrong.` : "The list is correct.", html: m ? "The list is sorted by <b>litres</b>, not by revenue. In Power BI, this is the visual's 'Top N' filter setting." : "" }; },
    },
    {
      title: "Why does 'West' appear twice in the filter?", focus: ["target", "report"],
      why: "A West manager picking 'West' silently misses one station.",
      plain: "List the region names exactly as stored, with their length, so hidden spaces show up.",
      sql: `SELECT '[' || s.region || ']'     AS region_as_stored,
       LENGTH(s.region)             AS letters,
       COUNT(DISTINCT s.station_id) AS stations,
       ROUND(SUM(f.amount), 2)      AS revenue
FROM dim_station s
LEFT JOIN fact_sales f ON f.station_id = s.station_id
GROUP BY s.region
ORDER BY 1;`,
      how: ["The <code>[ ]</code> brackets and <code>LENGTH()</code> show hidden spaces. Dashboards hide them, which is why 'West' looks the same twice."],
      tip: "There should be 4 regions with 10 stations each.",
      highlight: [{ col: "stations", when: "ne", value: 10 }],
      insight: (res) => { const o = objs(res); const odd = o.find(x => x.letters === 5);
        return odd ? { tone: "bad", headline: "One station's region is 'West ' with a hidden space, so it counts as a separate region.",
            html: `A manager who picks 'West' misses ${rs(odd.revenue)} of revenue. Fix: remove extra spaces (<code>TRIM</code>) when loading.` }
          : { tone: "good", headline: "4 clean regions.", html: "" }; },
    },
  ],
},
];
