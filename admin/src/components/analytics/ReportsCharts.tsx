import type { CSSProperties, ReactNode } from 'react';
import type { TimePoint } from '../../lib/reports';

interface ChartProps {
  title: string;
  emptyMessage?: string;
}

interface LineChartProps extends ChartProps {
  points: TimePoint[];
  valueLabel: (value: number) => string;
  labelLabel?: (key: string) => string;
}

interface BarItem {
  label: string;
  value: number;
  valueLabel?: string;
}

interface BarChartProps extends ChartProps {
  items: BarItem[];
  color?: string;
}

interface DonutChartProps extends ChartProps {
  items: BarItem[];
  totalLabel?: string;
}

type DonutSegment = BarItem & { color: string; start: number; share: number };

const WIDTH = 640;
const HEIGHT = 220;
const PADDING = { top: 16, right: 16, bottom: 32, left: 16 };

function ChartFrame({
  title,
  children,
  emptyMessage,
  isEmpty,
}: ChartProps & { children: ReactNode; isEmpty: boolean }) {
  return (
    <div className="report-chart">
      <h3 className="report-chart__title">{title}</h3>
      {isEmpty ? (
        <p className="report-chart__empty">{emptyMessage ?? 'No data for this period.'}</p>
      ) : (
        children
      )}
    </div>
  );
}

export function LineChart({
  title,
  points,
  valueLabel,
  labelLabel = (key) => key,
  emptyMessage,
}: LineChartProps) {
  const values = points.map((point) => point.value);
  const max = Math.max(1, ...values);
  const innerWidth = WIDTH - PADDING.left - PADDING.right;
  const innerHeight = HEIGHT - PADDING.top - PADDING.bottom;
  const xFor = (index: number) =>
    PADDING.left +
    (points.length === 1 ? innerWidth / 2 : (index / (points.length - 1)) * innerWidth);
  const yFor = (value: number) => PADDING.top + innerHeight - (value / max) * innerHeight;
  const path = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${xFor(index)},${yFor(point.value)}`)
    .join(' ');
  const area =
    points.length > 0
      ? `${path} L${xFor(points.length - 1)},${PADDING.top + innerHeight} L${xFor(0)},${PADDING.top + innerHeight} Z`
      : '';
  const labelStep = Math.max(1, Math.ceil(points.length / 6));

  return (
    <ChartFrame title={title} emptyMessage={emptyMessage} isEmpty={points.length === 0}>
      <svg
        className="report-chart__svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={title}
      >
        <title>{title}</title>
        <line
          className="report-chart__axis"
          x1={PADDING.left}
          x2={WIDTH - PADDING.right}
          y1={PADDING.top + innerHeight}
          y2={PADDING.top + innerHeight}
        />
        <path className="report-chart__area" d={area} />
        <path className="report-chart__line" d={path} />
        {points.map((point, index) =>
          index % labelStep === 0 || index === points.length - 1 ? (
            <text
              className="report-chart__x-label"
              key={point.key}
              x={xFor(index)}
              y={HEIGHT - 8}
              textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
            >
              {labelLabel(point.key)}
            </text>
          ) : null,
        )}
        {points.length <= 31
          ? points.map((point, index) => (
              <circle
                className="report-chart__dot"
                key={`${point.key}-dot`}
                cx={xFor(index)}
                cy={yFor(point.value)}
                r={3.5}
              >
                <title>{`${labelLabel(point.key)}: ${valueLabel(point.value)}`}</title>
              </circle>
            ))
          : null}
      </svg>
      <p className="report-chart__summary">
        Peak: {valueLabel(max)} · Latest:{' '}
        {points.length > 0 ? valueLabel(points[points.length - 1]!.value) : '—'}
      </p>
    </ChartFrame>
  );
}

export function BarChart({ title, items, color, emptyMessage }: BarChartProps) {
  const visible = items.slice(0, 8);
  const max = Math.max(1, ...visible.map((item) => item.value));
  const barWidth =
    visible.length > 0 ? Math.min(64, innerWidth(visible.length) / visible.length - 12) : 0;

  return (
    <ChartFrame title={title} emptyMessage={emptyMessage} isEmpty={visible.length === 0}>
      <svg
        className="report-chart__svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={title}
      >
        <title>{title}</title>
        <line
          className="report-chart__axis"
          x1={PADDING.left}
          x2={WIDTH - PADDING.right}
          y1={HEIGHT - PADDING.bottom}
          y2={HEIGHT - PADDING.bottom}
        />
        {visible.map((item, index) => {
          const slot = innerWidth(visible.length) / visible.length;
          const x = PADDING.left + index * slot + (slot - barWidth) / 2;
          const height = (item.value / max) * (HEIGHT - PADDING.top - PADDING.bottom);
          return (
            <g key={`${item.label}-${index}`}>
              <rect
                className="report-chart__bar"
                style={color ? { fill: color } : undefined}
                x={x}
                y={HEIGHT - PADDING.bottom - height}
                width={barWidth}
                height={height}
                rx={4}
              >
                <title>{`${item.label}: ${item.valueLabel ?? item.value}`}</title>
              </rect>
              <text
                className="report-chart__x-label"
                x={x + barWidth / 2}
                y={HEIGHT - 8}
                textAnchor="middle"
              >
                {item.label.length > 10 ? `${item.label.slice(0, 9)}…` : item.label}
              </text>
            </g>
          );
        })}
      </svg>
    </ChartFrame>
  );
}

export function DonutChart({ title, items, totalLabel, emptyMessage }: DonutChartProps) {
  const total = items.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  const palette = [
    'var(--brand-500)',
    'var(--success)',
    'var(--warning)',
    'var(--danger)',
    'var(--brand-400)',
  ];
  const { segments } = items.slice(0, 5).reduce<{ offset: number; segments: DonutSegment[] }>(
    (result, item, index) => {
      const share = total > 0 ? (Math.max(0, item.value) / total) * 100 : 0;
      return {
        offset: result.offset + share,
        segments: [
          ...result.segments,
          {
            ...item,
            color: palette[index % palette.length],
            start: result.offset,
            share,
          },
        ],
      };
    },
    { offset: 0, segments: [] },
  );
  const background = segments
    .map((segment) => `${segment.color} ${segment.start}% ${segment.start + segment.share}%`)
    .join(', ');
  const style: CSSProperties = {
    background: total > 0 ? `conic-gradient(${background})` : 'var(--surface-3)',
  };

  return (
    <ChartFrame title={title} emptyMessage={emptyMessage} isEmpty={total === 0}>
      <div className="report-donut">
        <div className="report-donut__ring" style={style} role="img" aria-label={title}>
          <div className="report-donut__center">
            <strong>{total.toLocaleString('en-IN')}</strong>
            <span>{totalLabel ?? 'Total'}</span>
          </div>
        </div>
        <ul className="report-donut__legend">
          {segments.map((segment) => (
            <li key={segment.label}>
              <span className="report-donut__swatch" style={{ backgroundColor: segment.color }} />
              <span>{segment.label}</span>
              <strong>{segment.valueLabel ?? segment.value}</strong>
            </li>
          ))}
        </ul>
      </div>
    </ChartFrame>
  );
}

function innerWidth(count: number): number {
  return count > 0 ? WIDTH - PADDING.left - PADDING.right : 0;
}
