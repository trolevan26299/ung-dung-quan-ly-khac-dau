import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatCurrency } from '../../lib/utils';

export interface MonthlyPoint {
    month: string;
    revenue: number;
    profit: number;
    orders?: number;
}

// Màu theo vai trò (đã kiểm tra mù màu): doanh thu = xanh dương, lợi nhuận = xanh ngọc
export const SERIES_COLORS = { revenue: '#2a78d6', profit: '#1baf7a' };

const HEIGHT = 260;
const PAD = { top: 16, right: 8, bottom: 28, left: 52 };

// Số tiền rút gọn cho trục / nhãn: 1,2 tỷ · 350 tr
export const formatShortMoney = (v: number) => {
    const abs = Math.abs(v);
    if (abs >= 1e9) return `${(v / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ`;
    if (abs >= 1e6) return `${Math.round(v / 1e6).toLocaleString('vi-VN')} tr`;
    if (abs >= 1e3) return `${Math.round(v / 1e3).toLocaleString('vi-VN')} k`;
    return `${v}`;
};

// Mốc trục tròn (1, 2, 5 × 10ⁿ)
const niceMax = (max: number) => {
    if (max <= 0) return 1;
    const step = max / 4;
    const pow = Math.pow(10, Math.floor(Math.log10(step)));
    const unit = [1, 2, 2.5, 5, 10].find(m => m * pow >= step)! * pow;
    return unit * 4;
};

