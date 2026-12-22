/* Small SVG chart kit for the "Charts" guide. No libraries.
   Palette: validated categorical order (dataviz reference palette, light mode). One y-axis per chart. */
(function () {
  const C = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
  const BLANK = "#9aa5b4";                       // reserved for "(blank)" / missing values
  const SEQ = ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"];
  const e = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const nf = (v, d = 0) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: d });
  const short = v => { const a = Math.abs(v);
    if (a >= 1e7) return (v / 1e7).toFixed(a >= 1e8 ? 0 : 1).replace(/\.0$/, "") + " Cr";
    if (a >= 1e5) return (v / 1e5).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, "") + " L";
    if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "k";
    return nf(v, 1); };
  const rs = v => "₹" + nf(v);
  function ticks(max, n = 4) {
    if (!(max > 0)) return [0, 1];
    const raw = max / n, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    const step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p, t = [];
    for (let v = 0; ; v += step) { t.push(+v.toPrecision(12)); if (v >= max - 1e-9) break; }
    return t;
  }
  const svg = (W, H, g, label) => `<svg class="viz" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(label || "chart")}">${g}</svg>`;
  const legend = (names, colors) => `<div class="vlegend">${names.map((n, i) => `<span><i style="background:${colors ? colors[i] : C[i]}"></i>${e(n)}</span>`).join("")}</div>`;
  function yAxis(t, Y, x0, x1, fmt) {
    return t.map(v => `<line x1="${x0}" x2="${x1}" y1="${Y(v)}" y2="${Y(v)}" class="vg${v === 0 ? " v0" : ""}"/><text x="${x0 - 8}" y="${Y(v) + 4}" text-anchor="end" class="vt">${e(fmt(v))}</text>`).join("");
  }
  // bar with 4px rounded data-end, square at the baseline
  function bar(x, y, w, h, fill, tip, up = true) {
    if (h <= 0.5) return `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(h, 1)}" fill="${fill}" data-tip="${e(tip)}"/>`;
    const r = Math.min(4, w / 2, h);
    const d = up
      ? `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
      : `M${x},${y}V${y + h - r}Q${x},${y + h} ${x + r},${y + h}H${x + w - r}Q${x + w},${y + h} ${x + w},${y + h - r}V${y}Z`;
    return `<path d="${d}" fill="${fill}" data-tip="${e(tip)}"/>`;
  }
  const tipRow = (color, name, val) => `<div><i style="background:${color}"></i>${e(name)}: <b>${val}</b></div>`;

  /* ---------- line: d = {x:[..], series:[{name, values}], xTick(x,i)->label|null, xFull(x), fmt, colors?} */
  function line(d) {
    const W = d.W || 700, H = d.H || 270, L = 58, R = 14, T = 12, B = 28, n = d.x.length;
    const top = ticks(Math.max(...d.series.flatMap(s => s.values)), 4), mx = top[top.length - 1];
    const X = i => L + (W - L - R) * (n === 1 ? 0.5 : i / (n - 1)), Y = v => T + (H - T - B) * (1 - v / mx);
    const col = d.colors || C, fmt = d.fmt || rs;
    let g = yAxis(top, Y, L, W - R, d.yFmt || short);
    d.x.forEach((x, i) => { const lb = d.xTick ? d.xTick(x, i) : x; if (lb) g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" class="vt">${e(lb)}</text>`; });
    d.series.forEach((s, si) => { g += `<path d="${s.values.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + "," + Y(v).toFixed(1)).join("")}" fill="none" stroke="${col[si]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`; });
    if (n <= 20) d.series.forEach((s, si) => s.values.forEach((v, i) => g += `<circle cx="${X(i)}" cy="${Y(v)}" r="4" fill="${col[si]}" stroke="#fff" stroke-width="2"/>`));
    const w = (W - L - R) / Math.max(1, n - 1);
    d.x.forEach((x, i) => {
      const tip = `<b>${e(d.xFull ? d.xFull(x) : x)}</b>` + d.series.map((s, si) => tipRow(col[si], s.name, fmt(s.values[i]))).join("");
      g += `<rect class="hov" x="${X(i) - w / 2}" y="${T}" width="${w}" height="${H - T - B}" data-tip="${e(tip)}"/>`;
    });
    return (d.series.length > 1 ? legend(d.series.map(s => s.name), col) : "") + svg(W, H, g, d.label);
  }

  /* ---------- grouped (clustered) columns: d = {cats, series:[{name,values}], fmt, catLabel} */
  function grouped(d) {
    const W = d.W || 700, H = d.H || 270, L = 58, R = 10, T = 12, B = 28, k = d.series.length, col = d.colors || C, fmt = d.fmt || rs;
    const top = ticks(Math.max(...d.series.flatMap(s => s.values)), 4), mx = top[top.length - 1];
    const Y = v => T + (H - T - B) * (1 - v / mx), band = (W - L - R) / d.cats.length, inner = band * (k > 1 ? 0.78 : 0.55), bw = (inner - 2 * (k - 1)) / k;
    let g = yAxis(top, Y, L, W - R, d.yFmt || short);
    d.cats.forEach((c, ci) => {
      d.series.forEach((s, si) => { const v = s.values[ci], x = L + band * ci + (band - inner) / 2 + si * (bw + 2);
        g += bar(x, Y(v), bw, Y(0) - Y(v), col[si], `<b>${e(d.catLabel ? d.catLabel(c) : c)}</b>${tipRow(col[si], s.name, fmt(v))}`); });
      g += `<text x="${L + band * ci + band / 2}" y="${H - 8}" text-anchor="middle" class="vt">${e(d.catLabel ? d.catLabel(c) : c)}</text>`;
    });
    return (k > 1 ? legend(d.series.map(s => s.name), col) : "") + svg(W, H, g, d.label);
  }

  /* ---------- stacked columns (pct = 100% stacked): d = {cats, series, fmt, pct, colors} */
  function stacked(d) {
    const W = d.W || 700, H = d.H || 270, L = 58, R = 10, T = 12, B = 28, col = d.colors || C, fmt = d.fmt || rs;
    const totals = d.cats.map((_, ci) => d.series.reduce((a, s) => a + (s.values[ci] || 0), 0));
    const top = d.pct ? [0, 25, 50, 75, 100] : ticks(Math.max(...totals), 4), mx = top[top.length - 1];
    const Y = v => T + (H - T - B) * (1 - v / mx), band = (W - L - R) / d.cats.length, bw = Math.min(band * 0.55, 90);
    let g = yAxis(top, Y, L, W - R, d.pct ? v => v + "%" : short);
    d.cats.forEach((c, ci) => {
      let acc = 0; const x = L + band * ci + (band - bw) / 2, segs = d.series.map((s, si) => ({ s, si, v: s.values[ci] || 0 })).filter(o => o.v > 0);
      segs.forEach((o, j) => {
        const val = d.pct ? o.v / totals[ci] * 100 : o.v, y0 = Y(acc), y1 = Y(acc + val), last = j === segs.length - 1;
        const h = Math.max(0, y0 - y1 - (last ? 0 : 2));
        const tip = `<b>${e(d.catLabel ? d.catLabel(c) : c)}</b>${tipRow(col[o.si], o.s.name, fmt(o.v))}<div>${nf(o.v / totals[ci] * 100, 1)}% of the column</div>`;
        g += last ? bar(x, y1, bw, y0 - y1, col[o.si], tip) : `<rect x="${x}" y="${y1 + 2}" width="${bw}" height="${h}" fill="${col[o.si]}" data-tip="${e(tip)}"/>`;
        acc += val;
      });
      if (!d.pct) g += `<text x="${x + bw / 2}" y="${Y(totals[ci]) - 6}" text-anchor="middle" class="vt vb">${e(short(totals[ci]))}</text>`;
      g += `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" class="vt">${e(d.catLabel ? d.catLabel(c) : c)}</text>`;
    });
    return legend(d.series.map(s => s.name), col) + svg(W, H, g, d.label);
  }

  /* ---------- horizontal ranked bars: d = {rows:[{label,value}], fmt} */
  function hbar(d) {
    const rowH = 26, W = d.W || 700, L = 70, R = 90, T = 6, H = T + d.rows.length * rowH + 6, fmt = d.fmt || rs;
    const mx = Math.max(...d.rows.map(r => r.value)); let g = "";
    d.rows.forEach((r, i) => {
      const y = T + i * rowH, w = (W - L - R) * r.value / mx, fill = r.color || C[0];
      g += `<text x="${L - 8}" y="${y + 17}" text-anchor="end" class="vt vl">${e(r.label)}</text>`;
      if (w > 0) g += `<path d="M${L},${y + 5}H${L + w - 4}Q${L + w},${y + 5} ${L + w},${y + 9}V${y + 17}Q${L + w},${y + 21} ${L + w - 4},${y + 21}H${L}Z" fill="${fill}" data-tip="${e(`<b>${e(r.label)}</b><div>${fmt(r.value)}</div>`)}"/>`;
      g += `<text x="${L + w + 6}" y="${y + 17}" class="vt vb">${e(short(r.value))}</text>`;
    });
    return svg(W, H, g, d.label);
  }

  /* ---------- donut: d = {parts:[{name,value,color?}], centre, fmt} */
  function arc(cx, cy, r0, r1, a0, a1) {
    if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
    const la = a1 - a0 > Math.PI ? 1 : 0, p = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
    const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
    return `M${x0},${y0}A${r1},${r1} 0 ${la} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${la} 0 ${x3},${y3}Z`;
  }
  function donut(d) {
    const W = 260, H = 260, cx = 130, cy = 130, tot = d.parts.reduce((a, p) => a + p.value, 0), fmt = d.fmt || nf;
    let a = 0, g = "";
    d.parts.forEach((p, i) => { const b = a + p.value / tot * Math.PI * 2, color = p.color || C[i];
      g += `<path d="${arc(cx, cy, 70, 118, a, b)}" fill="${color}" stroke="#fff" stroke-width="2" data-tip="${e(`<b>${e(p.name)}</b><div>${fmt(p.value)} · ${nf(p.value / tot * 100, 1)}%</div>`)}"/>`; a = b; });
    g += `<text x="${cx}" y="${cy - 2}" text-anchor="middle" class="vc1">${e(d.centre || short(tot))}</text><text x="${cx}" y="${cy + 18}" text-anchor="middle" class="vt">${e(d.centreSub || "total")}</text>`;
    const list = `<div class="vlist">${d.parts.map((p, i) => `<div><i style="background:${p.color || C[i]}"></i><span>${e(p.name)}</span><b>${nf(p.value / tot * 100, 1)}%</b></div>`).join("")}</div>`;
    return `<div class="vrow">${svg(W, H, g, d.label)}${list}</div>`;
  }

  /* ---------- sunburst: d = {tree:[{name, children:[{name,value}]}], fmt} */
  function sunburst(d) {
    const W = 320, H = 320, cx = 160, cy = 160, fmt = d.fmt || rs;
    const tot = d.tree.reduce((a, p) => a + p.children.reduce((b, c) => b + c.value, 0), 0);
    let a = 0, g = "";
    d.tree.forEach((p, i) => {
      const pv = p.children.reduce((b, c) => b + c.value, 0), pa = a, pb = a + pv / tot * Math.PI * 2;
      g += `<path d="${arc(cx, cy, 44, 96, pa, pb)}" fill="${C[i]}" stroke="#fff" stroke-width="2" data-tip="${e(`<b>${e(p.name)}</b><div>${fmt(pv)} · ${nf(pv / tot * 100, 1)}% of all revenue</div>`)}"/>`;
      let ca = pa;
      p.children.forEach((c, j) => { const cb = ca + c.value / tot * Math.PI * 2, op = 1 - 0.5 * j / Math.max(1, p.children.length - 1);
        g += `<path d="${arc(cx, cy, 98, 150, ca, cb)}" fill="${C[i]}" fill-opacity="${op.toFixed(2)}" stroke="#fff" stroke-width="2" data-tip="${e(`<b>${e(p.name)} › ${e(c.name)}</b><div>${fmt(c.value)} · ${nf(c.value / pv * 100, 1)}% of ${e(p.name)} · ${nf(c.value / tot * 100, 1)}% of all</div>`)}"/>`; ca = cb; });
      a = pb;
    });
    g += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" class="vt vb">${e(d.centre || "All")}</text>`;
    const list = `<div class="vlist">${d.tree.map((p, i) => { const pv = p.children.reduce((b, c) => b + c.value, 0);
      return `<div><i style="background:${C[i]}"></i><span>${e(p.name)} <small>(inner ring)</small></span><b>${nf(pv / tot * 100, 1)}%</b></div>` +
        p.children.map((c, j) => `<div class="sub"><i style="background:${C[i]};opacity:${(1 - 0.5 * j / Math.max(1, p.children.length - 1)).toFixed(2)}"></i><span>${e(c.name)}</span><b>${nf(c.value / tot * 100, 1)}%</b></div>`).join(""); }).join("")}</div>`;
    return `<div class="vrow">${svg(W, H, g, d.label)}${list}</div>`;
  }

  /* ---------- scatter: d = {points:[{label,x,y}], xName, yName, xFmt, yFmt} */
  function scatter(d) {
    const W = d.W || 700, H = d.H || 300, L = 62, R = 16, T = 12, B = 44;
    const tx = ticks(Math.max(...d.points.map(p => p.x)), 5), ty = ticks(Math.max(...d.points.map(p => p.y)), 4);
    const X = v => L + (W - L - R) * v / tx[tx.length - 1], Y = v => T + (H - T - B) * (1 - v / ty[ty.length - 1]);
    let g = yAxis(ty, Y, L, W - R, short);
    tx.forEach(v => g += `<text x="${X(v)}" y="${H - 24}" text-anchor="middle" class="vt">${e(short(v))}</text>`);
    g += `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle" class="vt vb">${e(d.xName)} →</text>`;
    g += `<text x="14" y="${(T + H - B) / 2}" text-anchor="middle" class="vt vb" transform="rotate(-90 14 ${(T + H - B) / 2})">${e(d.yName)} →</text>`;
    d.points.forEach(p => g += `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="6" fill="${p.color || C[0]}" stroke="#fff" stroke-width="2" data-tip="${e(`<b>${e(p.label)}</b><div>${e(d.xName)}: ${nf(p.x)}</div><div>${e(d.yName)}: ${rs(p.y)}</div>`)}"/>`);
    return (d.legend ? legend(d.legend.names, d.legend.colors) : "") + svg(W, H, g, d.label);
  }

  /* ---------- waterfall: d = {steps:[{name, value, kind:'total'|'minus'}], fmt} */
  function waterfall(d) {
    const W = d.W || 700, H = d.H || 270, L = 58, R = 10, T = 22, B = 28, fmt = d.fmt || nf;
    const top = ticks(Math.max(...d.steps.map(s => s.value)), 4), mx = top[top.length - 1];
    const Y = v => T + (H - T - B) * (1 - v / mx), band = (W - L - R) / d.steps.length, bw = Math.min(band * 0.55, 110);
    let g = yAxis(top, Y, L, W - R, short), run = 0, prevX = null;
    d.steps.forEach((s, i) => {
      const x = L + band * i + (band - bw) / 2; let y0, y1, fill;
      if (s.kind === "total") { y0 = 0; y1 = s.value; run = s.value; fill = C[0]; }
      else { y1 = run; y0 = run - s.value; run = y0; fill = C[1]; }
      const tip = `<b>${e(s.name)}</b><div>${s.kind === "minus" ? "−" : ""}${fmt(s.value)}</div>`;
      g += s.kind === "total" ? bar(x, Y(y1), bw, Y(y0) - Y(y1), fill, tip) : `<rect x="${x}" y="${Y(y1)}" width="${bw}" height="${Math.max(2, Y(y0) - Y(y1))}" fill="${fill}" data-tip="${e(tip)}"/>`;
      if (prevX !== null) g += `<line x1="${prevX}" x2="${x}" y1="${Y(s.kind === "total" ? s.value : y1)}" y2="${Y(s.kind === "total" ? s.value : y1)}" class="vconn"/>`;
      prevX = x + bw;
      g += `<text x="${x + bw / 2}" y="${Y(Math.max(y0, y1)) - 6}" text-anchor="middle" class="vt vb">${s.kind === "minus" ? "−" : ""}${e(nf(s.value))}</text>`;
      g += `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" class="vt">${e(s.name)}</text>`;
    });
    return legend(["Total", "Taken away"], [C[0], C[1]]) + svg(W, H, g, d.label);
  }

  /* ---------- heatmap: d = {rows:[{name, group, values:[]}], cols:[], colTick(c,i)->label|null} */
  function heatmap(d) {
    const cw = 6.6, ch = 7, L = 64, T = 18, gap = 6, ncol = d.cols.length;
    const groups = [...new Set(d.rows.map(r => r.group))];
    const H = T + d.rows.length * ch + (groups.length - 1) * gap + 8, W = L + ncol * cw + 10;
    const mx = Math.max(...d.rows.flatMap(r => r.values));
    const color = v => v === 0 ? "#fbe9e7" : SEQ[Math.min(SEQ.length - 1, Math.floor(v / mx * SEQ.length))];
    let g = "", y = T, gi = -1, prev = null;
    d.cols.forEach((c, i) => { const lb = d.colTick ? d.colTick(c, i) : null; if (lb) g += `<text x="${L + i * cw}" y="${T - 6}" class="vt">${e(lb)}</text>`; });
    d.rows.forEach(r => {
      if (r.group !== prev) { if (prev !== null) y += gap; gi++; prev = r.group;
        const n = d.rows.filter(x => x.group === r.group).length;
        g += `<text x="${L - 8}" y="${y + n * ch / 2 + 4}" text-anchor="end" class="vt vb">${e(r.group)}</text>`; }
      r.values.forEach((v, i) => g += `<rect x="${L + i * cw}" y="${y}" width="${cw - 1}" height="${ch - 1}" fill="${color(v)}" data-tip="${e(`<b>${e(r.name)} · ${e(d.cols[i])}</b><div>${v} sales${v === 0 ? " (none!)" : ""}</div>`)}"/>`);
      y += ch;
    });
    const key = `<div class="vlegend"><span><i style="background:#fbe9e7"></i>0 sales</span>${SEQ.map((c, i) => `<span><i style="background:${c}"></i>${i === 0 ? "few" : i === SEQ.length - 1 ? "many" : ""}</span>`).join("")}</div>`;
    return key + svg(W, H, g, d.label);
  }

  /* ---------- KPI card: d = {value, label, delta, deltaText, sub} */
  function kpi(d) {
    const up = d.delta >= 0;
    return `<div class="kpis">${d.cards.map(c => `<div class="kpi"><div class="kl">${e(c.label)}</div><div class="kv">${e(c.value)}</div>
      ${c.delta != null ? `<div class="kd ${c.delta >= 0 ? "up" : "down"}">${c.delta >= 0 ? "▲" : "▼"} ${nf(Math.abs(c.delta), 2)}% <span>${e(c.deltaText || "")}</span></div>` : `<div class="kd"><span>${e(c.sub || "")}</span></div>`}</div>`).join("")}</div>`;
  }

  window.VIZ = { line, grouped, stacked, hbar, donut, sunburst, scatter, waterfall, heatmap, kpi, C, BLANK, short, nf, rs };

  // one shared tooltip for every chart
  const tip = document.createElement("div"); tip.className = "vtip"; document.addEventListener("DOMContentLoaded", () => document.body.appendChild(tip));
  document.addEventListener("mouseover", ev => { const t = ev.target.closest && ev.target.closest("[data-tip]"); if (!t) { tip.style.display = "none"; return; } tip.innerHTML = t.getAttribute("data-tip"); tip.style.display = "block"; });
  document.addEventListener("mousemove", ev => { if (tip.style.display !== "block") return;
    const x = Math.min(ev.clientX + 14, window.innerWidth - tip.offsetWidth - 8), y = ev.clientY + 16 + tip.offsetHeight > window.innerHeight ? ev.clientY - tip.offsetHeight - 10 : ev.clientY + 16;
    tip.style.left = x + "px"; tip.style.top = y + "px"; });
})();
