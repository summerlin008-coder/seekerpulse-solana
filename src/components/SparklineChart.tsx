import Svg, { Line, Path, Polyline } from 'react-native-svg';
import { COLORS } from '../theme/tokens';

type Props = {
  data?: number[] | null;
  width?: number;
  height?: number;
  color?: string;
  showFill?: boolean;
  showGridLines?: boolean;
};

export function SparklineChart({
  data,
  width = 84,
  height = 32,
  color = COLORS.accent,
  showFill = false,
  showGridLines = false,
}: Props) {
  const w = Number.isFinite(width) ? Math.max(1, width) : 84;
  const h = Number.isFinite(height) ? Math.max(1, height) : 32;
  const values = data?.filter(Number.isFinite) ?? [];
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  const pad = Math.min(2, h / 2);
  const range = max - min;
  const points = values.map((v, i) => {
    const t =
      min === max
        ? 0.5
        : Number.isFinite(range)
          ? (max - v) / range
          : (max / 2 - v / 2) / (max / 2 - min / 2);
    return `${values.length === 1 ? w / 2 : (i / (values.length - 1)) * w},${pad + t * (h - 2 * pad)}`;
  });
  return (
    <Svg
      width={w}
      height={h}
      accessibilityLabel={values.length ? 'Price history' : 'Price history unavailable'}
    >
      {showGridLines &&
        [pad, h - pad].map((y, i) => (
          <Line key={i} x1={0} x2={w} y1={y} y2={y} stroke={COLORS.border} />
        ))}
      {showFill && points.length > 1 && (
        <Path d={`M${points.join(' L')} L${w},${h} L0,${h} Z`} fill={color} fillOpacity={0.12} />
      )}
      {points.length > 1 && (
        <Polyline
          points={points.join(' ')}
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      )}
      {points.length === 1 && (
        <Line
          x1={w / 2 - 0.5}
          x2={w / 2 + 0.5}
          y1={h / 2}
          y2={h / 2}
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
        />
      )}
    </Svg>
  );
}

export default SparklineChart;
