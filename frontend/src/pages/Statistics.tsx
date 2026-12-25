import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
    BarChart3,
    Download,
    RefreshCw,
    TrendingUp,
    Wallet,
    ShoppingCart,
    CheckCircle2,
    Clock,
    AlertTriangle,
    Users,
    UserCheck,
    Package,
    ArrowRight,
    Table2,
    BarChartBig,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';
import { statisticsApi } from '../services/api';
import type { Statistics as StatisticsType } from '../types';
import { formatCurrency, formatTableDate } from '../lib/utils';
import { useToast } from '../contexts/ToastContext';
import { PeriodFilter } from '../components/statistics/PeriodFilter';
import { MonthlyRevenueChart, SERIES_COLORS } from '../components/statistics/MonthlyRevenueChart';
import { RankTable, RankRow } from '../components/statistics/RankTable';

// Màu trạng thái thanh toán (cố định, luôn đi kèm icon + nhãn)
const STATUS = {
    good: '#0ca30c',
    warning: '#fab219',
    critical: '#d03b3b',
};
const COST_COLOR = '#9ca3af';

const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '0%');

const formatDateForAPI = (date: Date): string =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const vnNow = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));

export const Statistics: React.FC = () => {
    const toast = useToast();
    const [statistics, setStatistics] = useState<StatisticsType | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [chartView, setChartView] = useState<'chart' | 'table'>('chart');
    const [partnerTab, setPartnerTab] = useState<'customers' | 'agents'>('customers');
    const [startDate, setStartDate] = useState(() => {
        const now = vnNow();
        return formatDateForAPI(new Date(now.getFullYear(), now.getMonth(), 1));
    });
    const [endDate, setEndDate] = useState(() => formatDateForAPI(vnNow()));

    const fetchStatistics = useCallback(async () => {
        setIsLoading(true);
        setError(null);
        try {
            setStatistics(await statisticsApi.getOverview({ startDate, endDate }));
        } catch (err: any) {
            // Không có phản hồi = quá thời gian chờ hoặc mất kết nối
            const noResponse = err.code === 'ECONNABORTED' || !err.response;
            setError(
                err.response?.data?.message ||
                    (noResponse ? 'Máy chủ phản hồi quá lâu hoặc mất kết nối, vui lòng thử lại.' : 'Lỗi khi tải thống kê')
            );
        } finally {
            setIsLoading(false);
        }
    }, [startDate, endDate]);

    useEffect(() => {
        fetchStatistics();
    }, [fetchStatistics]);

    const s = statistics;
    const revenue = s?.totalRevenue || 0;
    const completed = s?.completedRevenue || 0;
    const cod = s?.codRevenue || 0;
    const debt = s?.totalDebt || 0;
    const profit = s?.totalProfit || 0;
    const cost = s?.totalCost || 0;
    const other = Math.max(0, revenue - cost - profit); // VAT, phí vận chuyển...

    const customerRows: RankRow[] = useMemo(
        () =>
            (s?.topCustomers || []).map((c, i) => ({
                key: String(c.customer?._id || i),
                name: c.customer?.name || 'Không rõ',
                sub: c.customer?.phone,
                count: c.totalOrders,
                amount: c.totalAmount,
            })),
        [s]
    );
    const agentRows: RankRow[] = useMemo(
        () =>
            (s?.topAgents || []).map((a, i) => ({
                key: String(a.agent?._id || i),
                name: a.agent?.name || 'Không rõ',
                sub: a.agent?.phone,
                count: a.totalOrders,
                amount: a.totalAmount,
            })),
        [s]
    );
    const productRows: RankRow[] = useMemo(
        () =>
            (s?.topProducts || []).map((p, i) => ({
                key: String(p.product?._id || i),
                name: p.product?.name || 'Không rõ',
                sub: p.product?.code,
                count: p.totalSold,
                amount: p.totalRevenue,
            })),
        [s]
    );

    const handleExport = async () => {
        if (!s) return;
        try {
            const XLSX = await import('xlsx');
            const book = XLSX.utils.book_new();
            const add = (name: string, rows: any[]) => XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), name);
            add('Tổng quan', [
                { 'Chỉ số': 'Khoảng thời gian', 'Giá trị': `${formatTableDate(startDate)} - ${formatTableDate(endDate)}` },
                { 'Chỉ số': 'Doanh thu', 'Giá trị': revenue },
                { 'Chỉ số': 'Lợi nhuận', 'Giá trị': profit },
                { 'Chỉ số': 'Giá vốn', 'Giá trị': cost },
                { 'Chỉ số': 'Số đơn', 'Giá trị': s.totalOrders },
                { 'Chỉ số': 'Đã thu', 'Giá trị': completed },
                { 'Chỉ số': 'COD chưa thu', 'Giá trị': cod },
                { 'Chỉ số': 'Công nợ', 'Giá trị': debt },
            ]);
            add(
                'Theo tháng',
                s.revenueByMonth.map(m => ({ Tháng: m.month, 'Số đơn': m.orders || 0, 'Doanh thu': m.revenue, 'Lợi nhuận': m.profit }))
            );
            const rank = (rows: RankRow[], countLabel: string) =>
                rows.map((r, i) => ({ Hạng: i + 1, Tên: r.name, 'Thông tin': r.sub || '', [countLabel]: r.count, 'Doanh thu': r.amount }));
            add('Top khách hàng', rank(customerRows, 'Số đơn'));
            add('Top đại lý', rank(agentRows, 'Số đơn'));
            add('Top sản phẩm', rank(productRows, 'Số lượng bán'));
            XLSX.writeFile(book, `ThongKe_${startDate}_${endDate}.xlsx`);
            toast.success('Đã xuất báo cáo Excel');
        } catch {
            toast.error('Xuất báo cáo thất bại');
        }
    };

    const kpis = [
        { label: 'Doanh thu', value: formatCurrency(revenue), sub: `${(s?.totalOrders || 0).toLocaleString('vi-VN')} đơn hàng`, icon: TrendingUp, tone: 'bg-blue-50 text-blue-600' },
        { label: 'Lợi nhuận', value: formatCurrency(profit), sub: `Biên lợi nhuận ${pct(profit, revenue)}`, icon: BarChart3, tone: 'bg-emerald-50 text-emerald-600' },
        {
            label: 'Giá trị đơn TB',
            value: formatCurrency(s?.totalOrders ? Math.round(revenue / s.totalOrders) : 0),
            sub: 'Doanh thu / số đơn',
            icon: ShoppingCart,
            tone: 'bg-violet-50 text-violet-600',
        },
        { label: 'Đã thu', value: formatCurrency(completed), sub: `${pct(completed, revenue)} doanh thu`, icon: CheckCircle2, tone: 'bg-green-50 text-green-700' },
        { label: 'COD chưa thu', value: formatCurrency(cod), sub: `${pct(cod, revenue)} doanh thu`, icon: Clock, tone: 'bg-amber-50 text-amber-600' },
        { label: 'Công nợ', value: formatCurrency(debt), sub: `${pct(debt, revenue)} doanh thu`, icon: Wallet, tone: 'bg-red-50 text-red-600', link: '/debts' },
    ];

    const paymentParts = [
        { key: 'completed', label: 'Đã thu', value: completed, color: STATUS.good, icon: CheckCircle2 },
        { key: 'cod', label: 'COD chưa thu', value: cod, color: STATUS.warning, icon: Clock },
        { key: 'debt', label: 'Công nợ', value: debt, color: STATUS.critical, icon: AlertTriangle },
    ];
    const revenueParts = [
        { key: 'cost', label: 'Giá vốn', value: cost, color: COST_COLOR },
        { key: 'profit', label: 'Lợi nhuận', value: profit, color: SERIES_COLORS.profit },
        { key: 'other', label: 'VAT, phí vận chuyển...', value: other, color: '#d1d5db' },
    ].filter(p => p.value > 0);

    const yearRevenue = (s?.revenueByMonth || []).reduce((t, m) => t + m.revenue, 0);
    const yearProfit = (s?.revenueByMonth || []).reduce((t, m) => t + m.profit, 0);

    return (
        <div className="space-y-3">
            {/* Header + bộ lọc trên cùng một hàng */}
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center">
                        <BarChart3 className="w-7 h-7 mr-3 text-primary-600" />
                        Thống kê báo cáo
                    </h1>
                    <p className="text-sm text-gray-500 mt-0.5">
                        Dữ liệu từ {formatTableDate(startDate)} đến {formatTableDate(endDate)}
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <PeriodFilter
                        startDate={startDate}
                        endDate={endDate}
                        onChange={(start, end) => {
                            setStartDate(start);
                            setEndDate(end);
                        }}
                    />
                    <Button variant="outline" size="sm" onClick={fetchStatistics} disabled={isLoading}>
                        <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
                        Làm mới
                    </Button>
                    <Button variant="outline" size="sm" onClick={handleExport} disabled={!s}>
                        <Download className="w-4 h-4 mr-2" />
                        Xuất Excel
                    </Button>
                </div>
            </div>

            {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-center justify-between gap-3">
                    <span>{error}</span>
                    <Button variant="outline" size="sm" onClick={fetchStatistics} disabled={isLoading}>
                        <RefreshCw className="w-4 h-4 mr-2" />
                        Thử lại
                    </Button>
                </div>
            )}

            {/* KPI */}
            <div className={`grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3 transition-opacity ${isLoading ? 'opacity-60' : ''}`}>
                {kpis.map(k => (
                    <Card key={k.label}>
                        <CardContent className="p-3">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-gray-500">{k.label}</span>
                                <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${k.tone}`}>
                                    <k.icon className="h-4 w-4" />
                                </span>
                            </div>
                            <div className="mt-1 text-lg xl:text-xl font-bold text-gray-900 tabular-nums truncate" title={k.value}>
                                {s ? k.value : '…'}
                            </div>
                            <div className="flex items-center justify-between text-xs text-gray-500">
                                <span className="truncate">{s ? k.sub : ''}</span>
                                {k.link && (
                                    <Link to={k.link} className="flex shrink-0 items-center text-blue-600 hover:underline">
                                        Chi tiết <ArrowRight className="ml-0.5 h-3 w-3" />
                                    </Link>
                                )}
                            </div>
                        </CardContent>
                    </Card>
                ))}
            </div>

            {isLoading && !s && (
                <div className="flex items-center justify-center py-16 text-gray-500">
                    <RefreshCw className="w-6 h-6 animate-spin text-primary-600 mr-2" />
                    Đang tải dữ liệu...
                </div>
            )}

            {s && (
                <div className={`space-y-3 transition-opacity ${isLoading ? 'opacity-60' : ''}`}>
                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
                        {/* Biểu đồ theo tháng */}
                        <Card className="xl:col-span-2">
                            <CardContent className="p-4">
                                <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                        <h2 className="text-base font-semibold text-gray-900">
                                            Doanh thu & lợi nhuận theo tháng · {vnNow().getFullYear()}
                                        </h2>
                                        <p className="text-xs text-gray-500">
                                            Cả năm: <span className="font-medium text-gray-700">{formatCurrency(yearRevenue)}</span> doanh thu ·{' '}
                                            <span className="font-medium text-gray-700">{formatCurrency(yearProfit)}</span> lợi nhuận
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <div className="flex items-center gap-3 text-xs text-gray-600">
                                            <Legend color={SERIES_COLORS.revenue} label="Doanh thu" />
                                            <Legend color={SERIES_COLORS.profit} label="Lợi nhuận" />
                                        </div>
                                        <div className="flex rounded-md border border-gray-200 p-0.5">
                                            <ToggleButton active={chartView === 'chart'} onClick={() => setChartView('chart')} title="Biểu đồ">
                                                <BarChartBig className="h-4 w-4" />
                                            </ToggleButton>
                                            <ToggleButton active={chartView === 'table'} onClick={() => setChartView('table')} title="Bảng số liệu">
                                                <Table2 className="h-4 w-4" />
                                            </ToggleButton>
                                        </div>
                                    </div>
                                </div>
                                <MonthlyRevenueChart data={s.revenueByMonth} view={chartView} />
                            </CardContent>
                        </Card>

                        {/* Cơ cấu */}
                        <Card>
                            <CardContent className="p-4 space-y-5">
                                <Breakdown title="Tình hình thu tiền" total={revenue} parts={paymentParts} />
                                <Breakdown title="Cơ cấu doanh thu" total={revenue} parts={revenueParts} />
                                <div className="grid grid-cols-3 gap-2 border-t border-gray-100 pt-3 text-center">
                                    <MiniStat label="Biên LN" value={pct(profit, revenue)} />
                                    <MiniStat label="Tỷ lệ đã thu" value={pct(completed, revenue)} />
                                    <MiniStat label="Chưa thu" value={pct(cod + debt, revenue)} />
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Bảng xếp hạng */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        <Card>
                            <CardContent className="p-4">
                                <div className="mb-2 flex items-center justify-between gap-2">
                                    <h2 className="flex items-center text-base font-semibold text-gray-900">
                                        {partnerTab === 'customers' ? (
                                            <Users className="mr-2 h-4 w-4 text-blue-600" />
                                        ) : (
                                            <UserCheck className="mr-2 h-4 w-4 text-blue-600" />
                                        )}
                                        Top 10 {partnerTab === 'customers' ? 'khách hàng' : 'đại lý'}
                                    </h2>
                                    <div className="flex rounded-md border border-gray-200 p-0.5 text-xs">
                                        <ToggleButton active={partnerTab === 'customers'} onClick={() => setPartnerTab('customers')}>
                                            Khách hàng
                                        </ToggleButton>
                                        <ToggleButton active={partnerTab === 'agents'} onClick={() => setPartnerTab('agents')}>
                                            Đại lý
                                        </ToggleButton>
                                    </div>
                                </div>
                                <RankTable
                                    rows={partnerTab === 'customers' ? customerRows : agentRows}
                                    countLabel="Số đơn"
                                    emptyText="Chưa có dữ liệu trong khoảng thời gian này"
                                />
                            </CardContent>
                        </Card>
                        <Card>
                            <CardContent className="p-4">
                                <h2 className="mb-2 flex items-center text-base font-semibold text-gray-900">
                                    <Package className="mr-2 h-4 w-4 text-blue-600" />
                                    Top 10 sản phẩm bán chạy
                                </h2>
                                <RankTable rows={productRows} countLabel="SL bán" emptyText="Chưa có sản phẩm nào được bán" />
                            </CardContent>
                        </Card>
                    </div>
                </div>
            )}
        </div>
    );
};

const Legend: React.FC<{ color: string; label: string }> = ({ color, label }) => (
    <span className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
        {label}
    </span>
);

const ToggleButton: React.FC<{ active: boolean; onClick: () => void; title?: string; children: React.ReactNode }> = ({
    active,
    onClick,
    title,
    children,
}) => (
    <button
        type="button"
        title={title}
        onClick={onClick}
        className={`rounded px-2 py-1 transition-colors ${active ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-100'}`}
    >
        {children}
    </button>
);

const MiniStat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div>
        <div className="text-base font-bold text-gray-900 tabular-nums">{value}</div>
        <div className="text-[11px] text-gray-500">{label}</div>
    </div>
);

interface Part {
    key: string;
    label: string;
    value: number;
    color: string;
    icon?: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}

// Thanh 100% chia đoạn (khe 2px giữa các đoạn) + danh sách nhãn/giá trị bên dưới
const Breakdown: React.FC<{ title: string; total: number; parts: Part[] }> = ({ title, total, parts }) => {
    const sum = parts.reduce((t, p) => t + p.value, 0) || 1;
    return (
        <div>
            <h3 className="mb-2 text-sm font-semibold text-gray-900">{title}</h3>
            <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-gray-100">
                {parts
                    .filter(p => p.value > 0)
                    .map(p => (
                        <div
                            key={p.key}
                            className="h-full first:rounded-l-full last:rounded-r-full"
                            style={{ width: `${(p.value / sum) * 100}%`, background: p.color }}
                            title={`${p.label}: ${formatCurrency(p.value)}`}
                        />
                    ))}
            </div>
            <div className="mt-2 space-y-1">
                {parts.map(p => (
                    <div key={p.key} className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 text-gray-600">
                            {p.icon ? (
                                <p.icon className="h-3.5 w-3.5" style={{ color: p.color }} />
                            ) : (
                                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
                            )}
                            {p.label}
                        </span>
                        <span className="tabular-nums text-gray-900">
                            <span className="font-medium">{formatCurrency(p.value)}</span>
                            <span className="ml-1.5 text-gray-400">{pct(p.value, total)}</span>
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
};
