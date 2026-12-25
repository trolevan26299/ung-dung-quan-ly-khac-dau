import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Wallet, RefreshCw, Download, Search, AlertTriangle, Clock, Users, Receipt, ExternalLink } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Card, CardContent } from '../components/ui/Card';
import { Pagination } from '../components/ui/Pagination';
import { useToast } from '../contexts/ToastContext';
import { useDebounce } from '../hooks/useDebounce';
import { statisticsApi, DebtReport, DebtReportRow } from '../services/api';
import { formatCurrency } from '../lib/utils';

type DebtFilter = 'all' | 'debt' | 'cod';
type SortKey = 'amount' | 'oldest' | 'orders';

const DAY_MS = 24 * 60 * 60 * 1000;

const daysSince = (date?: string) => (date ? Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / DAY_MS)) : 0);

const formatDay = (date?: string) => (date ? new Date(date).toLocaleDateString('vi-VN') : '—');

// Màu theo tuổi nợ: quá 60 ngày đỏ, quá 30 ngày cam
const ageClass = (days: number) =>
    days > 60 ? 'bg-red-50 text-red-700' : days > 30 ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600';

export const Debts: React.FC = () => {
    const navigate = useNavigate();
    const toast = useToast();
    const [report, setReport] = useState<DebtReport | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<DebtFilter>('all');
    const [sortKey, setSortKey] = useState<SortKey>('amount');
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(50);
    const debouncedSearch = useDebounce(search, 300);

    const load = useCallback(async () => {
        setIsLoading(true);
        setError(null);
        try {
            setReport(await statisticsApi.getDebtReport());
        } catch (err: any) {
            setError(err.response?.data?.message || 'Không tải được báo cáo công nợ, vui lòng thử lại.');
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const rows = useMemo(() => {
        const keyword = debouncedSearch.trim().toLowerCase();
        const list = (report?.debtOrders || []).filter(row => {
            if (filter === 'debt' && !row.debtAmount) return false;
            if (filter === 'cod' && !row.codAmount) return false;
            if (!keyword) return true;
            return [row.customerName, row.customerPhone, row.agentName].some(v => v?.toLowerCase().includes(keyword));
        });
        const sorted = [...list];
        if (sortKey === 'oldest') sorted.sort((a, b) => new Date(a.oldestOrder).getTime() - new Date(b.oldestOrder).getTime());
        else if (sortKey === 'orders') sorted.sort((a, b) => b.orderCount - a.orderCount);
        else sorted.sort((a, b) => b.totalDebt - a.totalDebt);
        return sorted;
    }, [report, debouncedSearch, filter, sortKey]);

    useEffect(() => setPage(1), [debouncedSearch, filter, sortKey, pageSize]);

    const totals = useMemo(
        () =>
            rows.reduce(
                (acc, r) => ({
                    debt: acc.debt + r.debtAmount,
                    cod: acc.cod + r.codAmount,
                    total: acc.total + r.totalDebt,
                    orders: acc.orders + r.orderCount,
                }),
                { debt: 0, cod: 0, total: 0, orders: 0 }
            ),
        [rows]
    );

    const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));

    const handleExport = async () => {
        try {
            const XLSX = await import('xlsx');
            const data = rows.map((r, i) => ({
                STT: i + 1,
                'Khách hàng': r.customerName,
                'Số điện thoại': r.customerPhone,
                'Đại lý': r.agentName,
                'Số đơn chưa thu': r.orderCount,
                'Công nợ': r.debtAmount,
                'COD chưa thu': r.codAmount,
                'Tổng chưa thu': r.totalDebt,
                'Đơn cũ nhất': formatDay(r.oldestOrder),
                'Số ngày': daysSince(r.oldestOrder),
            }));
            const sheet = XLSX.utils.json_to_sheet(data);
            const book = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(book, sheet, 'Công nợ');
            XLSX.writeFile(book, `CongNo_${new Date().toISOString().slice(0, 10)}.xlsx`);
            toast.success(`Đã xuất ${data.length} khách hàng`);
        } catch {
            toast.error('Xuất Excel thất bại');
        }
    };

    const viewOrders = (row: DebtReportRow) => navigate(`/orders?search=${encodeURIComponent(row.customerName)}`);

    const kpis = [
        { label: 'Tổng chưa thu', value: formatCurrency(report?.totalDebt), icon: Wallet, tone: 'text-red-600 bg-red-50' },
        { label: 'Công nợ', value: formatCurrency(report?.debtAmount), icon: AlertTriangle, tone: 'text-amber-600 bg-amber-50' },
        { label: 'COD chưa thu', value: formatCurrency(report?.codAmount), icon: Receipt, tone: 'text-blue-600 bg-blue-50' },
        {
            label: 'Khách đang nợ',
            value: `${(report?.debtCount || 0).toLocaleString('vi-VN')}`,
            sub: `${(report?.orderCount || 0).toLocaleString('vi-VN')} đơn chưa thu`,
            icon: Users,
            tone: 'text-violet-600 bg-violet-50',
        },
    ];

    return (
        <div className="flex flex-col gap-3 overflow-hidden" style={{ height: 'calc(100vh - 99px)', minHeight: '480px' }}>
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 flex items-center">
                        <Wallet className="w-7 h-7 mr-3 text-primary-600" />
                        Công nợ
                    </h1>
                    <p className="text-sm text-gray-500 mt-0.5">Đơn chưa thu tiền (Công nợ + COD), gom theo khách hàng</p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" onClick={load} disabled={isLoading} className="flex items-center">
                        <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
                        Làm mới
                    </Button>
                    <Button variant="outline" onClick={handleExport} disabled={!rows.length} className="flex items-center">
                        <Download className="w-4 h-4 mr-2" />
                        Excel
                    </Button>
                </div>
            </div>

            {/* KPI */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 shrink-0">
                {kpis.map(k => (
                    <Card key={k.label}>
                        <CardContent className="p-3 flex items-center gap-3">
                            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${k.tone}`}>
                                <k.icon className="h-5 w-5" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-xs text-gray-500">{k.label}</p>
                                <p className="text-lg font-bold text-gray-900 tabular-nums truncate" title={k.value}>
                                    {isLoading && !report ? '…' : k.value}
                                </p>
                                {k.sub && <p className="text-xs text-gray-400">{k.sub}</p>}
                            </div>
                        </CardContent>
                    </Card>
                ))}
            </div>

            {/* Bộ lọc */}
            <Card className="shrink-0">
                <CardContent className="p-3 flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[220px] max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                        <Input
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Tìm theo tên khách, số điện thoại, đại lý..."
                            className="pl-9 h-9"
                        />
                    </div>
                    <select
                        value={filter}
                        onChange={e => setFilter(e.target.value as DebtFilter)}
                        className="h-9 rounded-md border border-gray-300 bg-white px-2 text-sm"
                    >
                        <option value="all">Tất cả chưa thu</option>
                        <option value="debt">Có công nợ</option>
                        <option value="cod">Có COD chưa thu</option>
                    </select>
                    <select
                        value={sortKey}
                        onChange={e => setSortKey(e.target.value as SortKey)}
                        className="h-9 rounded-md border border-gray-300 bg-white px-2 text-sm"
                    >
                        <option value="amount">Số tiền lớn nhất</option>
                        <option value="oldest">Nợ lâu nhất</option>
                        <option value="orders">Nhiều đơn nhất</option>
                    </select>
                    <span className="ml-auto text-sm text-gray-500">
                        {rows.length.toLocaleString('vi-VN')} khách · {formatCurrency(totals.total)}
                    </span>
                </CardContent>
            </Card>

            {error && (
                <div className="shrink-0 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg flex items-center justify-between gap-3">
                    <span>{error}</span>
                    <Button variant="outline" size="sm" onClick={load}>
                        Thử lại
                    </Button>
                </div>
            )}

            {/* Bảng */}
            <div className="flex-1 min-h-0 bg-white rounded-xl border border-gray-100 shadow-soft flex flex-col overflow-hidden">
                <div className="flex-1 overflow-auto">
                    <table className="data-table">
                        <thead className="sticky top-0 z-10">
                            <tr>
                                <th className="text-center w-12">STT</th>
                                <th className="text-left">Khách hàng</th>
                                <th className="text-left">Đại lý</th>
                                <th className="text-center">Số đơn</th>
                                <th className="text-right">Công nợ</th>
                                <th className="text-right">COD chưa thu</th>
                                <th className="text-right">Tổng chưa thu</th>
                                <th className="text-left">Đơn cũ nhất</th>
                                <th className="text-right sticky-actions">Thao tác</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {isLoading && !report ? (
                                <tr>
                                    <td colSpan={9} className="text-center text-gray-400 !py-10">
                                        <RefreshCw className="w-5 h-5 animate-spin inline mr-2" />
                                        Đang tải báo cáo công nợ...
                                    </td>
                                </tr>
                            ) : pageRows.length === 0 ? (
                                <tr>
                                    <td colSpan={9} className="text-center text-gray-400 !py-10">
                                        {report?.debtOrders.length ? 'Không có khách nào khớp bộ lọc' : 'Không có đơn nào chưa thu tiền 🎉'}
                                    </td>
                                </tr>
                            ) : (
                                pageRows.map((row, i) => {
                                    const days = daysSince(row.oldestOrder);
                                    return (
                                        <tr key={`${row.customerId}`}>
                                            <td className="text-center text-gray-500 tabular-nums">{(page - 1) * pageSize + i + 1}</td>
                                            <td>
                                                <div className="font-medium text-gray-900 whitespace-nowrap">{row.customerName}</div>
                                                {row.customerPhone && <div className="text-xs text-gray-500">{row.customerPhone}</div>}
                                            </td>
                                            <td className="text-gray-700 whitespace-nowrap">{row.agentName || <span className="text-gray-400">—</span>}</td>
                                            <td className="text-center tabular-nums">{row.orderCount}</td>
                                            <td className="text-right tabular-nums whitespace-nowrap text-amber-700">
                                                {row.debtAmount ? formatCurrency(row.debtAmount) : <span className="text-gray-300">—</span>}
                                            </td>
                                            <td className="text-right tabular-nums whitespace-nowrap text-blue-700">
                                                {row.codAmount ? formatCurrency(row.codAmount) : <span className="text-gray-300">—</span>}
                                            </td>
                                            <td className="text-right tabular-nums whitespace-nowrap font-semibold text-red-600">
                                                {formatCurrency(row.totalDebt)}
                                            </td>
                                            <td className="whitespace-nowrap">
                                                <span className="text-gray-700 tabular-nums">{formatDay(row.oldestOrder)}</span>
                                                <span className={`ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${ageClass(days)}`}>
                                                    <Clock className="h-3 w-3" />
                                                    {days} ngày
                                                </span>
                                            </td>
                                            <td className="text-right sticky-actions">
                                                <Button variant="light" size="xs" onClick={() => viewOrders(row)} className="whitespace-nowrap">
                                                    <ExternalLink className="w-3 h-3 mr-1" />
                                                    Xem đơn
                                                </Button>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                        {rows.length > 0 && (
                            <tfoot className="sticky bottom-0">
                                <tr>
                                    <td colSpan={3}>Tổng ({rows.length.toLocaleString('vi-VN')} khách)</td>
                                    <td className="text-center tabular-nums">{totals.orders.toLocaleString('vi-VN')}</td>
                                    <td className="text-right tabular-nums whitespace-nowrap">{formatCurrency(totals.debt)}</td>
                                    <td className="text-right tabular-nums whitespace-nowrap">{formatCurrency(totals.cod)}</td>
                                    <td className="text-right tabular-nums whitespace-nowrap text-red-600">{formatCurrency(totals.total)}</td>
                                    <td colSpan={2} />
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
                {rows.length > 0 && (
                    <div className="border-t border-gray-100 px-3 py-2 shrink-0">
                        <Pagination
                            currentPage={page}
                            totalPages={totalPages}
                            totalItems={rows.length}
                            pageSize={pageSize}
                            pageSizeOptions={[50, 100, 200]}
                            onPageChange={setPage}
                            onPageSizeChange={setPageSize}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};