// Cột bo 4px ở đầu dữ liệu (đỉnh), đáy phẳng trên trục
const barPath = (x: number, y: number, w: number, h: number) => {
    if (h <= 0) return '';
    const r = Math.min(4, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

const useWidth = <T extends HTMLElement>() => {
    const ref = useRef<T>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        if (!ref.current) return;
        const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);
    return [ref, width] as const;
};

interface Props {
    data: MonthlyPoint[];
    view: 'chart' | 'table';
}

export const MonthlyRevenueChart: React.FC<Props> = ({ data, view }) => {
    const [ref, width] = useWidth<HTMLDivElement>();
    const [hover, setHover] = useState<number | null>(null);
    const currentMonth = new Date().getMonth(); // tô đậm đến tháng hiện tại

    const max = useMemo(() => niceMax(Math.max(0, ...data.map(d => Math.max(d.revenue, d.profit)))), [data]);

    if (view === 'table') {
        const total = data.reduce(
            (acc, d) => ({ revenue: acc.revenue + d.revenue, profit: acc.profit + d.profit, orders: acc.orders + (d.orders || 0) }),
            { revenue: 0, profit: 0, orders: 0 }
        );
        return (
            <div className="overflow-auto max-h-[300px] rounded-lg border border-gray-100">
                <table className="data-table">
                    <thead className="sticky top-0 z-10">
                        <tr>
                            <th className="text-left">Tháng</th>
                            <th className="text-right">Số đơn</th>
                            <th className="text-right">Doanh thu</th>
                            <th className="text-right">Lợi nhuận</th>
                            <th className="text-right">Biên LN</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                        {data.map(d => (
                            <tr key={d.month}>
                                <td>{d.month}</td>
                                <td className="text-right tabular-nums">{(d.orders || 0).toLocaleString('vi-VN')}</td>
                                <td className="text-right tabular-nums">{formatCurrency(d.revenue)}</td>
                                <td className="text-right tabular-nums">{formatCurrency(d.profit)}</td>
                                <td className="text-right tabular-nums text-gray-500">
                                    {d.revenue ? `${((d.profit / d.revenue) * 100).toFixed(1)}%` : '—'}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td>Cả năm</td>
                            <td className="text-right tabular-nums">{total.orders.toLocaleString('vi-VN')}</td>
                            <td className="text-right tabular-nums">{formatCurrency(total.revenue)}</td>
                            <td className="text-right tabular-nums">{formatCurrency(total.profit)}</td>
                            <td className="text-right tabular-nums">
                                {total.revenue ? `${((total.profit / total.revenue) * 100).toFixed(1)}%` : '—'}
                            </td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        );
    }

    const innerW = Math.max(0, width - PAD.left - PAD.right);
    const innerH = HEIGHT - PAD.top - PAD.bottom;
    const band = data.length ? innerW / data.length : 0;
    const barW = Math.max(3, Math.min(18, (band - 10) / 2));
    const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(t => t * max);
    const peak = data.reduce((best, d, i) => (d.revenue > (data[best]?.revenue ?? -1) ? i : best), 0);
    const hovered = hover !== null ? data[hover] : null;

    return (
        <div ref={ref} className="relative w-full" onMouseLeave={() => setHover(null)}>
            {width > 0 && (
                <svg width={width} height={HEIGHT} role="img" aria-label="Doanh thu và lợi nhuận theo tháng">
                    {/* Lưới + trục: nhạt để nhường chỗ cho dữ liệu */}
                    {ticks.map(t => (
                        <g key={t}>
                            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="#eef0f3" />
                            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="#6b7280">
                                {formatShortMoney(t)}
                            </text>
                        </g>
                    ))}
                    {data.map((d, i) => {
                        const cx = PAD.left + band * i + band / 2;
                        const future = i > currentMonth && d.revenue === 0;
                        const dim = hover !== null && hover !== i;
                        return (
                            <g key={d.month} opacity={dim ? 0.45 : 1}>
                                {hover === i && (
                                    <rect x={PAD.left + band * i} y={PAD.top} width={band} height={innerH} fill="#f3f4f6" rx={4} />
                                )}
                                <path
                                    d={barPath(cx - barW - 1, y(d.revenue), barW, PAD.top + innerH - y(d.revenue))}
                                    fill={SERIES_COLORS.revenue}
                                />
                                {/* khe 2px giữa 2 cột */}
                                <path
                                    d={barPath(cx + 1, y(d.profit), barW, PAD.top + innerH - y(d.profit))}
                                    fill={SERIES_COLORS.profit}
                                />
                                <text
                                    x={cx}
                                    y={HEIGHT - 8}
                                    textAnchor="middle"
                                    fontSize={11}
                                    fill={future ? '#c0c4cc' : '#4b5563'}
                                    fontWeight={i === currentMonth ? 600 : 400}
                                >
                                    {`T${i + 1}`}
                                </text>
                                {/* Nhãn trực tiếp chỉ cho tháng cao nhất */}
                                {i === peak && d.revenue > 0 && hover === null && (
                                    <text x={cx - 1 - barW / 2} y={y(d.revenue) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#1f2937">
                                        {formatShortMoney(d.revenue)}
                                    </text>
                                )}
                                {/* Vùng rê chuột lớn hơn cột */}
                                <rect
                                    x={PAD.left + band * i}
                                    y={PAD.top}
                                    width={band}
                                    height={innerH + PAD.bottom}
                                    fill="transparent"
                                    onMouseEnter={() => setHover(i)}
                                />
                            </g>
                        );
                    })}
                    <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} stroke="#d1d5db" />
                </svg>
            )}
            {hovered && hover !== null && (
                <div
                    className="pointer-events-none absolute top-2 z-10 w-64 rounded-lg border border-gray-200 bg-white/95 p-2.5 text-xs shadow-lg"
                    style={{
                        left: Math.min(
                            Math.max(0, PAD.left + band * hover + band / 2 - 128),
                            Math.max(0, width - 256)
                        ),
                    }}
                >
                    <div className="mb-1.5 font-semibold text-gray-900">{hovered.month}</div>
                    <Row color={SERIES_COLORS.revenue} label="Doanh thu" value={formatCurrency(hovered.revenue)} />
                    <Row color={SERIES_COLORS.profit} label="Lợi nhuận" value={formatCurrency(hovered.profit)} />
                    <div className="mt-1.5 flex justify-between border-t border-gray-100 pt-1.5 text-gray-500">
                        <span>{(hovered.orders || 0).toLocaleString('vi-VN')} đơn</span>
                        <span>
                            Biên LN {hovered.revenue ? `${((hovered.profit / hovered.revenue) * 100).toFixed(1)}%` : '—'}
                        </span>
                    </div>
                </div>
            )}
        </div>
    );
};

const Row: React.FC<{ color: string; label: string; value: string }> = ({ color, label, value }) => (
    <div className="flex items-center justify-between gap-2 py-0.5">
        <span className="flex items-center gap-1.5 whitespace-nowrap text-gray-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
            {label}
        </span>
        <span className="whitespace-nowrap font-medium tabular-nums text-gray-900">{value}</span>
    </div>
);
