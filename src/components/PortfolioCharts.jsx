import { useEffect, useRef, useState } from "react";
import { getTicks } from "../lib/portfolioCharts";
import { formatCompact, formatMoney, formatPercent } from "../lib/portfolioFormat";

const top = 12;
const bottom = 28;
const left = 48;

// Ao lado de uma lista comprida, o gráfico cresce para não sobrar vazio embaixo.
const getHeight = (width, isTall = false) => (isTall && width > 520 ? 430 : 260);

/** Largura real do gráfico, para o texto não encolher no celular. */
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(entry.contentRect.width, 220)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function Legend({ series, isLine = false, average = null }) {
  return <ul className={isLine ? "chart-key is-line" : "chart-key"}>{series.map(({ key, label, color, note }) => (
    <li key={key}><i aria-hidden="true" style={{ background: color }} />{label}{note && <b>{note}</b>}</li>
  ))}{average && <li><i aria-hidden="true" className="is-average" />{average.label}<b>{formatMoney(average.value)}</b></li>}</ul>;
}

/** O valor lido na tela pode ser diferente da altura desenhada, como no valor aplicado de um mês com perda. */
const readValue = (item, index) => (item.shown ?? item.values)[index];

function ChartTable({ caption, labels, series, format }) {
  return <details className="chart-table">
    <summary>Ver em tabela</summary>
    <div className="portfolio-table-scroll"><table aria-label={caption}>
      <thead><tr><th scope="col">Período</th>{series.map((item) => <th key={item.key} scope="col">{item.label}</th>)}</tr></thead>
      <tbody>{labels.map((label, index) => <tr key={label}><th scope="row">{label}</th>{series.map((item) => (
        <td key={item.key}>{readValue(item, index) == null ? "—" : format(readValue(item, index))}</td>
      ))}</tr>).reverse()}</tbody>
    </table></div>
  </details>;
}

/** Moldura comum: eixo, seleção por mouse, toque ou setas e o quadro com os valores do ponto. */
function Chart({ caption, labels, series, ticks, formatTick, format, getX, width, height, svgRef, children, renderExtra }) {
  const [active, setActive] = useState(null);
  const plotWidth = width - left - 8;
  const y = (value) => top + (ticks.at(-1) - value) / (ticks.at(-1) - ticks[0]) * (height - top - bottom);
  const current = active !== null && active < labels.length ? active : null;
  const step = Math.max(1, Math.ceil(labels.length * 46 / plotWidth));

  function pick(event) {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left;
    let nearest = 0;
    labels.forEach((_, index) => { if (Math.abs(getX(index) - position) < Math.abs(getX(nearest) - position)) nearest = index; });
    setActive(nearest);
  }

  function move(event) {
    const change = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!change) return;
    event.preventDefault();
    setActive(Math.min(Math.max((current ?? labels.length - 1) + change, 0), labels.length - 1));
  }

  return <>
    <div className="chart-box" ref={svgRef}>
      <svg
        aria-label={`${caption}. Use as setas para ver cada período.`} className="portfolio-chart" height={height} role="group" tabIndex={0} width={width}
        onBlur={() => setActive(null)} onFocus={() => setActive((value) => value ?? labels.length - 1)} onKeyDown={move}
        onPointerDown={pick} onPointerMove={pick} onPointerLeave={(event) => event.pointerType === "mouse" && setActive(null)}
      >
        {ticks.map((tick) => <g key={tick}>
          <line className={tick === 0 ? "is-zero" : ""} x1={left} x2={width - 8} y1={y(tick)} y2={y(tick)} />
          <text textAnchor="end" x={left - 8} y={y(tick) + 4}>{formatTick(tick)}</text>
        </g>)}
        {labels.map((label, index) => (labels.length - 1 - index) % step === 0 && (
          <text key={label} textAnchor="middle" x={getX(index)} y={height - 8}>{label}</text>
        ))}
        {children({ active: current, y })}
      </svg>
      {current !== null && <div className="chart-tooltip" role="status" style={{ left: Math.min(Math.max(getX(current), 100), width - 100) }}>
        <strong>{labels[current]}</strong>
        {series.map((item) => readValue(item, current) != null && <span key={item.key}><i aria-hidden="true" style={{ background: item.color }} />{item.label}<b>{format(readValue(item, current))}</b></span>)}
        {renderExtra?.(current)}
      </div>}
    </div>
    <ChartTable caption={caption} format={format} labels={labels} series={series} />
  </>;
}

