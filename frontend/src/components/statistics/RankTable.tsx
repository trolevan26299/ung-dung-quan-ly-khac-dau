import React from 'react';
import { formatCurrency } from '../../lib/utils';

export interface RankRow {
    key: string;
    name: string;
    sub?: string;
    count: number; // số đơn / số lượng bán
    amount: number;
}

interface Props {
    rows: RankRow[];
    countLabel: string;
    emptyText: string;
}

// Bảng xếp hạng gọn: thanh tỷ trọng so với hạng 1 (một màu, chỉ thể hiện độ lớn)
export const RankTable: React.FC<Props> = ({ rows, countLabel, emptyText }) => {
    if (!rows.length) return <p className="py-8 text-center text-sm text-gray-400">{emptyText}</p>;
    const max = Math.max(...rows.map(r => r.amount), 1);
    const total = rows.reduce((s, r) => s + r.amount, 0);

    return (
        <div className="overflow-auto">
            <table className="data-table">
                <thead>
                    <tr>
                        <th className="w-8 text-center">#</th>
                        <th className="text-left">Tên</th>
                        <th className="text-right">{countLabel}</th>
                        <th className="text-right">Doanh thu</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                    {rows.map((r, i) => (
                        <tr key={r.key}>
                            <td className="text-center">
                                <span
                                    className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${
                                        i < 3 ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600'
                                    }`}
                                >
                                    {i + 1}
                                </span>
                            </td>
                            <td className="max-w-[180px]">
                                <div className="truncate font-medium text-gray-900" title={r.name}>
                                    {r.name}
                                </div>
                                <div className="mt-1 h-1.5 w-full rounded-full bg-gray-100">
                                    <div className="h-1.5 rounded-full bg-blue-500" style={{ width: `${(r.amount / max) * 100}%` }} />
                                </div>
                                {r.sub && <div className="mt-0.5 truncate text-[11px] text-gray-400">{r.sub}</div>}
                            </td>
                            <td className="text-right tabular-nums text-gray-600">{r.count.toLocaleString('vi-VN')}</td>
                            <td className="whitespace-nowrap text-right tabular-nums">
                                <div className="font-semibold text-gray-900">{formatCurrency(r.amount)}</div>
                                <div className="text-[11px] text-gray-400">{total ? `${((r.amount / total) * 100).toFixed(1)}%` : ''}</div>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};
