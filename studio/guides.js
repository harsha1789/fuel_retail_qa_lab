/* Recon Studio - guide pages (reference + runnable examples).
   Section types: text | cards | table | flow | sql (runnable) | charts (live chart gallery) | checklist */

const G_MONTH = { "2026-09": "Sep", "2026-10": "Oct", "2026-11": "Nov" };
const G_REG = ["East", "North", "South", "West"];
const G_PAY = ["CARD", "CASH", "FLEET", "UPI", "(blank)"];
const gObjs = r => r.rows.map(row => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));
const gPayColor = n => n === "(blank)" ? VIZ.BLANK : VIZ.C[G_PAY.indexOf(n)];
const gDay = d => { const [y, m, dd] = d.split("-"); return `${+dd} ${["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m]}`; };

window.GUIDES = [
// =====================================================================================
{
  id: "charts", short: "Charts", title: "Which chart should I use?", db: "dw",
  intro: `A chart answers <b>one question</b>. Pick the chart from the question, not from what looks nice.
    Every chart below is drawn <b>live from this lab's data</b> (hover over it). Switch the loading-job version (1.0 / 1.1) at the top: some charts make the data problems from the scenarios easy to spot.
    As a tester, your job is also to check that each chart in a Power BI (Business Intelligence) report shows the right numbers in the right way.`,
  sections: [
    { type: "table", h: "Quick picker: \"I want to show…\"",
      head: ["I want to show…", "Use this chart", "Power BI visual name"],
      rows: [
        ["One headline number", "KPI (Key Performance Indicator) card", "Card / New card"],
        ["How something changes over time", "Line chart", "Line chart"],
        ["Compare a few categories", "Column or bar chart", "Clustered column / bar chart"],
        ["Compare categories split by a second grouping", "Grouped (clustered) column chart", "Clustered column chart"],
        ["A total, and what it's made of", "Stacked column chart", "Stacked column chart"],
        ["How the mix (share) differs between groups", "100% stacked column chart", "100% stacked column chart"],
        ["A ranking / top N", "Sorted horizontal bar chart", "Bar chart + Top N filter"],
        ["Share of a whole, 2 to 5 parts", "Donut or pie chart (or one stacked bar)", "Donut chart / Pie chart"],
        ["Share of a whole with levels (category → product)", "Sunburst or treemap", "Treemap (built in) · Sunburst (custom visual from AppSource)"],
        ["Whether two numbers move together", "Scatter chart", "Scatter chart"],
        ["Two measures with different units", "Two charts, one above the other", "Line and clustered column chart (use with care)"],
        ["How a starting number becomes a final number", "Waterfall chart", "Waterfall chart"],
        ["Patterns across two dimensions (station × day)", "Heatmap", "Matrix + conditional formatting"],
        ["Exact values someone needs to check", "Table or matrix", "Table / Matrix"],
        ["Where things are", "Map", "Azure Maps / Filled map"],
        ["Records dropping out step by step", "Funnel", "Funnel chart"],
        ["Why a number is high (break it down)", "Decomposition tree", "Decomposition tree"],
      ] },
    { type: "charts", h: "Each chart, drawn from our data", items: [
      { name: "KPI card", also: "card, big number, scorecard",
        use: ["One number everyone needs to see first: total revenue, sales count.", "Add a comparison (vs last month or target) so the number has meaning."],
        avoid: ["Many cards in a row with no comparison: nobody knows if they're good or bad."],
        pbi: "Card or New card visual. The comparison is usually a MoM (Month-over-Month) % DAX (Data Analysis Expressions) measure.",
        test: ["Recalculate the number in SQL (Structured Query Language) and compare.", "Check the sign and direction of the arrow (our dashboard shows a fall as a rise).", "Check it responds to slicers (filters)."],
        sql: `SELECT SUBSTR(date_key, 1, 7) AS month,
       ROUND(SUM(amount), 2)  AS revenue,
       SUM(txn_type = 'SALE') AS sales
FROM fact_sales
GROUP BY 1
ORDER BY 1;`,
        draw: r => { const o = gObjs(r), n = o[o.length - 1], p = o[o.length - 2];
          return VIZ.kpi({ cards: [
            { label: "Revenue, November", value: "₹" + VIZ.short(n.revenue), delta: (n.revenue - p.revenue) / p.revenue * 100, deltaText: "vs October" },
            { label: "Sales, November", value: VIZ.nf(n.sales), delta: (n.sales - p.sales) / p.sales * 100, deltaText: "vs October" },
            { label: "Revenue, Sep–Nov", value: "₹" + VIZ.short(o.reduce((a, x) => a + x.revenue, 0)), sub: "3 months" } ] }); },
        note: r => { const o = gObjs(r), n = o[o.length - 1], p = o[o.length - 2]; return `November revenue is ${n.revenue < p.revenue ? "down" : "up"} ${VIZ.nf(Math.abs((n.revenue - p.revenue) / p.revenue * 100), 2)}% on October. The card must show ▼ for a fall.`; } },

      { name: "Line chart", also: "trend line",
        use: ["Change over <b>time</b>: days, weeks, months.", "Up to about 4 lines. More than that becomes 'spaghetti': use small multiples (one small chart per line) instead."],
        avoid: ["Categories with no natural order (stations, products): use bars.", "Very few points (2 or 3): use columns."],
        pbi: "Line chart. Put the date on the X-axis and the region in Legend.",
        test: ["Are days with no data shown as 0, a gap, or silently skipped? Each tells a different story.", "Does the date axis start and end on the right days?"],
        sql: `WITH f AS (
  SELECT f.date_key, TRIM(s.region) AS region, SUM(f.amount) AS revenue
  FROM fact_sales f JOIN dim_station s ON s.station_id = f.station_id
  GROUP BY 1, 2
),
grid AS (   -- every day x every region, so empty days show as 0
  SELECT d.date_key, r.region
  FROM dim_date d
  CROSS JOIN (SELECT DISTINCT TRIM(region) AS region FROM dim_station) r
)
SELECT g.date_key AS day, g.region, ROUND(COALESCE(f.revenue, 0)) AS revenue
FROM grid g LEFT JOIN f ON f.date_key = g.date_key AND f.region = g.region
ORDER BY g.region, g.date_key;`,
        draw: r => { const o = gObjs(r), days = [...new Set(o.map(x => x.day))];
          return VIZ.line({ x: days, xTick: (x, i) => x.endsWith("-01") || i === days.length - 1 ? gDay(x) : null, xFull: gDay,
            series: G_REG.map(g => ({ name: g, values: days.map(dd => (o.find(x => x.day === dd && x.region === g) || { revenue: 0 }).revenue) })), label: "Daily revenue by region" }); },
        note: r => { const o = gObjs(r); const zero = o.filter(x => x.region === "South" && x.revenue === 0).length;
          return zero ? `The South line drops to 0 on ${zero} days: that's the date-format bug from Scenario 1, visible at a glance.` : "All four regions trade every day: no gaps."; } },

      { name: "Grouped (clustered) column chart", also: "clustered bar, side-by-side bars",
        use: ["Compare categories (months) <b>and</b> a second grouping (regions) side by side.", "When the reader needs to compare the bars inside each group."],
        avoid: ["More than about 4 bars per group: hard to read.", "When the total matters more than the parts: use stacked."],
        pbi: "Clustered column chart (vertical) or Clustered bar chart (horizontal). Power BI has no built-in 'stacked and grouped' chart; use small multiples for that.",
        test: ["Bars must start at 0. A cut-off axis exaggerates differences.", "The legend order and colours stay the same when you filter."],
        sql: `SELECT SUBSTR(f.date_key, 1, 7) AS month, TRIM(s.region) AS region, ROUND(SUM(f.amount)) AS revenue
FROM fact_sales f JOIN dim_station s ON s.station_id = f.station_id
GROUP BY 1, 2
ORDER BY 1, 2;`,
        draw: r => { const o = gObjs(r), months = [...new Set(o.map(x => x.month))];
          return VIZ.grouped({ cats: months, catLabel: m => G_MONTH[m] || m, series: G_REG.map(g => ({ name: g, values: months.map(m => (o.find(x => x.month === m && x.region === g) || { revenue: 0 }).revenue) })), label: "Monthly revenue by region" }); },
        note: r => { const o = gObjs(r), s = o.filter(x => x.region === "South"), n = o.filter(x => x.region === "North");
          const sr = s.reduce((a, x) => a + x.revenue, 0), nr = n.reduce((a, x) => a + x.revenue, 0);
          return sr < nr * 0.5 ? "South's bars are tiny next to the other regions: a data problem, not a business one." : "The four regions are close each month. Comparing within a month is easy."; } },

      { name: "Stacked column chart", also: "stacked bar",
        use: ["Show the <b>total</b> and roughly what it's made of.", "Few parts (2 to 5)."],
        avoid: ["Comparing the middle segments exactly: they don't start from the same line, so they're hard to compare.", "Tiny segments next to a huge one (as here): they become invisible."],
        pbi: "Stacked column chart. Put Category in Legend. Turn on 'Total labels'.",
        test: ["Do the segments add up to the column total? Recalculate in SQL.", "Is a '(Blank)' segment hiding data?"],
        sql: `SELECT SUBSTR(date_key, 1, 7) AS month, category, ROUND(SUM(amount)) AS revenue
FROM fact_sales
GROUP BY 1, 2
ORDER BY 1, 2;`,
        draw: r => { const o = gObjs(r), months = [...new Set(o.map(x => x.month))], cats = ["FUEL", "LUBRICANT", "SHOP"];
          return VIZ.stacked({ cats: months, catLabel: m => G_MONTH[m] || m, series: cats.map(c => ({ name: c, values: months.map(m => (o.find(x => x.month === m && x.category === c) || { revenue: 0 }).revenue) })), label: "Monthly revenue by category" }); },
        note: r => { const o = gObjs(r), t = o.reduce((a, x) => a + x.revenue, 0), f = o.filter(x => x.category === "FUEL").reduce((a, x) => a + x.revenue, 0);
          return `Fuel is ${VIZ.nf(f / t * 100, 0)}% of revenue, so the other parts are thin slivers. To compare lubricant vs shop, a grouped chart would be clearer.`; } },

      { name: "100% stacked column chart", also: "percent stacked, mix chart",
        use: ["Compare the <b>mix</b> (shares) between groups when their totals differ.", "Answers: 'What share of each region pays by card?'"],
        avoid: ["When the real size matters: every column is stretched to 100%, so totals are hidden."],
        pbi: "100% stacked column chart.",
        test: ["Every column must reach exactly 100%.", "Look for a '(Blank)' segment: here it exposes the fleet-card bug in version 1.1."],
        sql: `SELECT TRIM(s.region) AS region,
       COALESCE(f.payment_method, '(blank)') AS payment_method,
       COUNT(*) AS sales
FROM fact_sales f JOIN dim_station s ON s.station_id = f.station_id
GROUP BY 1, 2
ORDER BY 1, 2;`,
        draw: r => { const o = gObjs(r), pays = G_PAY.filter(p => o.some(x => x.payment_method === p));
          return VIZ.stacked({ pct: true, fmt: v => VIZ.nf(v) + " sales", cats: G_REG, colors: pays.map(gPayColor), series: pays.map(p => ({ name: p, values: G_REG.map(g => (o.find(x => x.region === g && x.payment_method === p) || { sales: 0 }).sales) })), label: "Payment mix by region" }); },
        note: r => gObjs(r).some(x => x.payment_method === "(blank)") ? "The grey '(blank)' slice is every fleet-card sale that lost its label in version 1.1." : "Four payment methods, no blanks. Switch to version 1.1 to see the bug appear." },

      { name: "Bar chart, sorted (ranking / Top N)", also: "horizontal bar, leaderboard",
        use: ["Rankings and Top N lists.", "Long labels (station or product names) read easily on a horizontal bar."],
        avoid: ["Unsorted bars: the eye can't find the biggest one."],
        pbi: "Bar chart, sorted by the measure, with a Top N filter in the Filters pane. Our dashboard's Top 5 is sorted by the wrong measure (Scenario 6).",
        test: ["Sorted by the measure named in the title?", "Ties: is the order stable?", "Does the Top N filter use the same measure as the title?"],
        sql: `SELECT station_id, ROUND(SUM(amount)) AS revenue
FROM fact_sales
GROUP BY station_id
ORDER BY revenue DESC
LIMIT 10;`,
        draw: r => VIZ.hbar({ rows: gObjs(r).map(x => ({ label: x.station_id, value: x.revenue })), label: "Top 10 stations by revenue" }),
        note: r => `${gObjs(r)[0].station_id} is the top station. Compare with the dashboard's 'Top 5 by Net Revenue'.` },

      { name: "Donut / pie chart", also: "doughnut, ring chart",
        use: ["One whole split into <b>2 to 5 parts</b>, when the message is 'this part is about half'."],
        avoid: ["More than 5 slices.", "Parts of similar size (25% vs 28%): people can't compare angles well, so use a bar.", "Comparing two pies side by side: use a 100% stacked bar."],
        pbi: "Donut chart or Pie chart. Show percentages in the detail labels.",
        test: ["Percentages add to 100%.", "Is there a '(Blank)' slice?", "Are tiny slices grouped into 'Other' consistently?"],
        sql: `SELECT COALESCE(payment_method, '(blank)') AS payment_method, COUNT(*) AS sales
FROM fact_sales
GROUP BY 1
ORDER BY sales DESC;`,
        draw: r => { const o = gObjs(r); return VIZ.donut({ parts: o.map(x => ({ name: x.payment_method, value: x.sales, color: gPayColor(x.payment_method) })), centre: VIZ.nf(o.reduce((a, x) => a + x.sales, 0)), centreSub: "sales", fmt: v => VIZ.nf(v) + " sales", label: "Sales by payment method" }); },
        note: r => { const o = gObjs(r); return `${o.length} slices: fine for a donut. With 12 products it would be unreadable.`; } },

      { name: "Sunburst chart", also: "multi-level donut, radial treemap",
        use: ["Share of a whole <b>with levels</b>: inner ring = category, outer ring = product inside it.", "When the hierarchy itself is the story."],
        avoid: ["Exact comparisons: angles on the outer ring are hard to judge. A treemap or a sorted bar is usually clearer.", "More than 2 or 3 levels."],
        pbi: "Not built in: add the 'Sunburst' custom visual from AppSource (check your company allows custom visuals). Built-in alternatives: Treemap, Decomposition tree.",
        test: ["Each outer ring adds up to its inner segment.", "Products not mapped to a category ('Blank' parent) show up here."],
        sql: `SELECT f.category, p.product_name, ROUND(SUM(f.amount)) AS revenue
FROM fact_sales f JOIN dim_product p ON p.product_code = f.product_code
GROUP BY 1, 2
ORDER BY 1, 3 DESC;`,
        draw: r => { const o = gObjs(r), cats = ["FUEL", "LUBRICANT", "SHOP"];
          return VIZ.sunburst({ tree: cats.map(c => ({ name: c, children: o.filter(x => x.category === c).map(x => ({ name: x.product_name, value: x.revenue })) })), centre: "Revenue", label: "Revenue by category and product" }); },
        note: () => "Hover over the outer ring: each product's share of its category and of the total." },

      { name: "Scatter chart", also: "XY chart, bubble chart (with size)",
        use: ["Do two numbers move together? (More litres → more revenue?)", "Spotting the odd one out: a point far from the rest."],
        avoid: ["When one of the values is a category or a date."],
        pbi: "Scatter chart. Put the station in 'Values' so there's one dot per station.",
        test: ["One dot per item? (A missing 'Values' field gives a single dot.)", "Outliers: real, or a data error?"],
        sql: `SELECT station_id,
       ROUND(SUM(CASE WHEN category = 'FUEL' THEN qty END)) AS fuel_litres,
       ROUND(SUM(amount))                                   AS revenue
FROM fact_sales
GROUP BY station_id;`,
        draw: r => { const o = gObjs(r); const reg = id => { const n = +id.slice(2); return n <= 10 ? 1 : n <= 20 ? 2 : n <= 30 ? 0 : 3; };
          return VIZ.scatter({ points: o.map(x => ({ label: x.station_id, x: x.fuel_litres || 0, y: x.revenue, color: reg(x.station_id) === 2 ? VIZ.C[1] : VIZ.C[0] })), xName: "Fuel litres", yName: "Revenue (₹)",
            legend: { names: ["South stations", "Other regions"], colors: [VIZ.C[1], VIZ.C[0]] }, label: "Litres vs revenue per station" }); },
        note: r => { const o = gObjs(r), low = o.filter(x => (x.fuel_litres || 0) < 5000).length; return low >= 5 ? `${low} stations sit in the bottom-left corner: the South stations whose sales were lost.` : "Stations form a straight band: more litres, more revenue. No odd ones out."; } },

      { name: "Two measures with different units (instead of a dual-axis combo)", also: "combo chart, line + column",
        use: ["Showing revenue (₹) and number of sales together over time.", "Best practice: <b>two charts stacked, same time axis</b>. Each has its own honest scale."],
        avoid: ["A single chart with two Y-axes (Power BI's 'Line and clustered column'): the two scales are arbitrary, so lines can be made to cross wherever you like. That misleads readers."],
        pbi: "Two visuals aligned one above the other. If the business insists on a combo chart, label both axes clearly.",
        test: ["Each axis labelled with its unit.", "Both charts use the same date range and filters."],
        sql: `SELECT MIN(date_key)            AS week_start,
       ROUND(SUM(amount))       AS revenue,
       SUM(txn_type = 'SALE')   AS sales
FROM fact_sales
GROUP BY strftime('%W', date_key)
ORDER BY week_start;`,
        draw: r => { const o = gObjs(r), x = o.map(v => v.week_start);
          return `<div class="vcap">Weekly revenue (₹)</div>` + VIZ.grouped({ H: 170, cats: x, catLabel: gDay, series: [{ name: "Revenue", values: o.map(v => v.revenue) }], label: "Weekly revenue" }) +
            `<div class="vcap">Weekly number of sales</div>` + VIZ.line({ H: 150, x, xTick: gDay, xFull: gDay, fmt: v => VIZ.nf(v), colors: [VIZ.C[1]], series: [{ name: "Sales", values: o.map(v => v.sales) }], label: "Weekly sales" }); },
        note: () => "The first and last weeks are partial (the period starts on a Tuesday and ends on a Monday). Always say so, or the dip looks like a real drop." },

      { name: "Waterfall chart", also: "bridge chart",
        use: ["How a starting number becomes the final number, step by step.", "<b>Perfect for reconciliation</b>: sent → rejected → lost → arrived."],
        avoid: ["When the steps aren't additive (can't be added or subtracted)."],
        pbi: "Waterfall chart. Category = step name, Y-axis = the amount.",
        test: ["The last bar = first bar − all the steps in between.", "Signs: decreases shown as decreases."],
        sql: `WITH sent AS (SELECT COUNT(*) AS n FROM (SELECT txn_id FROM stg_pos_feed_a UNION SELECT TransactionNo FROM stg_pos_feed_b)),
rejected  AS (SELECT COUNT(DISTINCT txn_id) AS n FROM etl_rejects),
arrived   AS (SELECT COUNT(DISTINCT txn_id) AS n FROM fact_sales)
SELECT sent.n                           AS sent,
       rejected.n                       AS rejected,
       sent.n - rejected.n - arrived.n  AS lost,
       arrived.n                        AS in_warehouse
FROM sent, rejected, arrived;`,
        draw: r => { const o = gObjs(r)[0]; return VIZ.waterfall({ steps: [{ name: "Sent", value: o.sent, kind: "total" }, { name: "Rejected", value: o.rejected, kind: "minus" }, { name: "Lost (no trace)", value: o.lost, kind: "minus" }, { name: "In warehouse", value: o.in_warehouse, kind: "total" }], label: "Reconciliation waterfall" }); },
        note: r => { const o = gObjs(r)[0]; return `${VIZ.nf(o.sent)} sent − ${VIZ.nf(o.rejected)} rejected − ${VIZ.nf(o.lost)} lost = ${VIZ.nf(o.in_warehouse)} in the warehouse. 'Lost' must be 0.`; } },

      { name: "Heatmap", also: "matrix with colour scale, calendar heatmap",
        use: ["Patterns across <b>two</b> dimensions: every station × every day.", "Spotting holes: missing days jump out as pale stripes."],
        avoid: ["When exact values matter: show a table as well."],
        pbi: "Matrix visual with conditional formatting (background colour) on the value.",
        test: ["Are missing combinations shown (0) or silently left out? Only a full grid shows gaps (see Scenario 3, question 5)."],
        sql: `WITH grid AS (            -- every station x every day, with its number of sales
  SELECT s.station_id, TRIM(s.region) AS region, d.date_key, COUNT(f.txn_id) AS sales
  FROM dim_station s
  CROSS JOIN dim_date d
  LEFT JOIN fact_sales f ON f.station_id = s.station_id AND f.date_key = d.date_key
  GROUP BY 1, 2, 3
)
SELECT station_id, region,
       MIN(date_key)                                AS first_day,
       GROUP_CONCAT(sales, ',' ORDER BY date_key)   AS sales_per_day   -- one row per station
FROM grid
GROUP BY 1, 2
ORDER BY 1;`,
        draw: r => { const o = gObjs(r), n = o[0].sales_per_day.split(",").length, d0 = new Date(o[0].first_day + "T00:00:00Z");
          const days = Array.from({ length: n }, (_, i) => new Date(d0.getTime() + i * 864e5).toISOString().slice(0, 10));
          return VIZ.heatmap({ rows: o.map(x => ({ name: x.station_id, group: x.region, values: x.sales_per_day.split(",").map(Number) })), cols: days, colTick: c => c.endsWith("-01") ? gDay(c) : null, label: "Sales per station per day" }); },
        note: r => { const z = gObjs(r).reduce((a, x) => a + x.sales_per_day.split(",").filter(v => v === "0").length, 0); return z ? `${VIZ.nf(z)} station-days have no sales (pale red). Look at the South block.` : "Every station has sales every day: the grid is fully coloured."; } },
    ] },
    { type: "cards", h: "Common chart mistakes (and what to do instead)", items: [
      ["Pie with many slices", "More than 5 slices can't be read. Use a sorted bar chart."],
      ["Bar axis not starting at 0", "A bar's length is its value. Cutting the axis makes small differences look huge."],
      ["Two Y-axes on one chart", "The scales are arbitrary, so the lines cross wherever you choose. Use two charts."],
      ["Colours that change meaning", "If 'South' is green in one chart, it must be green in every chart, even after filtering."],
      ["Too many lines", "More than 4 or 5 lines is spaghetti. Use small multiples or highlight one line."],
      ["3D effects and shadows", "They distort sizes and add nothing. Keep it flat."],
      ["Line chart for categories", "A line implies 'in between' values. Stations have no in-between: use bars."],
      ["Missing data drawn as nothing", "A day with no data should show as 0 or a visible gap, not be silently skipped."],
    ] },
    { type: "checklist", h: "What a tester checks on any Power BI visual",
      items: ["Totals match a SQL (Structured Query Language) query on the same data.", "Slicers and filters apply, and clicking one visual filters the others as expected.",
        "No unexpected '(Blank)' category.", "Sort order matches the title (e.g. 'Top 5 by revenue' is sorted by revenue).",
        "Units and formats: ₹, %, decimals, Cr (Crore) / L (Lakh).", "Date range includes the first and last day.",
        "Tooltips show the same numbers as the axis or labels.", "Drill-down: the children add up to the parent.",
        "RLS (Row-Level Security): 'View as role' shows only that role's data.", "Exported data (Export data → CSV) matches what's on screen.",
        "The 'last refreshed' time is today's."] },
  ],
},
// =====================================================================================
{
  id: "cte", short: "CTEs (WITH)", title: "CTE (Common Table Expression): writing SQL step by step", db: "dw",
  intro: `A <b>CTE (Common Table Expression)</b> is a named, temporary result that you write at the top of a query with <code>WITH</code>, then use like a table.
    It exists only while that one query runs. Think of it as <b>"first work out this, then work out that, then show me"</b>.
    Almost every reconciliation query in this Studio uses CTEs, because they let you build the check in readable steps.`,
  sections: [
    { type: "flow", h: "The shape of every CTE", boxes: [
      { t: "WITH step_1 AS ( … )", s: "work out something, give it a name" },
      { t: ", step_2 AS ( … )", s: "can use step_1" },
      { t: "SELECT … FROM step_2", s: "the final answer" } ] },
    { type: "sql", h: "1 · Same question, easier to read",
      html: `Question: <b>which stations earn more than the average station?</b> Without a CTE you nest queries inside queries (shown in grey below). With CTEs, each step has a name.`,
      before: `-- Without a CTE: you read it from the inside out
SELECT station_id, revenue
FROM (SELECT station_id, ROUND(SUM(amount)) AS revenue FROM fact_sales GROUP BY station_id)
WHERE revenue > (SELECT AVG(r) FROM (SELECT SUM(amount) AS r FROM fact_sales GROUP BY station_id))
ORDER BY revenue DESC;`,
      sql: `WITH station_revenue AS (            -- step 1: revenue per station
  SELECT station_id, ROUND(SUM(amount)) AS revenue
  FROM fact_sales
  GROUP BY station_id
),
average AS (                          -- step 2: the average of step 1
  SELECT AVG(revenue) AS avg_revenue FROM station_revenue
)
SELECT s.station_id, s.revenue, ROUND(a.avg_revenue) AS average_station
FROM station_revenue s, average a
WHERE s.revenue > a.avg_revenue
ORDER BY s.revenue DESC;`,
      answer: r => `${r.rows.length} stations earn more than the average station.` },
    { type: "sql", h: "2 · The reconciliation pattern: sent vs arrived vs rejected",
      html: `The most common CTE in testing: one CTE per side, then compare them. This is Scenario 1's main check, written as small steps.`,
      sql: `WITH sent AS (          -- side 1: what the source files contained
  SELECT COUNT(DISTINCT txn_id) AS n FROM stg_pos_feed_a
),
arrived AS (       -- side 2: what reached the warehouse
  SELECT COUNT(DISTINCT txn_id) AS n FROM fact_sales WHERE source_system = 'FEED_A'
),
rejected AS (      -- side 3: what was refused, with a reason
  SELECT COUNT(DISTINCT txn_id) AS n FROM etl_rejects WHERE source_system = 'FEED_A'
)
SELECT sent.n AS sent, arrived.n AS arrived, rejected.n AS rejected,
       sent.n - arrived.n - rejected.n AS unexplained     -- must be 0
FROM sent, arrived, rejected;`,
      highlight: [{ col: "unexplained", when: "nonzero" }],
      answer: r => { const u = r.rows[0][3]; return u ? `${u} sales from file A are unexplained: lost without a trace.` : "File A fully reconciles: unexplained = 0."; } },
    { type: "sql", h: "3 · Recursive CTE: build a calendar to find missing days",
      html: `A <b>recursive</b> CTE refers to itself, so it can generate rows: here, every day from 1 Sep to 30 Nov.
        Then we look for days when station ST011 (South) has no sales. A plain GROUP BY can never show a day that has no rows; a generated calendar can.`,
      sql: `WITH RECURSIVE calendar(day) AS (
  SELECT '2026-09-01'                       -- start here
  UNION ALL
  SELECT date(day, '+1 day') FROM calendar  -- add one day…
  WHERE day < '2026-11-30'                  -- …until the end date
)
SELECT c.day AS day_with_no_sales
FROM calendar c
WHERE c.day NOT IN (SELECT date_key FROM fact_sales WHERE station_id = 'ST011')
ORDER BY c.day;`,
      answer: r => r.rows.length ? `ST011 has no sales on ${r.rows.length} of 91 days. In real life a station never closes that often, so it's a data problem.` : "ST011 has sales on all 91 days. (Try version 1.0 to see the missing days.)" },
    { type: "sql", h: "4 · CTE + window function: top 2 stations in each region",
      html: `<code>ROW_NUMBER() OVER (PARTITION BY region ORDER BY revenue DESC)</code> numbers the stations 1, 2, 3… <b>separately inside each region</b>. The CTE lets us then keep only numbers 1 and 2.`,
      sql: `WITH station_revenue AS (
  SELECT TRIM(s.region) AS region, f.station_id, ROUND(SUM(f.amount)) AS revenue
  FROM fact_sales f JOIN dim_station s ON s.station_id = f.station_id
  GROUP BY 1, 2
),
ranked AS (
  SELECT *, ROW_NUMBER() OVER (PARTITION BY region ORDER BY revenue DESC) AS rank_in_region
  FROM station_revenue
)
SELECT region, rank_in_region, station_id, revenue
FROM ranked
WHERE rank_in_region <= 2
ORDER BY region, rank_in_region;`,
      answer: () => "The same pattern answers 'latest record per customer' and 'first load of each file'." },
    { type: "sql", h: "5 · CTE to find (and remove) duplicates",
      html: `Number the copies of each sale ID: copy 1 is the one to keep, copies 2+ are duplicates.
        In <b>SQL Server</b> you can delete straight through the CTE: <code>WITH d AS (…) DELETE FROM d WHERE copy_no &gt; 1;</code>. Here (read-only) we just list them.`,
      sql: `WITH numbered AS (
  SELECT txn_id, station_id, amount,
         ROW_NUMBER() OVER (PARTITION BY txn_id ORDER BY rowid) AS copy_no
  FROM fact_sales
)
SELECT txn_id AS sale_id, station_id, amount, copy_no
FROM numbered
WHERE copy_no > 1          -- the extra copies
ORDER BY txn_id;`,
      highlight: [{ col: "copy_no", when: "gt", value: 1 }],
      answer: r => r.rows.length ? `${r.rows.length} extra copies found (version 1.0 doesn't remove duplicates).` : "No duplicates in this version." },
    { type: "table", h: "CTE vs subquery vs temp table vs view: when to use which",
      head: ["", "What it is", "Lives for", "Use it when"],
      rows: [
        ["CTE", "Named step inside one query (WITH …)", "That one query", "You want readable, step-by-step logic. Most reconciliation queries."],
        ["Subquery", "A query nested inside another", "That one query", "A tiny, one-off step. Gets hard to read when nested deeply."],
        ["Temp table", "A real table stored temporarily (#temp in SQL Server, CREATE TEMP TABLE here)", "Your session", "You reuse a big intermediate result many times, or need an index on it (Scenario 2 stores hashes this way)."],
        ["View", "A saved query, stored in the database", "Until dropped", "Many people or reports need the same logic."],
      ] },
    { type: "cards", h: "Good to know (interview points)", items: [
      ["Performance", "In SQL Server a CTE is usually not stored: if you use it twice, it may run twice. For heavy reuse, use a temp table."],
      ["Scope", "A CTE only exists for the single statement that follows WITH. The next query can't see it."],
      ["Recursion limit", "SQL Server stops a recursive CTE after 100 levels by default. Change it with OPTION (MAXRECURSION n)."],
      ["Everywhere", "CTEs work in SQL Server, Oracle, PostgreSQL, MySQL 8+, Snowflake, BigQuery, Databricks SQL and SQLite (used here)."],
    ] },
  ],
},
// =====================================================================================
{
  id: "cost", short: "Saving cost", title: "How to save cost in data testing and reporting",
  intro: `On cloud platforms you pay for <b>compute</b> (every query that runs), <b>storage</b>, <b>licences</b> and <b>people's time</b>.
    Good testers find problems early and check smartly, without scanning everything again and again. Here are the habits that save money, and why each one works.`,
  sections: [
    { type: "cards", h: "Where the money goes", items: [
      ["Compute", "Each query uses processing power. Cloud platforms (Databricks, Snowflake, BigQuery, Microsoft Fabric) charge by time or by data scanned."],
      ["Storage", "Copies of data for testing, history and backups. Cheap per GB (gigabyte), but it adds up."],
      ["Licences", "Power BI Pro / PPU (Premium Per User) per person, or a Fabric capacity (F SKU) per month."],
      ["People's time", "Manual checks, re-runs and fixing bad data that reached reports. Often the biggest cost."],
    ] },
    { type: "table", h: "1 · Test smarter: reconciliation habits that save money",
      head: ["Habit", "Why it saves", "Try it here"],
      rows: [
        ["Compare <b>hashes / checksums</b>, not every column", "One number per row (or per group) instead of 10+ columns: far less data compared and moved between systems.", "Scenario 2, Q2–3"],
        ["<b>Drill down</b>: totals → groups → rows", "Groups whose checksum matches are proven correct without being looked at. Only ~3% of groups needed row-level work in the lab.", "Scenario 2, Q4–6"],
        ["Check only <b>new or changed</b> data (incremental)", "Yesterday's load was already checked. Use a watermark (last loaded date) or CDC (Change Data Capture) to check just today's rows.", ""],
        ["Push the check to where the data is", "Run the count/hash in each database and compare the small results, instead of copying millions of rows across the network.", ""],
        ["<b>Store the row hash</b> when loading", "Calculate it once in the ETL (Extract, Transform, Load) job; every future check reuses it for free.", ""],
        ["Use <b>samples</b> only for a human close look", "Samples are cheap but miss rare problems (0 of 153 in the lab). Use hashes for 100% coverage and samples for manual review.", "Scenario 2, Q8"],
        ["<b>Automate</b> with a quality gate", "Bad data stopped before publishing means no re-runs, no wrong decisions, no firefighting.", "Scenario 4"],
        ["Test early (shift left)", "A problem caught in the raw layer costs one re-load; caught in the dashboard it costs a re-load plus every report built on it.", "Medallion guide"],
      ] },
    { type: "table", h: "Lab example: how much work each method does (1.2 million rows)",
      head: ["Method", "What gets compared", "Finds all 153 problems?"],
      rows: [
        ["Column-by-column, every row", "1.2M rows × 9 columns ≈ 10.8 million values", "Yes, but slow and expensive"],
        ["Totals only", "2 numbers", "No: swapped amounts and blank fields cancel out"],
        ["1% sample", "~12,000 rows", "No: found 0"],
        ["Hash drill-down", "4,550 group checksums, then only the rows in ~150 groups that differ", "Yes, fast and cheap"],
      ] },
    { type: "table", h: "2 · Cheaper queries on cloud platforms",
      head: ["Habit", "Why it saves"],
      rows: [
        ["Select only the columns you need (no SELECT *)", "Cloud tables are stored column by column. BigQuery charges per byte scanned, so fewer columns cost less. LIMIT does <b>not</b> reduce what is scanned."],
        ["Filter on the partition column (e.g. date)", "The engine skips whole partitions (partition pruning). 'Last 3 days' reads 3 days, not 3 years."],
        ["Compact small files (OPTIMIZE) and cluster data", "Fewer, larger files and data sorted by common filters (Z-ORDER / liquid clustering in Databricks) mean less reading."],
        ["Right-size and auto-stop compute", "Use job clusters for scheduled runs, auto-terminate idle clusters, auto-suspend warehouses. Idle compute still costs money."],
        ["Reuse results", "Store a heavy intermediate result once (temp table or table) instead of recalculating it in every query."],
        ["Profile with approximate functions", "approx_count_distinct() is much cheaper than an exact COUNT(DISTINCT) for a quick sense of the data."],
        ["Schedule heavy jobs off-peak", "Avoids needing bigger capacity just for the morning rush."],
      ] },
    { type: "table", h: "3 · Cheaper Power BI",
      head: ["Habit", "Why it saves"],
      rows: [
        ["Remove unused columns and rows from the model", "Smaller model → faster refresh, less memory, fits a smaller capacity."],
        ["Avoid high-cardinality columns (many unique values)", "Transaction IDs and full timestamps compress badly. Split date and time; drop IDs you don't need in visuals."],
        ["Use a star schema", "One fact table + dimension tables compresses and calculates far better than one wide flat table."],
        ["Incremental refresh", "Reload only the last few days instead of the full history on every refresh."],
        ["Pick the right storage mode", "Import is fastest to view but needs refreshes; DirectQuery queries the source every time (source compute cost); Direct Lake (Fabric) reads lakehouse tables directly without a full import."],
        ["Fewer, smarter refreshes", "Refresh when the data actually changes (after the pipeline finishes), not every hour 'just in case'."],
        ["Right licence mix", "Viewers on an F64 (or bigger) Fabric capacity don't need a Pro licence; below that, every viewer needs Pro. Compare costs for your number of users."],
      ] },
    { type: "cards", h: "How to say it in an interview", items: [
      ["One-liner", "\"I keep reconciliation cheap by comparing hashes instead of full rows, drilling down only where checksums differ, checking incrementally, and stopping bad data early with automated quality gates.\""],
    ] },
  ],
},
// =====================================================================================
{
  id: "powerbi", short: "Power BI setup", title: "How a typical Power BI setup looks today, and what a tester checks",
  intro: `Most large companies now run Power BI as part of <b>Microsoft Fabric</b> (Microsoft's all-in-one data platform), usually next to Azure Databricks or Azure SQL.
    The exact setup differs by company. Ask in the interview: <i>"Are you on Fabric capacity or Premium? Import or Direct Lake?"</i> Below is the common picture, layer by layer, with the tester's job at each step.`,
  sections: [
    { type: "flow", h: "The layers, from source to screen", boxes: [
      { t: "1 · Sources", s: "POS (Point of Sale), SAP, CRM, files, APIs" },
      { t: "2 · Data platform", s: "Lakehouse / warehouse: Fabric, Databricks, Azure SQL. Pipelines: ADF (Azure Data Factory) / Fabric Data Factory" },
      { t: "3 · Semantic model", s: "Tables, relationships, DAX measures, RLS (Row-Level Security). Formerly 'dataset'" },
      { t: "4 · Reports", s: "Built in Power BI Desktop (.pbix / .pbip files)" },
      { t: "5 · Workspaces & apps", s: "Dev → Test → Prod via deployment pipelines; users open an App" } ] },
    { type: "table", h: "Key parts explained",
      head: ["Part", "What it is", "Why a tester cares"],
      rows: [
        ["Power BI Desktop", "Free Windows app where reports and models are built.", "You open the .pbix/.pbip, look at measures, and use Performance Analyzer and DAX query view."],
        ["Semantic model", "The data model: tables, relationships, DAX (Data Analysis Expressions) measures, security roles.", "Most number bugs live here: wrong measure, wrong relationship, wrong filter."],
        ["Storage mode", "<b>Import</b> (data copied in, refreshed on schedule) · <b>DirectQuery</b> (asks the source live) · <b>Direct Lake</b> (Fabric: reads lakehouse Delta tables directly) · <b>Composite</b> (a mix).", "Import: test the refresh. DirectQuery: test speed and source load. Direct Lake: test that it doesn't fall back to slower DirectQuery."],
        ["Gateway", "On-premises data gateway: lets the cloud service read servers inside the company network.", "A refresh failing in the Service but working in Desktop is often a gateway or credentials problem."],
        ["Workspace", "A folder in the Power BI Service for a team's models and reports.", "Test in the Dev/Test workspace, never in Prod."],
        ["Deployment pipeline", "Promotes content Dev → Test → Prod, with different data sources per stage.", "Compare stages: is Test really pointing at test data? Did the right version reach Prod?"],
        ["App", "The packaged, read-only view business users open.", "UAT (User Acceptance Testing) is usually done in the Test app with real business users."],
        ["Licences / capacity", "Free, Pro, PPU (Premium Per User), or a Fabric capacity (F SKU, e.g. F64). Microsoft is moving Premium (P) capacities to Fabric (F).", "Feature limits differ: Pro has 1 GB models and 8 scheduled refreshes a day; Premium/Fabric allow 48 and larger models."],
        ["Security", "RLS (Row-Level Security) filters rows per user; OLS (Object-Level Security) hides tables or columns.", "Test with 'View as role' and with real test users from each region."],
        ["Git integration / PBIP", "Reports saved as a PBIP (Power BI Project) folder of text files, stored in Git.", "You can review exactly what changed in a measure between releases: regression testing."],
      ] },
    { type: "table", h: "What to test at each layer",
      head: ["Layer", "Typical checks", "How"],
      rows: [
        ["Source → platform", "Counts, totals, missing/extra records, rejects (everything in Scenarios 1–3)", "SQL reconciliation, hash compare, DQ (Data Quality) rules"],
        ["Platform → semantic model", "Row counts after refresh, relationships (no orphan keys), data types, blanks", "Compare COUNTROWS in DAX with COUNT(*) in SQL"],
        ["Measures", "Each KPI (Key Performance Indicator) equals the business rule", "Recalculate in SQL; run the DAX in DAX Studio or DAX query view (Scenario 6)"],
        ["Visuals", "Sort order, filters, slicers, totals, tooltips, '(Blank)', formats", "Manual test cases + the chart checklist in the Charts guide"],
        ["Security", "Each role sees only its rows", "'View as role' + test users"],
        ["Refresh & performance", "Refresh succeeds on schedule; pages load in a few seconds", "Refresh history, Performance Analyzer"],
        ["Release", "Only the intended changes went live", "Deployment pipeline compare, PBIP diff in Git, regression suite"],
      ] },
    { type: "table", h: "Tools testers use with Power BI",
      head: ["Tool", "Use"],
      rows: [
        ["DAX Studio (free)", "Run DAX queries against a model, see timings, export results to compare with SQL."],
        ["DAX query view (in Desktop)", "Write and run DAX queries inside Power BI Desktop itself."],
        ["Performance Analyzer (in Desktop)", "Shows how long each visual takes and the query it sends."],
        ["Tabular Editor + Best Practice Analyzer", "Inspect and bulk-check measures and model design against rules."],
        ["Power BI REST API (Application Programming Interface) · executeQueries", "Run DAX from a script, so measure checks can be automated in a test pipeline."],
        ["Semantic Link (Fabric notebooks)", "Python library (sempy) to read measures and tables from a model, e.g. to compare them with the lakehouse automatically."],
      ] },
    { type: "table", h: "This lab's dashboard: wrong vs correct DAX",
      head: ["Card", "What the dashboard does (bug)", "Correct DAX measure"],
      rows: [
        ["Average sale (ATV, Average Transaction Value)", "<code>DIVIDE([Net Revenue], DISTINCTCOUNT(fact_sales[loyalty_id]))</code>", "<code>DIVIDE([Net Revenue], [Transactions])</code>"],
        ["Fuel sold (litres)", "<code>SUM(fact_sales[qty])</code> (oil bottles and coffee too)", "<code>CALCULATE(SUM(fact_sales[qty]), fact_sales[category] = \"FUEL\")</code>"],
        ["MoM % (Month-over-Month)", "<code>DIVIDE([Prev] - [Cur], [Cur])</code>", "<code>VAR cur = [Net Revenue] VAR prev = CALCULATE([Net Revenue], DATEADD(dim_date[date], -1, MONTH)) RETURN DIVIDE(cur - prev, prev)</code>"],
        ["Top 5 'by Net Revenue'", "Top N filter uses litres", "Top N filter by <code>[Net Revenue]</code>"],
        ["Transactions", "(correct)", "<code>CALCULATE(COUNTROWS(fact_sales), fact_sales[txn_type] = \"SALE\")</code>"],
      ] },
    { type: "cards", h: "Practise on real Power BI (Windows laptop)", items: [
      ["1 · Export", "In a terminal: <code>python3 tools/export_for_powerbi.py</code> → CSV (Comma-Separated Values) files in <code>output/powerbi/</code>."],
      ["2 · Load", "Power BI Desktop → Get data → Text/CSV, for each file."],
      ["3 · Model", "Model view: link fact_sales to dim_station, dim_product, dim_date (date_key) and dim_loyalty. That's a star schema."],
      ["4 · Measures", "Create the correct measures above, then the buggy ones. Compare both with the SQL in Scenario 6."],
    ] },
  ],
},
// =====================================================================================
{
  id: "medallion", short: "Medallion architecture", title: "Medallion architecture: Bronze → Silver → Gold", db: "dw",
  intro: `<b>Medallion architecture</b> organises data in three layers, like medals: <b>Bronze</b> = raw, <b>Silver</b> = cleaned, <b>Gold</b> = ready for business reports.
    It's the standard design on lakehouse platforms such as Databricks and Microsoft Fabric. For a tester it gives a clear map: <b>reconcile each layer with the one before it</b>.
    <span class="note">(You wrote "Mendelian". This is almost certainly "Medallion", the term used in data engineering.)</span>`,
  sections: [
    { type: "flow", h: "The three layers, and where they are in this lab", boxes: [
      { t: "Source", s: "POS (Point of Sale) files from stations" },
      { t: "🥉 Bronze: raw", s: "Exactly as received, nothing fixed. Lab: stg_pos_feed_a, stg_pos_feed_b", cls: "bronze" },
      { t: "🥈 Silver: clean", s: "Typed, de-duplicated, validated, bad rows set aside. Lab: fact_sales, dim_*, etl_rejects", cls: "silver" },
      { t: "🥇 Gold: business", s: "Aggregated, KPI-ready, star schema for Power BI. Lab: agg_daily_station_sales, dashboard", cls: "gold" } ] },
    { type: "table", h: "What each layer is for, and what to test",
      head: ["Layer", "What happens here", "Tester checks"],
      rows: [
        ["🥉 Bronze", "Land the data as-is (append only). Add load info: file name, load time. Keep history so you can replay.", "Every file arrived (count of files, rows per file); schema hasn't changed (new or renamed columns); nothing loaded twice; row count = source system count."],
        ["🥈 Silver", "Convert types (text → dates, numbers), standardise codes (trim, upper-case), remove duplicates, apply business rules, send bad rows to a quarantine / rejects table.", "Bronze = Silver + rejects (no silent loss); each reject has a valid reason; keys unique; dates parsed correctly; amounts unchanged; business rules hold."],
        ["🥇 Gold", "Aggregate and model for reporting: daily sales per station, KPIs, star schema.", "Gold totals = Silver totals; grain is correct (one row per station per day per category); KPIs match the requirement; Power BI matches Gold."],
      ] },
    { type: "sql", h: "1 · Row counts and totals across the layers",
      html: `A quick health check: how many rows, and how much money, at each layer? Rows naturally drop from Bronze to Silver (duplicates and rejects) and from Silver to Gold (aggregation). The <b>money</b> should only change for a known reason.`,
      sql: `SELECT '1 Bronze (raw files)' AS layer,
       (SELECT COUNT(*) FROM stg_pos_feed_a) + (SELECT COUNT(*) FROM stg_pos_feed_b) AS rows,
       ROUND((SELECT SUM(CAST(amount AS REAL)) FROM stg_pos_feed_a)
           + (SELECT SUM(CAST(LineAmount AS REAL)) FROM stg_pos_feed_b), 2)          AS total_amount
UNION ALL
SELECT '2 Silver (clean sales)', COUNT(*), ROUND(SUM(amount), 2) FROM fact_sales
UNION ALL
SELECT '2 Silver (rejected)', COUNT(*), NULL FROM etl_rejects
UNION ALL
SELECT '3 Gold (daily summary)', COUNT(*), ROUND(SUM(net_amount), 2) FROM agg_daily_station_sales;`,
      answer: () => "Bronze holds more money than Silver: duplicates, rejects and (in version 1.0) truncated paise. Each difference must be explained. That's the Bronze → Silver reconciliation in Scenario 1." },
    { type: "sql", h: "2 · Silver → Gold reconciliation (group by group)",
      html: `Rebuild the Gold summary from Silver and compare every group (station × day × category). A <b>full outer join</b> catches groups missing on either side.`,
      sql: `WITH silver AS (
  SELECT date_key, station_id, category, COUNT(*) AS lines, ROUND(SUM(amount), 2) AS amount
  FROM fact_sales GROUP BY 1, 2, 3
),
gold AS (
  SELECT date_key, station_id, category, txn_lines AS lines, ROUND(net_amount, 2) AS amount
  FROM agg_daily_station_sales
)
SELECT COUNT(*)                                                         AS groups_compared,
       SUM(s.lines IS NULL)                                             AS missing_in_silver,
       SUM(g.lines IS NULL)                                             AS missing_in_gold,
       SUM(s.lines IS NOT g.lines OR ABS(s.amount - g.amount) > 0.01)   AS groups_that_differ
FROM silver s
FULL OUTER JOIN gold g
  ON g.date_key = s.date_key AND g.station_id = s.station_id AND g.category = s.category;`,
      highlight: [{ col: "missing_in_silver", when: "nonzero" }, { col: "missing_in_gold", when: "nonzero" }, { col: "groups_that_differ", when: "nonzero" }],
      answer: r => { const [n, a, b, c] = r.rows[0]; return a + b + c ? `${a + b + c} groups don't match between Silver and Gold.` : `All ${VIZ.nf(n)} groups match. Gold is a faithful summary of Silver, so if a Gold number is wrong, the problem is upstream (Bronze → Silver).`; } },
    { type: "sql", h: "3 · Gold grain check: one row per station, day and category",
      html: `"Grain" = what one row means. If Gold has two rows for the same station-day-category, every report built on it double-counts.`,
      sql: `SELECT date_key, station_id, category, COUNT(*) AS rows_for_this_group
FROM agg_daily_station_sales
GROUP BY 1, 2, 3
HAVING COUNT(*) > 1;`,
      answer: r => r.rows.length ? `${r.rows.length} groups appear more than once: the grain is broken.` : "No group appears twice: the grain is correct." },
    { type: "cards", h: "On real platforms (good interview points)", items: [
      ["Databricks / Fabric", "Bronze, Silver and Gold are Delta tables in a lakehouse. Pipelines (notebooks, Lakeflow / Delta Live Tables, Fabric Data Factory) move data between them."],
      ["Built-in data checks", "Databricks pipelines support 'expectations', e.g. <code>CONSTRAINT valid_amount EXPECT (amount &gt; 0) ON VIOLATION DROP ROW</code>, which counts and reports bad rows automatically."],
      ["Time travel for regression", "Delta keeps old versions: <code>SELECT … FROM silver.sales VERSION AS OF 12</code> lets you compare before and after a release, like Scenario 5."],
      ["Lineage", "Unity Catalog (Databricks) and Fabric show which Gold table and report depend on which Silver/Bronze tables: you know what to retest after a change."],
      ["Why it saves cost", "Catching a problem in Bronze/Silver means re-running one step, not rebuilding every Gold table and report. See the Saving cost guide."],
    ] },
  ],
},
];