/** Colunas empilhadas ou lado a lado. `average` desenha uma linha de referência. */
export function ColumnChart({ caption, labels, series, isGrouped = false, isTall = false, average = null, renderExtra }) {
  const [svgRef, width] = useWidth();
  const height = getHeight(width, isTall);
  const totals = labels.map((_, index) => series.reduce((total, item) => (
    isGrouped ? Math.max(total, item.values[index] ?? 0) : total + (item.values[index] ?? 0)
  ), 0));
  const ticks = getTicks(0, Math.max(...totals, average?.value ?? 0, 1));
  const band = (width - left - 8) / labels.length;
  const getX = (index) => left + band * (index + 0.5);
  const slot = Math.min(band * 0.66, 42);

  return <div className="chart-block">
    <Legend average={average} series={series} />
    <Chart caption={caption} format={formatMoney} formatTick={formatCompact} getX={getX} height={height} labels={labels} renderExtra={renderExtra} series={series} svgRef={svgRef} ticks={ticks} width={width}>
      {({ active, y }) => <>
        {labels.map((label, index) => {
          let base = 0;
          const visible = series.filter((item) => item.values[index] > 0);
          return <g key={label} opacity={active === null || active === index ? 1 : 0.55}>{visible.map((item, order) => {
            const value = item.values[index];
            const start = isGrouped ? 0 : base;
            base += value;
            const barWidth = isGrouped ? (slot - 2 * (visible.length - 1)) / visible.length : slot;
            const x = isGrouped ? getX(index) - slot / 2 + order * (barWidth + 2) : getX(index) - slot / 2;
            const isTop = isGrouped || order === visible.length - 1;
            const barTop = y(start + value);
            const size = Math.max(y(start) - barTop - (start > 0 ? 2 : 0), 0.5);
            const radius = isTop ? Math.min(4, size, barWidth / 2) : 0;
            return <path d={`M${x} ${barTop + size}V${barTop + radius}q0 ${-radius} ${radius} ${-radius}H${x + barWidth - radius}q${radius} 0 ${radius} ${radius}V${barTop + size}Z`} fill={item.color} key={item.key} />;
          })}</g>;
        })}
        {average?.value > 0 && <line className="chart-average" x1={left} x2={width - 8} y1={y(average.value)} y2={y(average.value)} />}
      </>}
    </Chart>
  </div>;
}

export function LineChart({ caption, labels, series }) {
  const [svgRef, width] = useWidth();
  const height = getHeight(width);
  const values = series.flatMap((item) => item.values).filter(Number.isFinite);
  const ticks = getTicks(Math.min(0, ...values), Math.max(0.005, ...values));
  const getX = (index) => left + 14 + index / Math.max(labels.length - 1, 1) * (width - left - 36);

  return <div className="chart-block">
    <Legend isLine series={series.map((item) => ({ ...item, note: formatPercent(item.values.findLast(Number.isFinite)) }))} />
    <Chart caption={caption} format={formatPercent} formatTick={(tick) => `${Number((tick * 100).toFixed(1)).toLocaleString("pt-BR")}%`} getX={getX} height={height} labels={labels} series={series} svgRef={svgRef} ticks={ticks} width={width}>
      {({ active, y }) => <>
        {active !== null && <line className="chart-crosshair" x1={getX(active)} x2={getX(active)} y1={top} y2={height - bottom} />}
        {[...series].reverse().map((item) => {
          const points = item.values.flatMap((value, index) => (value == null ? [] : [[getX(index), y(value)]]));
          const marked = active !== null && item.values[active] != null ? [getX(active), y(item.values[active])] : points.at(-1);
          return <g key={item.key}>
            <polyline points={points.map((point) => point.join(",")).join(" ")} stroke={item.color} strokeWidth={item.key === "portfolio" ? 3 : 2} />
            {marked && <circle cx={marked[0]} cy={marked[1]} fill={item.color} r="4.5" />}
          </g>;
        })}
      </>}
    </Chart>
  </div>;
}

/** Rosca com o total no centro. A lista ao lado tem todos os valores. */
export function DonutChart({ slices, total, totalLabel = "Total", children }) {
  const [active, setActive] = useState(null);
  const sum = slices.reduce((amount, slice) => amount + slice.value, 0);
  const selected = slices.find((slice) => slice.key === active);
  const arcs = slices.map((slice, index) => ({
    ...slice, size: slice.value / sum * 100,
    start: slices.slice(0, index).reduce((amount, item) => amount + item.value, 0) / sum * 100,
  }));

  return <div className="donut-layout">
    <div className="donut">
      <svg aria-hidden="true" viewBox="0 0 200 200">{arcs.map((arc) => (
        <circle
          cx="100" cy="100" key={arc.key} opacity={active === null || active === arc.key ? 1 : 0.4} pathLength="100" r="78" stroke={arc.color}
          onPointerEnter={() => setActive(arc.key)} onPointerLeave={() => setActive(null)}
          strokeDasharray={`${Math.max(arc.size - (arcs.length > 1 ? 0.6 : 0), 0.3)} 100`} strokeDashoffset={-arc.start}
        />
      ))}</svg>
      <div><span>{selected?.label ?? totalLabel}</span><strong>{formatMoney(selected?.value ?? total)}</strong>{selected && <small>{formatPercent(selected.value / sum)}</small>}</div>
    </div>
    {children ?? <ul className="donut-list">{slices.map((slice) => (
      <li key={slice.key} onPointerEnter={() => setActive(slice.key)} onPointerLeave={() => setActive(null)}>
        <i aria-hidden="true" style={{ background: slice.color }} /><span>{slice.label}</span><b>{formatPercent(slice.value / sum)}</b><small>{formatMoney(slice.value)}</small>
      </li>
    ))}</ul>}
  </div>;
}
