import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Order, OrderDocument } from '../../schemas/order.schema';
import { Customer, CustomerDocument } from '../../schemas/customer.schema';
import { Agent, AgentDocument } from '../../schemas/agent.schema';
import { Product, ProductDocument } from '../../schemas/product.schema';
import { 
  OrderStats, 
  ProductStats, 
  CustomerStats, 
  AgentStats,
  StatisticsPeriod,
  OrderStatus,
  PaymentStatus 
} from '../../types/common.types';
import { TimezoneUtil } from '../../utils/timezone.util';
import { RedisCacheService } from '../cache/redis-cache.service';
import { CacheNamespace, CacheTTL } from '../cache/cache-keys';

@Injectable()
export class StatisticsService {
  constructor(
    @InjectModel(Order.name) private orderModel: Model<OrderDocument>,
    @InjectModel(Customer.name) private customerModel: Model<CustomerDocument>,
    @InjectModel(Agent.name) private agentModel: Model<AgentDocument>,
    @InjectModel(Product.name) private productModel: Model<ProductDocument>,
    private readonly cache: RedisCacheService,
  ) {}

  // Thống kê tổng quan
  async getOverviewStats(period?: StatisticsPeriod): Promise<{
    orders: OrderStats;
    products: ProductStats;
    customers: CustomerStats;
    agents: AgentStats;
  }> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { overview: period ?? null }, CacheTTL.STATISTICS, async () => {
    const dateFilter = this.buildDateFilter(period);

    const [orderStats, productStats, customerStats, agentStats] = await Promise.all([
      this.getOrderStats(dateFilter),
      this.getProductStats(),
      this.getCustomerStats(dateFilter),
      this.getAgentStats(dateFilter)
    ]);

    return {
      orders: orderStats,
      products: productStats,
      customers: customerStats,
      agents: agentStats
    };
    });
  }

  // Thống kê đơn hàng
  private async getOrderStats(dateFilter: any): Promise<OrderStats> {
    const filter = { 
      status: OrderStatus.ACTIVE,
      ...dateFilter 
    };

    // Tổng doanh thu (mọi đơn active) + lợi nhuận: 2 truy vấn chạy song song
    const [totalStats, profitStats] = await Promise.all([
      this.orderModel.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalRevenue: { $sum: '$totalAmount' },
            totalDebt: {
              $sum: {
                $cond: [{ $eq: ['$paymentStatus', PaymentStatus.DEBT] }, '$totalAmount', 0]
              }
            },
            completedRevenue: {
              $sum: {
                $cond: [{ $eq: ['$paymentStatus', PaymentStatus.COMPLETED] }, '$totalAmount', 0]
              }
            },
            codRevenue: {
              $sum: {
                $cond: [{ $eq: ['$paymentStatus', PaymentStatus.PENDING] }, '$totalAmount', 0]
              }
            }
          }
        }
      ]),
      // Lợi nhuận thực tế dựa trên giá nhập
      this.orderModel.aggregate(this.costAndSalesPipeline(filter)),
    ]);

    const result = totalStats[0] || {
      totalOrders: 0,
      totalRevenue: 0,
      totalDebt: 0,
      completedRevenue: 0,
      codRevenue: 0
    };

    const profitResult = profitStats[0] || { totalCost: 0, totalSalesValue: 0 };

    const totalProfit = profitResult.totalSalesValue - profitResult.totalCost;

    return {
      totalOrders: result.totalOrders,
      totalRevenue: result.totalRevenue, // Tổng tất cả đơn hàng
      totalDebt: result.totalDebt,
      totalProfit: Math.max(0, totalProfit), // Lợi nhuận thực tế, không âm
      completedRevenue: result.completedRevenue,
      codRevenue: result.codRevenue,
      totalCost: profitResult.totalCost
    };
  }

  // Thống kê sản phẩm
  private async getProductStats(): Promise<ProductStats> {
    const totalProducts = await this.productModel.countDocuments({});
    
    const lowStockProducts = await this.productModel.countDocuments({
      $expr: { $lte: ['$stockQuantity', '$minStock'] }
    });

    const stockValueResult = await this.productModel.aggregate([
      { $match: {} },
      {
        $group: {
          _id: null,
          totalStockValue: {
            $sum: { $multiply: ['$stockQuantity', '$avgImportPrice'] }
          }
        }
      }
    ]);

    const totalStockValue = stockValueResult[0]?.totalStockValue || 0;

    return {
      totalProducts,
      lowStockProducts,
      totalStockValue
    };
  }

  // Thống kê khách hàng
  private async getCustomerStats(dateFilter: any): Promise<CustomerStats> {
    const totalCustomers = await this.customerModel.countDocuments({});

    const topCustomerResult = await this.orderModel.aggregate([
      { 
        $match: { 
          status: OrderStatus.ACTIVE,
          customerId: { $exists: true },
          ...dateFilter 
        } 
      },
      {
        $group: {
          _id: '$customerId',
          totalSpent: { $sum: '$totalAmount' },
          customerName: { $first: '$customerName' }
        }
      },
      { $sort: { totalSpent: -1 } },
      { $limit: 1 }
    ]);

    const topCustomer = topCustomerResult[0] ? {
      id: topCustomerResult[0]._id,
      name: topCustomerResult[0].customerName,
      totalSpent: topCustomerResult[0].totalSpent
    } : {
      id: '',
      name: 'Chưa có',
      totalSpent: 0
    };

    return {
      totalCustomers,
      topCustomer
    };
  }

  // Thống kê đại lý
  private async getAgentStats(dateFilter: any): Promise<AgentStats> {
    const totalAgents = await this.agentModel.countDocuments({});

    const topAgentResult = await this.orderModel.aggregate([
      { 
        $match: { 
          status: OrderStatus.ACTIVE,
          agentId: { $exists: true },
          ...dateFilter 
        } 
      },
      {
        $group: {
          _id: '$agentId',
          totalSales: { $sum: '$totalAmount' },
          agentName: { $first: '$agentName' }
        }
      },
      { $sort: { totalSales: -1 } },
      { $limit: 1 }
    ]);

    const topAgent = topAgentResult[0] ? {
      id: topAgentResult[0]._id,
      name: topAgentResult[0].agentName,
      totalSales: topAgentResult[0].totalSales
    } : {
      id: '',
      name: 'Chưa có',
      totalSales: 0
    };

    return {
      totalAgents,
      topAgent
    };
  }

  // Doanh thu theo thời gian
  async getRevenueByPeriod(period: 'month' | 'quarter' | 'year', year?: number): Promise<any[]> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { revenueByPeriod: { period, year: year ?? null } }, CacheTTL.STATISTICS, async () => {
    const currentYear = year || new Date().getFullYear();

    let groupBy: any;
    let matchCondition: any = {
      status: OrderStatus.ACTIVE, // Tính tất cả đơn hàng active, bao gồm cả công nợ
      deliveryDate: {
        $gte: new Date(currentYear, 0, 1),
        $lt: new Date(currentYear + 1, 0, 1)
      }
    };

    switch (period) {
      case 'month':
        groupBy = { $month: '$deliveryDate' };
        break;
      case 'quarter':
        groupBy = {
          $switch: {
            branches: [
              { case: { $lte: [{ $month: '$deliveryDate' }, 3] }, then: 1 },
              { case: { $lte: [{ $month: '$deliveryDate' }, 6] }, then: 2 },
              { case: { $lte: [{ $month: '$deliveryDate' }, 9] }, then: 3 },
            ],
            default: 4
          }
        };
        break;
      case 'year':
        groupBy = { $year: '$deliveryDate' };
        matchCondition = {
          status: OrderStatus.ACTIVE, // Tính tất cả đơn hàng active, bao gồm cả công nợ
          deliveryDate: { $gte: new Date(currentYear - 4, 0, 1) }
        };
        break;
    }

    // Doanh thu và lợi nhuận theo kỳ: 2 truy vấn chạy song song
    const [revenueData, profitData] = await Promise.all([
      this.orderModel.aggregate([
        { $match: matchCondition },
        {
          $group: {
            _id: groupBy,
            totalRevenue: { $sum: '$totalAmount' },
            totalOrders: { $sum: 1 },
            avgOrderValue: { $avg: '$totalAmount' },
            completedRevenue: {
              $sum: {
                $cond: [{ $eq: ['$paymentStatus', PaymentStatus.COMPLETED] }, '$totalAmount', 0]
              }
            },
            debtRevenue: {
              $sum: {
                $cond: [{ $in: ['$paymentStatus', [PaymentStatus.PENDING, PaymentStatus.DEBT]] }, '$totalAmount', 0]
              }
            }
          }
        },
        { $sort: { '_id': 1 } }
      ]),
      // Lợi nhuận riêng cho từng kỳ
      this.orderModel.aggregate(this.costAndSalesPipeline(matchCondition, groupBy)),
    ]);

    // Kết hợp doanh thu và lợi nhuận
    const result = revenueData.map(monthRevenue => {
      const monthProfit = profitData.find(p => p._id === monthRevenue._id);
      const profit = monthProfit 
        ? Math.max(0, monthProfit.totalSalesValue - monthProfit.totalCost)
        : 0;

      return {
        ...monthRevenue,
        profit
      };
    });

    return result;
    });
  }

  // Top khách hàng
  async getTopCustomers(limit: number = 10, period?: StatisticsPeriod): Promise<any[]> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { topCustomers: { limit, period: period ?? null } }, CacheTTL.STATISTICS, async () => {
    const dateFilter = this.buildDateFilter(period);

    return this.orderModel.aggregate([
      {
        $match: {
          status: OrderStatus.ACTIVE,
          customerId: { $exists: true },
          ...dateFilter
        }
      },
      {
        $group: {
          _id: '$customerId',
          customerName: { $first: '$customerName' },
          customerPhone: { $first: '$customerPhone' },
          totalSpent: { $sum: '$totalAmount' },
          totalOrders: { $sum: 1 },
          avgOrderValue: { $avg: '$totalAmount' }
        }
      },
      { $sort: { totalSpent: -1 } },
      { $limit: limit }
    ]);
    });
  }

  // Top đại lý
  async getTopAgents(limit: number = 10, period?: StatisticsPeriod): Promise<any[]> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { topAgents: { limit, period: period ?? null } }, CacheTTL.STATISTICS, async () => {
    const dateFilter = this.buildDateFilter(period);

    return this.orderModel.aggregate([
      {
        $match: {
          status: OrderStatus.ACTIVE,
          agentId: { $exists: true },
          ...dateFilter
        }
      },
      {
        $group: {
          _id: '$agentId',
          agentName: { $first: '$agentName' },
          totalSales: { $sum: '$totalAmount' },
          totalOrders: { $sum: 1 },
          avgOrderValue: { $avg: '$totalAmount' }
        }
      },
      { $sort: { totalSales: -1 } },
      { $limit: limit }
    ]);
    });
  }

  // Top sản phẩm bán chạy
  async getTopSellingProducts(limit: number = 10, period?: StatisticsPeriod): Promise<any[]> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { topSelling: { limit, period: period ?? null } }, CacheTTL.STATISTICS, async () => {
    const dateFilter = this.buildDateFilter(period);

    return this.orderModel.aggregate([
      { 
        $match: { 
          status: OrderStatus.ACTIVE,
          ...dateFilter 
        } 
      },
      { $unwind: '$items' },
      {
        $group: {
          _id: '$items.productId',
          totalQuantity: { $sum: '$items.quantity' },
          totalRevenue: { $sum: { $multiply: ['$items.quantity', '$items.unitPrice'] } },
          avgPrice: { $avg: '$items.unitPrice' }
        }
      },
      {
        $lookup: {
          from: 'products',
          localField: '_id',
          foreignField: '_id',
          as: 'product'
        }
      },
      { $unwind: '$product' },
      {
        $project: {
          productCode: '$product.code',
          productName: '$product.name',
          totalQuantity: 1,
          totalRevenue: 1,
          avgPrice: 1,
          currentStock: '$product.stockQuantity'
        }
      },
      { $sort: { totalQuantity: -1 } },
      { $limit: limit }
    ]);
    });
  }

  // Báo cáo công nợ: các đơn chưa thu tiền (Công nợ + COD) gom theo khách hàng
  async getDebtReport(): Promise<any> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { debtReport: 2 }, CacheTTL.STATISTICS, async () => {
    const debtOrders = await this.orderModel.aggregate([
      {
        $match: {
          status: OrderStatus.ACTIVE,
          paymentStatus: { $in: [PaymentStatus.PENDING, PaymentStatus.DEBT] }
        }
      },
      // Đơn mới nhất trước để lấy đại lý của đơn gần nhất
      { $sort: { deliveryDate: -1, createdAt: -1 } },
      {
        $group: {
          _id: this.toObjectIdExpr('$customerId'),
          agentId: { $first: this.toObjectIdExpr('$agentId') },
          totalDebt: { $sum: '$totalAmount' },
          debtAmount: {
            $sum: { $cond: [{ $eq: ['$paymentStatus', PaymentStatus.DEBT] }, '$totalAmount', 0] }
          },
          codAmount: {
            $sum: { $cond: [{ $eq: ['$paymentStatus', PaymentStatus.PENDING] }, '$totalAmount', 0] }
          },
          orderCount: { $sum: 1 },
          // Ngày lên đơn (deliveryDate) là ngày app dùng cho đơn hàng
          oldestOrder: { $min: { $ifNull: ['$deliveryDate', '$createdAt'] } },
          latestOrder: { $max: { $ifNull: ['$deliveryDate', '$createdAt'] } }
        }
      },
      { $sort: { totalDebt: -1 } },
      // Đơn hàng chỉ lưu mã => lấy tên, SĐT từ khách hàng / đại lý (tra theo index _id)
      { $addFields: { customerIds: ['$_id', { $toString: '$_id' }] } },
      { $lookup: { from: 'customers', localField: 'customerIds', foreignField: '_id', as: 'customer' } },
      { $addFields: { agentIds: ['$agentId', { $toString: '$agentId' }] } },
      { $lookup: { from: 'agents', localField: 'agentIds', foreignField: '_id', as: 'agent' } },
      {
        $project: {
          _id: 0,
          customerId: '$_id',
          agentId: 1,
          customerName: { $ifNull: [{ $arrayElemAt: ['$customer.name', 0] }, 'Không rõ'] },
          customerPhone: { $ifNull: [{ $arrayElemAt: ['$customer.phone', 0] }, ''] },
          agentName: { $ifNull: [{ $arrayElemAt: ['$agent.name', 0] }, ''] },
          totalDebt: 1,
          debtAmount: 1,
          codAmount: 1,
          orderCount: 1,
          oldestOrder: 1,
          latestOrder: 1
        }
      }
    ]);

    const sum = (key: string) => debtOrders.reduce((total, item) => total + (item[key] || 0), 0);

    return {
      totalDebt: sum('totalDebt'),
      debtAmount: sum('debtAmount'),
      codAmount: sum('codAmount'),
      orderCount: sum('orderCount'),
      debtCount: debtOrders.length,
      debtOrders
    };
    });
  }

  // Xây dựng bộ lọc ngày
  private buildDateFilter(period?: StatisticsPeriod): any {
    if (!period) return {};

    let startDate: Date;
    const now = TimezoneUtil.nowInVietnam();
    const vietnamDate = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));

    if (period.startDate) {
      startDate = TimezoneUtil.startOfDayVietnam(period.startDate);
    } else {
      switch (period.period) {
        case 'day':
          startDate = TimezoneUtil.startOfDayVietnam(vietnamDate);
          break;
        case 'week':
          startDate = new Date(vietnamDate.getTime() - 7 * 24 * 60 * 60 * 1000);
          startDate = TimezoneUtil.startOfDayVietnam(startDate);
          break;
        case 'month':
          startDate = new Date(vietnamDate.getFullYear(), vietnamDate.getMonth(), 1);
          startDate = TimezoneUtil.startOfDayVietnam(startDate);
          break;
        case 'quarter':
          const quarterStart = Math.floor(vietnamDate.getMonth() / 3) * 3;
          startDate = new Date(vietnamDate.getFullYear(), quarterStart, 1);
          startDate = TimezoneUtil.startOfDayVietnam(startDate);
          break;
        case 'year':
          startDate = new Date(vietnamDate.getFullYear(), 0, 1);
          startDate = TimezoneUtil.startOfDayVietnam(startDate);
          break;
        default:
          startDate = TimezoneUtil.startOfDayVietnam(vietnamDate);
      }
    }

    const endDate = period.endDate 
      ? TimezoneUtil.endOfDayVietnam(period.endDate)
      : TimezoneUtil.endOfDayVietnam(now);

    const filter = {
      deliveryDate: {
        $gte: startDate,
        $lte: endDate
      }
    };

    return filter;
  }

  // Thống kê cho frontend (trả về đúng structure mà frontend mong đợi)
  async getStatisticsForFrontend(period?: StatisticsPeriod): Promise<{
    totalRevenue: number;
    totalProfit: number;
    totalDebt: number;
    totalOrders: number;
    completedRevenue: number;
    codRevenue: number;
    totalCost: number;
    topCustomers: Array<{
      customer: any;
      totalAmount: number;
      totalOrders: number;
    }>;
    topAgents: Array<{
      agent: any;
      totalAmount: number;
      totalOrders: number;
    }>;
    topProducts: Array<{
      product: any;
      totalSold: number;
      totalRevenue: number;
    }>;
    revenueByMonth: Array<{
      month: string;
      revenue: number;
      profit: number;
      orders: number;
    }>;
  }> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { forFrontend: period ?? null, v: 2 }, CacheTTL.STATISTICS, async () => {
    const dateFilter = this.buildDateFilter(period);

    // Các truy vấn độc lập => chạy song song, thời gian chờ = truy vấn chậm nhất
    // (revenue by month KHÔNG áp dụng date filter - độc lập)
    const [orderStats, topCustomers, topAgents, topProducts, rawRevenueData] = await Promise.all([
      this.getOrderStats(dateFilter),
      this.getTopCustomersWithFullData(10, period),
      this.getTopAgentsWithFullData(10, period),
      this.getTopProductsWithFullData(10, period),
      this.getRevenueByPeriod('month'),
    ]);
    const revenueByMonth = this.transformRevenueData(rawRevenueData);

    return {
      totalRevenue: orderStats.totalRevenue,
      totalProfit: orderStats.totalProfit,
      totalDebt: orderStats.totalDebt,
      totalOrders: orderStats.totalOrders,
      completedRevenue: orderStats.completedRevenue || 0,
      codRevenue: orderStats.codRevenue || 0,
      totalCost: orderStats.totalCost || 0,
      topCustomers,
      topAgents,
      topProducts,
      revenueByMonth
    };
    });
  }

  // Transform revenue data to frontend format
  private transformRevenueData(rawData: any[]): Array<{
    month: string;
    revenue: number;
    profit: number;
    orders: number;
  }> {
    // Tạo map với 12 tháng, tất cả bắt đầu với giá trị 0
    const monthsMap = new Map();
    for (let i = 1; i <= 12; i++) {
      monthsMap.set(i, {
        month: `Tháng ${i}`,
        revenue: 0,
        profit: 0,
        orders: 0
      });
    }

    // Fill data thực từ rawData nếu có
    if (rawData && rawData.length > 0) {
      rawData.forEach(item => {
        if (item._id && item._id >= 1 && item._id <= 12) {
          const revenue = item.totalRevenue || 0; // Tổng doanh thu bao gồm cả công nợ
          const profit = item.profit || 0; // Lợi nhuận thực tế đã tính
          monthsMap.set(item._id, {
            month: `Tháng ${item._id}`,
            revenue,
            profit,
            orders: item.totalOrders || 0
          });
        }
      });
    }

    // Trả về array theo thứ tự tháng (1-12)
    return Array.from(monthsMap.values());
  }

  // ===== Helpers cho aggregation =====

  // Mã khách/đại lý/sản phẩm có thể là ObjectId hoặc chuỗi (dữ liệu cũ) => gom về ObjectId
  private toObjectIdExpr(field: string) {
    return { $convert: { input: field, to: 'objectId', onError: field, onNull: field } };
  }

  // Ghép thông tin chi tiết theo _id của nhóm, tra bằng index _id (thử cả dạng ObjectId và chuỗi)
  private lookupByIdStages(from: string, as: string): any[] {
    return [
      { $addFields: { lookupIds: ['$_id', { $toString: '$_id' }] } },
      { $lookup: { from, localField: 'lookupIds', foreignField: '_id', as } },
      { $unwind: { path: '$' + as, preserveNullAndEmptyArrays: true } },
    ];
  }

  // Giá vốn + doanh số theo nhóm (groupKey null = 1 nhóm). Gom theo sản phẩm TRƯỚC rồi mới tra giá nhập:
  // mỗi sản phẩm chỉ tra 1 lần thay vì 1 lần cho mỗi dòng hàng của mỗi đơn.
  private costAndSalesPipeline(match: any, groupKey: any = null): any[] {
    return [
      { $match: match },
      { $unwind: '$items' },
      {
        $group: {
          _id: { group: groupKey, productId: this.toObjectIdExpr('$items.productId') },
          quantity: { $sum: '$items.quantity' },
          salesValue: { $sum: { $multiply: ['$items.quantity', '$items.unitPrice'] } }
        }
      },
      { $addFields: { lookupIds: ['$_id.productId', { $toString: '$_id.productId' }] } },
      { $lookup: { from: 'products', localField: 'lookupIds', foreignField: '_id', as: 'product' } },
      {
        $group: {
          _id: '$_id.group',
          totalCost: {
            $sum: {
              $multiply: ['$quantity', { $ifNull: [{ $arrayElemAt: ['$product.avgImportPrice', 0] }, 0] }]
            }
          },
          totalSalesValue: { $sum: '$salesValue' }
        }
      }
    ];
  }

  // Top N khách hàng / đại lý theo tổng tiền, chỉ ghép thông tin chi tiết cho N dòng đầu
  private topByAmountWithDetails(match: any, idField: string, from: string, as: string, limit: number) {
    return this.orderModel.aggregate([
      { $match: match },
      {
        $group: {
          _id: this.toObjectIdExpr(idField),
          totalAmount: { $sum: '$totalAmount' },
          totalOrders: { $sum: 1 }
        }
      },
      { $sort: { totalAmount: -1 } },
      { $limit: limit },
      ...this.lookupByIdStages(from, as),
      { $sort: { totalAmount: -1 } },
      {
        $project: {
          [as]: {
            _id: '$' + as + '._id',
            name: '$' + as + '.name',
            phone: '$' + as + '.phone',
            address: '$' + as + '.address'
          },
          totalAmount: 1,
          totalOrders: 1
        }
      }
    ]);
  }

  // Top customers với full customer data
  private async getTopCustomersWithFullData(limit: number = 5, period?: StatisticsPeriod) {
    const match = { status: 'active', customerId: { $exists: true }, ...this.buildDateFilter(period) };
    return this.topByAmountWithDetails(match, '$customerId', 'customers', 'customer', limit);
  }

  // Top agents với full agent data
  private async getTopAgentsWithFullData(limit: number = 5, period?: StatisticsPeriod) {
    const match = { status: 'active', agentId: { $exists: true }, ...this.buildDateFilter(period) };
    return this.topByAmountWithDetails(match, '$agentId', 'agents', 'agent', limit);
  }

  // Top products với full product data
  private async getTopProductsWithFullData(limit: number = 5, period?: StatisticsPeriod) {
    return this.orderModel.aggregate([
      { $match: { status: 'active', ...this.buildDateFilter(period) } },
      { $unwind: '$items' },
      {
        $group: {
          _id: this.toObjectIdExpr('$items.productId'),
          totalSold: { $sum: '$items.quantity' },
          totalRevenue: { $sum: '$items.totalPrice' }
        }
      },
      // Lấy top N TRƯỚC rồi mới ghép thông tin sản phẩm
      { $sort: { totalRevenue: -1 } },
      { $limit: limit },
      ...this.lookupByIdStages('products', 'product'),
      { $sort: { totalRevenue: -1 } },
      {
        $project: {
          product: {
            _id: '$product._id',
            name: '$product.name',
            code: '$product.code',
            currentPrice: '$product.currentPrice'
          },
          totalSold: 1,
          totalRevenue: 1
        }
      }
    ]);
  }

  // Lấy dữ liệu doanh thu theo năm
  async getYearlyRevenue(year?: number): Promise<any[]> {
    return this.cache.wrap(CacheNamespace.STATISTICS, { yearly: year ?? null }, CacheTTL.STATISTICS, async () => {
    const currentYear = year || new Date(TimezoneUtil.nowInVietnam().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' })).getFullYear();

    return this.orderModel.aggregate([
      {
        $match: {
          status: OrderStatus.ACTIVE,
          paymentStatus: PaymentStatus.COMPLETED,
          deliveryDate: {
            $gte: new Date(currentYear, 0, 1),
            $lt: new Date(currentYear + 1, 0, 1)
          }
        }
      },
      {
        $group: {
          _id: { $month: '$deliveryDate' },
          totalRevenue: { $sum: '$totalAmount' },
          totalOrders: { $sum: 1 }
        }
      },
      { $sort: { '_id': 1 } }
    ]);
    });
  }
}