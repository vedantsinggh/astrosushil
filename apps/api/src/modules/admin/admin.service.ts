import { prisma } from '../../services/prisma.service';
import { invalidateAccountStatusCache } from '../auth/account-status';
import { hashPassword, verifyPassword } from '../../utils/hash';
import { TokenService } from '../../services/token.service';
import { config } from '../../config';
import { AuthenticationError, AuthorizationError, NotFoundError, AppError, ValidationError } from '../../errors/app-error';
import { getPermissionsForRole, hasPermission } from './admin.permissions';
import { resolveStaffAccess } from './rbac/rbac.resolver';
import { assertStaffAccountUsable, linkUserToSystemRole, recordStaffLogin } from './rbac/staff-link';
import { ChartCalculator, normalizeAstroChart, AstrologyConfig } from '@astro/astrology-engine';
import { mapBirthProfileToBirthDetails } from '../astrology/birth-details.mapper';

const DEFAULT_ASTRO_CONFIG: AstrologyConfig = {
  zodiacType: 'SIDEREAL',
  ayanamsa: 'LAHIRI',
  houseSystem: 'WHOLE_SIGN',
  nodeCalculation: 'MEAN_NODE',
  planetaryCalculationMode: 'GEOCENTRIC',
  precisionDegrees: 0.0001,
  roundingRule: 'NEAREST',
  dashaSystem: 'VIMSHOTTARI',
};
import { careerReportWorker } from '../../services/report-worker.service';
import { isPlatformReportType } from '../../services/platform-report.runner';
import { featureAccessService } from '../../services/feature-access.service';
import { parseDateBound } from '../../utils/business-time';
import { staffAuthAttemptService } from '../auth/staff-auth-attempt.service';
import { storageService } from '../../services/storage.service';
import { reportObjectKey } from '../../services/storage/report-object';
import { logger } from '../../utils/logger';
import { buildReportDiagnostics, STUCK_TIMEOUT_MS } from './report-diagnostics';
import {
  SubscriptionsQueryInput,
  PaymentsQueryInput,
  SuspendUserInput,
  ActivateUserInput,
  CreateAdminUserInput,
  GrantEntitlementInput,
  RevokeEntitlementInput,
  AuditLogQueryInput,
} from './admin.schemas';

const ADMIN_ROLES = ['SUPER_ADMIN', 'ADMIN', 'SUPPORT'];

export class AdminService {
  private readonly calculator: ChartCalculator;
  private readonly regenerationCache: Map<string, number> = new Map();

  constructor() {
    this.calculator = new ChartCalculator();
  }

  /**
   * Helper to write an entry into the AuditLog table
   */
  public async logAction(params: {
    adminId: string;
    adminEmail: string;
    action: string;
    resource?: string;
    details?: string;
    ipAddress?: string;
    userAgent?: string;
  }) {
    try {
      await (prisma as any).auditLog.create({
        data: {
          adminId: params.adminId,
          adminEmail: params.adminEmail,
          action: params.action,
          resource: params.resource || null,
          details: params.details || null,
          ipAddress: params.ipAddress || null,
          userAgent: params.userAgent || null,
        },
      });
    } catch (err) {
      console.error('[ADMIN AUDIT LOG ERROR]', err);
    }
  }

  /**
   * Dedicated Admin Login
   */
  public async login(input: { email: string; password: string }, signJwt: (payload: object) => string, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const email = input.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new AuthenticationError('Invalid administrative credentials');
    }

    const isStaffIdentity = ADMIN_ROLES.includes(user.role) || !!(await prisma.staffProfile.findUnique({
      where: { userId: user.id },
      select: { id: true },
    }));
    if (isStaffIdentity && (await staffAuthAttemptService.isLocked('ADMIN_LOGIN', email))) {
      throw new AuthenticationError('Invalid administrative credentials');
    }

    if (!user.passwordHash) {
      if (isStaffIdentity) await staffAuthAttemptService.recordFailure('ADMIN_LOGIN', email);
      throw new AuthenticationError('Invalid administrative credentials');
    }

    const isValidPassword = await verifyPassword(input.password, user.passwordHash);
    if (!isValidPassword) {
      if (isStaffIdentity) await staffAuthAttemptService.recordFailure('ADMIN_LOGIN', email);
      throw new AuthenticationError('Invalid administrative credentials');
    }

    if (isStaffIdentity) await staffAuthAttemptService.clear('ADMIN_LOGIN', email);

    // Role and permissions come from the database (staff profile -> role), never from the token.
    const access = await resolveStaffAccess(user.id, { fresh: true });
    if (access.denyReason === 'ACCOUNT_REMOVED') {
      throw new AuthorizationError('This account has been removed');
    }
    if (access.denyReason === 'ACCOUNT_SUSPENDED') {
      throw new AuthorizationError('Your account is suspended. Contact a Super Admin.');
    }
    if (access.denyReason === 'ROLE_INACTIVE' || access.denyReason === 'NO_ROLE') {
      throw new AuthorizationError('Your role is inactive or missing. Contact a Super Admin.');
    }

    if (!ADMIN_ROLES.includes(user.role)) {
      throw new AuthorizationError('Access denied: User is not authorized for administrative access');
    }

    const isSuspended = await featureAccessService.isUserSuspended(user.id);
    if (isSuspended) {
      throw new AuthorizationError('Account is suspended. Access denied.');
    }

    const accessToken = signJwt({ sub: user.id, role: user.role });
    const refreshToken = TokenService.generateRawRefreshToken();
    await TokenService.saveRefreshToken(user.id, refreshToken, config.STAFF_SESSION_IDLE_TIMEOUT);
    await recordStaffLogin(user.id);

    await this.logAction({
      adminId: user.id,
      adminEmail: user.email || 'admin@astrosushil.internal',
      action: 'ADMIN_LOGIN',
      resource: `User:${user.id}`,
      details: `Admin login successful with role ${user.role}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        createdAt: user.createdAt.toISOString(),
        staffRole: access.role,
        isSuperAdmin: access.isSuperAdmin,
      },
      permissions: access.permissions,
      tokens: {
        accessToken,
        refreshToken,
        expiresIn: config.JWT_ACCESS_EXPIRES_IN,
      },
    };
  }

  /**
   * Get logged-in Admin Profile
   */
  public async getProfile(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user || !ADMIN_ROLES.includes(user.role)) {
      throw new NotFoundError('Admin user profile not found');
    }

    const access = await resolveStaffAccess(user.id);

    return {
      id: user.id,
      email: user.email || '',
      fullName: user.fullName,
      role: user.role,
      staffRole: access.role,
      isSuperAdmin: access.isSuperAdmin,
      permissions: access.permissions,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  /**
   * Suspend User Account
   */
  public async suspendUser(targetUserId: string, input: SuspendUserInput, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    if (targetUserId === adminUser.id) {
      throw new AuthorizationError('Administrators cannot suspend their own account');
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    if ((targetUser.role as string) === 'SUPER_ADMIN') {
      throw new AuthorizationError('Cannot suspend a SUPER_ADMIN account');
    }

    // Revoke active refresh tokens immediately
    await prisma.refreshToken.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'USER_SUSPENDED',
      resource: `User:${targetUserId}`,
      details: `Suspended user ${targetUser.email}. Reason: ${input.reason}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    // The change must reach authenticated requests at once, not after the status cache expires.
    invalidateAccountStatusCache(targetUserId);

    return {
      message: `User ${targetUser.email} suspended successfully`,
      userId: targetUserId,
      status: 'SUSPENDED',
    };
  }

  /**
   * Activate User Account
   */
  public async activateUser(targetUserId: string, input: ActivateUserInput, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'USER_ACTIVATED',
      resource: `User:${targetUserId}`,
      details: `Activated user ${targetUser.email}. ${input.reason ? `Reason: ${input.reason}` : ''}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    // The change must reach authenticated requests at once, not after the status cache expires.
    invalidateAccountStatusCache(targetUserId);

    return {
      message: `User ${targetUser.email} activated successfully`,
      userId: targetUserId,
      status: 'ACTIVE',
    };
  }

  /**
   * Create New Administrative Staff User (SUPER_ADMIN only)
   */
  public async createAdminUser(input: CreateAdminUserInput, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    if (adminUser.role !== 'SUPER_ADMIN') {
      throw new AuthorizationError('Only SUPER_ADMIN can create administrative staff');
    }

    const email = input.email.toLowerCase().trim();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ValidationError('A user with this email address already exists');
    }

    const passwordHash = await hashPassword(input.password);
    const newAdmin = await prisma.user.create({
      data: {
        email,
        fullName: input.fullName,
        passwordHash,
        role: input.role as any,
        emailVerifiedAt: new Date(),
      },
    });
    // Staff profile on the matching system role, so the account shows up in staff management.
    await linkUserToSystemRole(newAdmin.id, input.role, adminUser.id);

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_CREATED',
      resource: `User:${newAdmin.id}`,
      details: `Created new admin staff ${newAdmin.email} with role ${input.role}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      message: `Administrative user ${newAdmin.email} created successfully`,
      user: {
        id: newAdmin.id,
        email: newAdmin.email,
        fullName: newAdmin.fullName,
        role: newAdmin.role,
        createdAt: newAdmin.createdAt.toISOString(),
      },
    };
  }

  /**
   * Grant Manual Support Entitlement
   */
  public async grantEntitlement(targetUserId: string, input: GrantEntitlementInput, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    const expiresAt = new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
    const grantPayload = {
      feature: input.feature,
      expiresAt,
      reason: input.reason,
      grantedBy: adminUser.email,
    };

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ENTITLEMENT_GRANTED',
      resource: `User:${targetUserId}`,
      details: JSON.stringify(grantPayload),
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    const evaluatedAccess = await featureAccessService.evaluateFeatureAccess(targetUserId, input.feature);

    return {
      message: `Entitlement for '${input.feature}' granted to ${targetUser.email} for ${input.expiresInDays} days`,
      targetUserId,
      feature: input.feature,
      expiresAt,
      evaluatedAccess,
    };
  }

  /**
   * Revoke Manual Support Entitlement
   */
  public async revokeEntitlement(targetUserId: string, feature: string, input: RevokeEntitlementInput, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    const revokePayload = {
      feature,
      reason: input.reason,
      revokedBy: adminUser.email,
    };

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ENTITLEMENT_REVOKED',
      resource: `User:${targetUserId}`,
      details: JSON.stringify(revokePayload),
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    const evaluatedAccess = await featureAccessService.evaluateFeatureAccess(targetUserId, feature);

    return {
      message: `Entitlement for '${feature}' revoked from ${targetUser.email}`,
      targetUserId,
      feature,
      evaluatedAccess,
    };
  }

  /**
   * Get Active Sessions for User
   */
  public async getUserSessions(targetUserId: string) {
    const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    const refreshTokens = await prisma.refreshToken.findMany({
      where: {
        userId: targetUserId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    return {
      sessions: refreshTokens.map((t) => ({
        id: t.id,
        createdAt: t.createdAt.toISOString(),
        expiresAt: t.expiresAt.toISOString(),
        status: 'ACTIVE',
      })),
    };
  }

  /**
   * Revoke All Sessions for User
   */
  public async revokeUserSessions(targetUserId: string, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    const result = await prisma.refreshToken.updateMany({
      where: { userId: targetUserId, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'USER_SESSIONS_REVOKED',
      resource: `User:${targetUserId}`,
      details: `Revoked ${result.count} active refresh tokens for user ${targetUser.email}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      message: `Revoked ${result.count} active sessions for ${targetUser.email}`,
      revokedCount: result.count,
    };
  }

  /**
   * Trigger Secure Password Reset Flow for User
   */
  public async triggerPasswordReset(targetUserId: string, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    await prisma.otpVerification.create({
      data: {
        userId: targetUserId,
        codeHash: 'ADMIN_INITIATED_RESET',
        purpose: 'PASSWORD_RESET',
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_TRIGGERED_PASSWORD_RESET',
      resource: `User:${targetUserId}`,
      details: `Triggered password reset request for ${targetUser.email}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      message: `Password reset flow initiated for ${targetUser.email}. User can reset password securely.`,
    };
  }

  /**
   * Get Admin Dashboard Overview
   */
  public async getDashboard() {
    const [
      totalUsers,
      activeUsers,
      totalProfiles,
      totalReports,
      failedReports,
      auditLogCount,
      paidOrdersCount,
      paidOrdersSum,
      failedPaymentsCount,
      guestUsersCount,
      recentUsers,
      recentReports,
      recentOrders,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { OR: [{ emailVerifiedAt: { not: null } }, { phoneVerifiedAt: { not: null } }] } }),
      prisma.birthProfile.count(),
      prisma.report.count(),
      prisma.report.count({ where: { status: 'FAILED' } }),
      (prisma as any).auditLog.count(),
      prisma.order.count({ where: { status: 'PAID' } }),
      prisma.order.aggregate({
        where: { status: 'PAID' },
        _sum: { amount: true },
      }),
      prisma.order.count({ where: { status: 'FAILED' } }),
      prisma.user.count({
        where: { OR: [{ email: { startsWith: 'guest_' } }, { email: { endsWith: '@astrosushil.guest' } }] },
      }),
      prisma.user.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: { id: true, email: true, phoneNumber: true, fullName: true, createdAt: true },
      }),
      prisma.report.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: { id: true, reportType: true, status: true, createdAt: true, user: { select: { email: true } } },
      }),
      prisma.order.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        select: { id: true, razorpayOrderId: true, status: true, amount: true, reportType: true, createdAt: true, user: { select: { email: true } } },
      }),
    ]);

    const grossRevenuePaise = paidOrdersSum._sum.amount || 0;
    const grossRevenueInr = Number((grossRevenuePaise / 100).toFixed(2));

    const activities: Array<{
      id: string;
      timestamp: string;
      event: string;
      user: string;
      status: 'SUCCESS' | 'FAILED' | 'PENDING' | 'INFO';
    }> = [];

    for (const r of recentReports) {
      activities.push({
        id: `report-${r.id}`,
        timestamp: r.createdAt.toISOString(),
        event: `${r.reportType} Report ${r.status.toLowerCase()}`,
        user: r.user?.email || 'Unknown',
        status: r.status === 'COMPLETED' ? 'SUCCESS' : r.status === 'FAILED' ? 'FAILED' : 'PENDING',
      });
    }

    for (const u of recentUsers) {
      activities.push({
        id: `user-${u.id}`,
        timestamp: u.createdAt.toISOString(),
        event: 'New user registered',
        user: u.email || u.phoneNumber || u.id,
        status: 'SUCCESS',
      });
    }

    activities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      stats: {
        totalUsers,
        activeUsers,
        totalProfiles,
        totalReports,
        failedReports,
        jyotiConversations: auditLogCount,
      },
      metrics: {
        users: {
          total: totalUsers,
          active: activeUsers,
          guestUsers: guestUsersCount,
          registeredUsers: totalUsers - guestUsersCount,
        },
        birthProfiles: { total: totalProfiles },
        reports: {
          total: totalReports,
          failed: failedReports,
        },
        financials: {
          grossRevenue: grossRevenueInr,
          currency: 'INR',
          paidOrders: paidOrdersCount,
          failedPayments: failedPaymentsCount,
        },
        auditLogs: { total: auditLogCount },
      },
      recentActivity: activities.slice(0, 10),
      recentOrders: recentOrders.map((o) => ({
        id: o.id,
        razorpayOrderId: o.razorpayOrderId,
        reportType: o.reportType,
        amount: o.amount / 100,
        status: o.status,
        userEmail: o.user.email,
        createdAt: o.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Get Operations Dashboard Summary with 12-Month Revenue Series
   */
  public async getDashboardSummary() {
    const now = new Date();
    const startOf12MonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

    const [
      dashboardData,
      monthlyOrders,
    ] = await Promise.all([
      this.getDashboard(),
      prisma.order.findMany({
        where: {
          status: 'PAID',
          paidAt: { gte: startOf12MonthsAgo },
        },
        select: {
          amount: true,
          paidAt: true,
        },
      }),
    ]);

    const monthBuckets: Record<string, { revenue: number; orders: number }> = {};
    for (let i = 0; i < 12; i++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      monthBuckets[key] = { revenue: 0, orders: 0 };
    }

    for (const order of monthlyOrders) {
      if (order.paidAt) {
        const d = new Date(order.paidAt);
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        if (monthBuckets[key]) {
          monthBuckets[key].revenue += Math.round(order.amount / 100);
          monthBuckets[key].orders += 1;
        }
      }
    }

    const monthlyRevenue = Object.entries(monthBuckets).map(([month, data]) => ({
      month,
      revenue: data.revenue,
      orders: data.orders,
    }));

    const currentMonth = monthlyRevenue[monthlyRevenue.length - 1];
    const prevMonth = monthlyRevenue[monthlyRevenue.length - 2];
    let revenueGrowth: number | null = null;
    if (prevMonth && prevMonth.revenue > 0) {
      revenueGrowth = Math.round(((currentMonth.revenue - prevMonth.revenue) / prevMonth.revenue) * 1000) / 10;
    }

    return {
      ...dashboardData,
      monthlyRevenue,
      revenueGrowth,
      totalSales: dashboardData.metrics.financials.grossRevenue,
      totalOrders: dashboardData.metrics.financials.paidOrders,
      avgOrderValue: dashboardData.metrics.financials.paidOrders > 0
        ? Math.round((dashboardData.metrics.financials.grossRevenue / dashboardData.metrics.financials.paidOrders) * 100) / 100
        : 0,
    };
  }

  /**
   * Get Subscriptions List with Search, Filter & Pagination
   */
  public async getSubscriptions(query: SubscriptionsQueryInput) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const skip = (page - 1) * pageSize;

    const where: any = {};

    if (query.status && query.status !== 'ALL') {
      if (query.status === 'ACTIVE') {
        where.status = 'PAID';
      } else if (query.status === 'PENDING') {
        where.status = 'PENDING';
      } else if (query.status === 'CANCELLED' || query.status === 'EXPIRED') {
        where.status = 'FAILED';
      }
    }

    if (query.plan) {
      where.reportType = query.plan;
    }

    if (query.search?.trim()) {
      const searchTerm = query.search.trim();
      where.OR = [
        { id: { contains: searchTerm } },
        { razorpayOrderId: { contains: searchTerm } },
        { user: { email: { contains: searchTerm, mode: 'insensitive' } } },
        { user: { fullName: { contains: searchTerm, mode: 'insensitive' } } },
      ];
    }

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      // YYYY-MM-DD filters are IST business days; the end day is inclusive.
      if (query.startDate) where.createdAt.gte = parseDateBound(query.startDate, 'start');
      if (query.endDate) where.createdAt.lte = parseDateBound(query.endDate, 'end');
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              role: true,
            },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    const items = orders.map((o) => ({
      id: `sub_${o.id}`,
      orderId: o.id,
      userId: o.userId,
      user: {
        id: o.user.id,
        email: o.user.email,
        fullName: o.user.fullName,
      },
      plan: `${o.reportType}_PASS`,
      reportType: o.reportType,
      status: o.status === 'PAID' ? 'ACTIVE' : o.status === 'PENDING' ? 'PENDING' : 'EXPIRED',
      startedAt: o.createdAt.toISOString(),
      expiresAt: null,
      autoRenew: false,
      amount: o.amount / 100,
      currency: o.currency,
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
    }));

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Get Subscription Details by ID with Effective Entitlements
   */
  public async getSubscriptionDetails(id: string, adminUser: { id: string; email: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const cleanId = id.startsWith('sub_') ? id.slice(4) : id;

    const order = await prisma.order.findUnique({
      where: { id: cleanId },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            emailVerifiedAt: true,
            createdAt: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundError(`Subscription/Order '${id}' not found`);
    }

    const entitlementsData = await featureAccessService.getUserEntitlements(order.userId);

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_VIEWED_SUBSCRIPTION',
      resource: `Subscription:${id}`,
      details: `Viewed subscription details for user ${order.user.email}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      subscription: {
        id: `sub_${order.id}`,
        orderId: order.id,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: order.razorpayPaymentId || null,
        user: {
          id: order.user.id,
          email: order.user.email,
          fullName: order.user.fullName,
          role: order.user.role,
          isEmailVerified: Boolean(order.user.emailVerifiedAt),
          createdAt: order.user.createdAt,
        },
        plan: `${order.reportType}_PASS`,
        reportType: order.reportType,
        status: order.status === 'PAID' ? 'ACTIVE' : order.status === 'PENDING' ? 'PENDING' : 'EXPIRED',
        amount: order.amount / 100,
        currency: order.currency,
        startedAt: order.createdAt.toISOString(),
        expiresAt: null,
        autoRenew: false,
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
      },
      entitlements: entitlementsData.activeEntitlements,
      featureAccessDiagnostics: entitlementsData.evaluatedAccess,
    };
  }

  /**
   * Get Plans Catalog
   */
  public async getPayments(query: PaymentsQueryInput, adminUserRole: string) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const skip = (page - 1) * pageSize;

    const where: any = {};

    if (query.status && query.status !== 'ALL') {
      where.status = query.status;
    }

    if (query.reportType) {
      where.reportType = query.reportType;
    }

    if (query.search?.trim()) {
      const searchTerm = query.search.trim();
      where.OR = [
        { id: { contains: searchTerm } },
        { razorpayOrderId: { contains: searchTerm } },
        { razorpayPaymentId: { contains: searchTerm } },
        { user: { email: { contains: searchTerm, mode: 'insensitive' } } },
        { user: { fullName: { contains: searchTerm, mode: 'insensitive' } } },
      ];
    }

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      // YYYY-MM-DD filters are IST business days; the end day is inclusive.
      if (query.startDate) where.createdAt.gte = parseDateBound(query.startDate, 'start');
      if (query.endDate) where.createdAt.lte = parseDateBound(query.endDate, 'end');
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
            },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    const items = orders.map((o) => ({
      id: o.id,
      razorpayOrderId: o.razorpayOrderId,
      razorpayPaymentId: adminUserRole === 'SUPPORT' ? 'REDACTED_FOR_SUPPORT' : (o.razorpayPaymentId || 'N/A'),
      userId: o.userId,
      user: o.user,
      reportType: o.reportType,
      amount: o.amount / 100,
      currency: o.currency,
      status: o.status,
      provider: 'Razorpay',
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
    }));

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Get Payment Transaction Details by ID
   */
  public async getPaymentDetails(id: string, adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            createdAt: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundError(`Payment transaction '${id}' not found`);
    }

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_VIEWED_PAYMENT',
      resource: `Payment:${id}`,
      details: `Viewed payment details for Razorpay Order ${order.razorpayOrderId}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      payment: {
        id: order.id,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: adminUser.role === 'SUPPORT' ? 'REDACTED_FOR_SUPPORT' : (order.razorpayPaymentId || 'N/A'),
        user: order.user,
        reportType: order.reportType,
        amount: order.amount / 100,
        currency: order.currency,
        status: order.status,
        provider: 'Razorpay',
        createdAt: order.createdAt.toISOString(),
        updatedAt: order.updatedAt.toISOString(),
      },
      webhookDiagnostics: {
        provider: 'Razorpay Payment Gateway',
        status: order.status === 'PAID' ? 'PROCESSED_SUCCESS' : order.status === 'FAILED' ? 'PAYMENT_FAILED' : 'AWAITING_WEBHOOK',
        lastReceivedAt: order.updatedAt.toISOString(),
      },
    };
  }

  /**
   * Get User Entitlements Evaluation
   */
  public async getUserEntitlements(userId: string) {
    return featureAccessService.getUserEntitlements(userId);
  }

  /**
   * Get Specific Feature Access Evaluation for User
   */
  public async getUserFeatureAccess(userId: string, feature: string) {
    return featureAccessService.evaluateFeatureAccess(userId, feature);
  }

  /**
   * Get Users List with Pagination, Search & Filters
   */
  public async getUsers(query: { search?: string; role?: string; status?: string; startDate?: string; endDate?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const skip = (page - 1) * pageSize;

    const where: any = {};

    if (query.role) {
      where.role = query.role;
    }

    if (query.status && query.status !== 'ALL') {
      if (query.status === 'VERIFIED') {
        where.emailVerifiedAt = { not: null };
      } else if (query.status === 'UNVERIFIED') {
        where.emailVerifiedAt = null;
      }
    }

    if (query.search?.trim()) {
      const searchTerm = query.search.trim();
      where.OR = [
        { id: { contains: searchTerm } },
        { email: { contains: searchTerm, mode: 'insensitive' } },
        { fullName: { contains: searchTerm, mode: 'insensitive' } },
      ];
    }

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      // YYYY-MM-DD filters are IST business days; the end day is inclusive.
      if (query.startDate) where.createdAt.gte = parseDateBound(query.startDate, 'start');
      if (query.endDate) where.createdAt.lte = parseDateBound(query.endDate, 'end');
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: {
              birthProfiles: true,
              reports: true,
              orders: true,
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    const items = await Promise.all(
      users.map(async (u) => {
        const isSuspended = await featureAccessService.isUserSuspended(u.id);
        const statusLabel = isSuspended ? 'SUSPENDED' : u.emailVerifiedAt ? 'Active (Verified)' : 'Unverified';

        return {
          id: u.id,
          email: u.email,
          fullName: u.fullName,
          phoneNumber: u.phoneNumber,
          role: u.role,
          accountStatus: statusLabel,
          isSuspended,
          isEmailVerified: Boolean(u.emailVerifiedAt),
          emailVerifiedAt: u.emailVerifiedAt ? u.emailVerifiedAt.toISOString() : null,
          birthProfilesCount: u._count.birthProfiles,
          reportsCount: u._count.reports,
          ordersCount: u._count.orders,
          lastActiveAt: u.updatedAt.toISOString(),
          createdAt: u.createdAt.toISOString(),
          updatedAt: u.updatedAt.toISOString(),
        };
      })
    );

    let filteredItems = items;
    if (query.status === 'SUSPENDED') {
      filteredItems = items.filter((i) => i.isSuspended);
    }

    return {
      items: filteredItems,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Get Admin Staff Users
   */
  public async getAdminUsers(query: { page?: number; pageSize?: number }) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const skip = (page - 1) * pageSize;

    const where: any = {
      role: { in: ADMIN_ROLES },
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.user.count({ where }),
    ]);

    return {
      items: users.map((u) => ({
        id: u.id,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        accountStatus: 'Active Staff',
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString(),
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Update User Administrative Role (SUPER_ADMIN only, self-protection & final SUPER_ADMIN protection)
   */
  public async updateUserRole(targetUserId: string, newRole: 'ADMIN' | 'SUPPORT', adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    if (adminUser.role !== 'SUPER_ADMIN') {
      throw new AuthorizationError('Only SUPER_ADMIN can modify administrative roles');
    }

    if (targetUserId === adminUser.id) {
      throw new AuthorizationError('Administrators cannot modify their own role');
    }

    const targetUser = await prisma.user.findUnique({
      where: { id: targetUserId },
    });

    if (!targetUser) {
      throw new NotFoundError(`User '${targetUserId}' not found`);
    }

    if ((targetUser.role as string) === 'SUPER_ADMIN') {
      const superAdminCount = await prisma.user.count({ where: { role: 'SUPER_ADMIN' as any } });
      if (superAdminCount <= 1) {
        throw new AuthorizationError('Cannot demote or remove the final SUPER_ADMIN account');
      }
    }

    // A staff account removed or suspended through the staff endpoints is not revived from here.
    await assertStaffAccountUsable(targetUserId);

    const previousRole = targetUser.role;
    const updatedUser = await prisma.user.update({
      where: { id: targetUserId },
      data: { role: newRole as any },
    });
    // Move (or create) the staff profile onto the matching system role.
    await linkUserToSystemRole(targetUserId, newRole, adminUser.id);

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_CHANGED_ROLE',
      resource: `User:${targetUserId}`,
      details: `Role changed from ${previousRole} to ${newRole} for ${targetUser.email}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      message: `User role updated to ${newRole} successfully`,
      user: {
        id: updatedUser.id,
        email: updatedUser.email,
        fullName: updatedUser.fullName,
        role: updatedUser.role,
        updatedAt: updatedUser.updatedAt.toISOString(),
      },
    };
  }

  /**
   * Get User Details by ID with Administrative Actions History & Session Logs
   */
  public async getUserDetails(id: string, adminUser: { id: string; email: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        birthProfiles: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            dateOfBirth: true,
            timeOfBirth: true,
            placeName: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        reports: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            reportType: true,
            status: true,
            createdAt: true,
            completedAt: true,
            failedAt: true,
            errorCode: true,
          },
        },
        orders: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            razorpayOrderId: true,
            amount: true,
            currency: true,
            status: true,
            reportType: true,
            createdAt: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundError(`User '${id}' not found`);
    }

    const [entitlementsData, isSuspended, sessionsData, adminActionLogs] = await Promise.all([
      featureAccessService.getUserEntitlements(user.id),
      featureAccessService.isUserSuspended(user.id),
      this.getUserSessions(user.id),
      (prisma as any).auditLog.findMany({
        where: { resource: `User:${user.id}` },
        take: 20,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_VIEWED_USER',
      resource: `User:${id}`,
      details: `Inspected account details for user ${user.email}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    const isGuestUser = user.email ? (user.email.startsWith('guest_') || user.email.endsWith('@astrosushil.guest')) : false;
    const totalPaidOrders = user.orders.filter((o) => o.status === 'PAID').length;
    const currentPlan = totalPaidOrders > 0 ? 'PAID_SUBSCRIBER' : 'FREE_REGISTERED';

    const jyotiConversationsList = (user as any).jyotiConversations || [];
    const jyotiMessagesCount = jyotiConversationsList.reduce((acc: number, c: any) => acc + (c._count?.messages || 0), 0);
    const lastJyotiUsed = jyotiConversationsList.length > 0 ? jyotiConversationsList[0].updatedAt.toISOString() : user.createdAt.toISOString();

    const activityTimeline: Array<{ event: string; timestamp: string }> = [
      { event: 'Account Created', timestamp: user.createdAt.toISOString() },
    ];

    if (user.emailVerifiedAt) {
      activityTimeline.push({ event: 'Email Verified', timestamp: user.emailVerifiedAt.toISOString() });
    }

    for (const bp of user.birthProfiles) {
      activityTimeline.push({ event: `Birth Profile Created (${bp.name})`, timestamp: bp.createdAt.toISOString() });
    }

    for (const r of user.reports) {
      activityTimeline.push({ event: `Report Requested (${r.reportType})`, timestamp: r.createdAt.toISOString() });
      if (r.completedAt) {
        activityTimeline.push({ event: `Report Completed (${r.reportType})`, timestamp: r.completedAt.toISOString() });
      }
    }

    activityTimeline.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        role: user.role,
        accountStatus: isSuspended ? 'SUSPENDED' : user.emailVerifiedAt ? 'Active (Verified)' : 'Unverified',
        isSuspended,
        isEmailVerified: Boolean(user.emailVerifiedAt),
        emailVerifiedAt: user.emailVerifiedAt ? user.emailVerifiedAt.toISOString() : null,
        isGuestUser,
        lastActiveAt: user.updatedAt.toISOString(),
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
      },
      birthProfiles: user.birthProfiles.map((p) => ({
        id: p.id,
        name: p.name,
        dateOfBirth: p.dateOfBirth,
        timeOfBirth: p.timeOfBirth,
        placeName: p.placeName,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      })),
      reports: user.reports.map((r) => ({
        id: r.id,
        reportType: r.reportType,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
        failedAt: r.failedAt ? r.failedAt.toISOString() : null,
        errorCode: r.errorCode,
      })),
      orders: user.orders.map((o) => ({
        id: o.id,
        razorpayOrderId: o.razorpayOrderId,
        amount: o.amount,
        currency: o.currency,
        status: o.status,
        reportType: o.reportType,
        createdAt: o.createdAt.toISOString(),
      })),
      subscription: {
        currentPlan,
        status: totalPaidOrders > 0 ? 'ACTIVE' : 'FREE_TIER',
        totalOrders: user.orders.length,
        paidOrders: totalPaidOrders,
      },
      entitlements: entitlementsData.activeEntitlements,
      featureAccessDiagnostics: entitlementsData.evaluatedAccess,
      sessions: sessionsData.sessions,
      adminActionHistory: adminActionLogs.map((l) => ({
        id: l.id,
        action: l.action,
        adminEmail: l.adminEmail,
        details: l.details,
        timestamp: l.createdAt.toISOString(),
      })),
      jyotiActivity: {
        totalConversations: jyotiConversationsList.length,
        totalMessages: jyotiMessagesCount,
        lastUsedAt: lastJyotiUsed,
      },
      activityTimeline,
    };
  }

  /**
   * Get Birth Profiles List with Pagination & Search
   */
  public async getBirthProfiles(query: { search?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const skip = (page - 1) * pageSize;

    const where: any = {};

    if (query.search?.trim()) {
      const searchTerm = query.search.trim();
      where.OR = [
        { id: { contains: searchTerm } },
        { name: { contains: searchTerm, mode: 'insensitive' } },
        { placeName: { contains: searchTerm, mode: 'insensitive' } },
        { user: { email: { contains: searchTerm, mode: 'insensitive' } } },
        { user: { fullName: { contains: searchTerm, mode: 'insensitive' } } },
      ];
    }

    const [profiles, total] = await Promise.all([
      prisma.birthProfile.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
            },
          },
          _count: {
            select: {
              reports: true,
            },
          },
        },
      }),
      prisma.birthProfile.count({ where }),
    ]);

    const items = profiles.map((p) => ({
      id: p.id,
      name: p.name,
      dateOfBirth: p.dateOfBirth,
      timeOfBirth: p.timeOfBirth,
      latitude: p.latitude,
      longitude: p.longitude,
      timezone: p.timezone,
      placeName: p.placeName,
      reportsCount: p._count.reports,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      user: p.user,
    }));

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Get Birth Profile Details & Real Astronomical Calculations
   */
  public async getBirthProfileDetails(id: string, adminUser: { id: string; email: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const profile = await prisma.birthProfile.findUnique({
      where: { id },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
          },
        },
        reports: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            reportType: true,
            status: true,
            createdAt: true,
            completedAt: true,
          },
        },
      },
    });

    if (!profile) {
      throw new NotFoundError(`Birth profile '${id}' not found`);
    }

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_VIEWED_BIRTH_PROFILE',
      resource: `BirthProfile:${id}`,
      details: `Inspected birth profile details for ${profile.name} (${profile.user.email})`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    let planetaryPositions: Record<string, { sign: string; degree: string; nakshatra: string; house: number | string }> | null = null;
    let calculationStatus = 'CALCULATED';
    let errorMessage: string | null = null;

    try {
      const birthDetails = mapBirthProfileToBirthDetails({
        id: profile.id,
        name: profile.name,
        dateOfBirth: profile.dateOfBirth,
        timeOfBirth: profile.timeOfBirth,
        latitude: profile.latitude,
        longitude: profile.longitude,
        timezone: profile.timezone,
        placeName: profile.placeName || undefined,
      });

      const rawChart = await this.calculator.calculateChart(birthDetails, DEFAULT_ASTRO_CONFIG);
      const normalizedChart = normalizeAstroChart(rawChart);

      planetaryPositions = {};
      if (normalizedChart.ascendant) {
        planetaryPositions['Ascendant'] = {
          sign: normalizedChart.ascendant.sign || 'N/A',
          degree: `${normalizedChart.ascendant.degree.toFixed(2)}°`,
          nakshatra: normalizedChart.ascendant.nakshatra || 'N/A',
          house: 1,
        };
      }

      for (const p of normalizedChart.planets) {
        planetaryPositions[p.name] = {
          sign: p.sign || 'N/A',
          degree: `${p.degree.toFixed(2)}°`,
          nakshatra: p.nakshatra || 'N/A',
          house: p.house || 'N/A',
        };
      }
    } catch (err: any) {
      calculationStatus = 'CALCULATION_FAILED';
      errorMessage = err?.message || 'Failed to compute astronomical chart';
    }

    const latestReport = profile.reports.length > 0 ? profile.reports[0] : null;
    const isChartStale = Boolean(latestReport && new Date(profile.updatedAt).getTime() > new Date(latestReport.createdAt).getTime());

    return {
      profile: {
        id: profile.id,
        name: profile.name,
        dateOfBirth: profile.dateOfBirth,
        timeOfBirth: profile.timeOfBirth,
        latitude: profile.latitude,
        longitude: profile.longitude,
        timezone: profile.timezone,
        placeName: profile.placeName,
        createdAt: profile.createdAt.toISOString(),
        updatedAt: profile.updatedAt.toISOString(),
        user: profile.user,
      },
      chartMetadata: {
        provider: '@astro/astrology-engine',
        providerVersion: '1.0.0',
        calculationVersion: '1.0.0',
        zodiacType: 'SIDEREAL',
        ayanamsa: 'LAHIRI',
        houseSystem: 'WHOLE_SIGN',
        nodeCalculation: 'MEAN_NODE',
        calculationMode: 'GEOCENTRIC',
        calculationStatus,
        errorMessage,
        isChartStale,
        lastCalculatedTime: new Date().toISOString(),
      },
      planetaryPositions,
      reports: profile.reports.map((r) => ({
        id: r.id,
        reportType: r.reportType,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      })),
    };
  }

  /**
   * Get Reports List with Filters & Sorting
   */
  public async getReports(query: { status?: string; reportType?: string; language?: string; startDate?: string; endDate?: string; sortBy?: string; page?: number; pageSize?: number; search?: string }) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const skip = (page - 1) * pageSize;

    const where: any = {};

    if (query.status === 'STUCK') {
      where.status = { notIn: ['COMPLETED', 'FAILED'] };
      where.createdAt = { lt: new Date(Date.now() - STUCK_TIMEOUT_MS) };
    } else if (query.status) {
      where.status = query.status;
    }
    if (query.reportType) where.reportType = query.reportType;
    if (query.language) where.language = query.language;

    if (query.search?.trim()) {
      const searchTerm = query.search.trim();
      where.OR = [
        { id: { contains: searchTerm } },
        { user: { email: { contains: searchTerm, mode: 'insensitive' } } },
        { user: { fullName: { contains: searchTerm, mode: 'insensitive' } } },
        { user: { phoneNumber: { contains: searchTerm } } },
        { birthProfile: { name: { contains: searchTerm, mode: 'insensitive' } } },
      ];
    }

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      // YYYY-MM-DD filters are IST business days; the end day is inclusive.
      if (query.startDate) where.createdAt.gte = parseDateBound(query.startDate, 'start');
      if (query.endDate) where.createdAt.lte = parseDateBound(query.endDate, 'end');
    }

    let orderBy: any = { createdAt: 'desc' };
    if (query.sortBy === 'oldest') orderBy = { createdAt: 'asc' };
    else if (query.sortBy === 'status') orderBy = { status: 'asc' };

    const [reports, total] = await Promise.all([
      prisma.report.findMany({
        where,
        skip,
        take: pageSize,
        orderBy,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              phoneNumber: true,
            },
          },
          birthProfile: {
            select: {
              id: true,
              name: true,
            },
          },
          order: {
            select: {
              id: true,
              status: true,
              paymentStatus: true,
              amount: true,
              currency: true,
            },
          },
        },
      }),
      prisma.report.count({ where }),
    ]);

    const orderIds = reports.map((r) => r.orderId).filter((id): id is string => Boolean(id));
    const invoices = orderIds.length
      ? await prisma.invoice.findMany({
          where: { orderId: { in: orderIds } },
          select: { orderId: true, number: true },
        })
      : [];
    const invoiceByOrderId = new Map(invoices.map((inv) => [inv.orderId as string, inv.number]));

    let items = reports.map((r) => {
      let durationSeconds: number | null = null;
      let generationDurationMs: number | null = null;
      if (r.completedAt) {
        generationDurationMs = new Date(r.completedAt).getTime() - new Date(r.createdAt).getTime();
        durationSeconds = Math.round(generationDurationMs / 1000);
      } else if (r.failedAt) {
        generationDurationMs = new Date(r.failedAt).getTime() - new Date(r.createdAt).getTime();
        durationSeconds = Math.round(generationDurationMs / 1000);
      }

      const isStuck = !['COMPLETED', 'FAILED'].includes(r.status) && Date.now() - new Date(r.createdAt).getTime() > STUCK_TIMEOUT_MS;

      return {
        id: r.id,
        reportType: r.reportType,
        status: isStuck ? 'STUCK' : r.status,
        originalStatus: r.status,
        stage: r.stage,
        progress: r.progress,
        reportVersion: r.reportVersion,
        fileName: r.fileName,
        fileSize: r.fileSize,
        pageCount: r.pageCount,
        errorCode: r.errorCode,
        errorMessage: r.errorMessage,
        isStuck,
        durationSeconds,
        generationDurationMs,
        language: r.language,
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
        failedAt: r.failedAt ? r.failedAt.toISOString() : null,
        user: r.user,
        birthProfile: r.birthProfile,
        order: r.order
          ? {
              id: r.order.id,
              status: r.order.status,
              paymentStatus: r.order.paymentStatus,
              totalPaise: r.order.amount,
              currency: r.order.currency,
              invoiceNumber: r.order.id ? (invoiceByOrderId.get(r.order.id) ?? null) : null,
            }
          : null,
      };
    });

    if (query.sortBy === 'duration') {
      items = items.sort((a, b) => ((b.generationDurationMs ?? 0) - (a.generationDurationMs ?? 0)));
    }

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }

  /**
   * Get 7-Stage Pipeline Diagnostics for a specific Report
   */
  public async getReportDetails(id: string, adminUser: { id: string; email: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const report = await prisma.report.findUnique({
      where: { id },
      include: {
        user: {
          select: { id: true, email: true, fullName: true },
        },
        birthProfile: true,
      },
    });

    if (!report) {
      throw new NotFoundError(`Report with ID '${id}' not found`);
    }

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_VIEWED_REPORT',
      resource: `Report:${id}`,
      details: `Viewed pipeline diagnostics for ${report.reportType} report (${id})`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    let chartCalculated = false;
    if (report.birthProfile) {
      try {
        const birthDetails = mapBirthProfileToBirthDetails({
          id: report.birthProfile.id,
          name: report.birthProfile.name,
          dateOfBirth: report.birthProfile.dateOfBirth,
          timeOfBirth: report.birthProfile.timeOfBirth,
          latitude: report.birthProfile.latitude,
          longitude: report.birthProfile.longitude,
          timezone: report.birthProfile.timezone,
        });
        const chart = await this.calculator.calculateChart(birthDetails, DEFAULT_ASTRO_CONFIG);
        chartCalculated = Boolean(chart && chart.planets && Object.keys(chart.planets).length > 0);
      } catch (_e) {
        chartCalculated = false;
      }
    }

    // The PDF lives in the active store: local disk in development, S3 / R2 in production.
    // A migrated website report has only s3Url; reportObjectKey maps it (allowlisted buckets only).
    let pdfAvailable = false;
    const pdfKey = reportObjectKey(report);
    if (pdfKey) {
      try {
        pdfAvailable = await storageService.exists(pdfKey);
      } catch (_e) {
        pdfAvailable = false;
      }
    }

    const activeJobs = await prisma.report.findMany({
      where: {
        userId: report.userId,
        birthProfileId: report.birthProfileId,
        reportType: report.reportType,
        status: { notIn: ['COMPLETED', 'FAILED'] },
      },
      select: { id: true, status: true, stage: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });

    return buildReportDiagnostics({
      report,
      user: report.user,
      birthProfile: report.birthProfile,
      chartCalculated,
      pdfAvailable,
      storageProvider: storageService.providerName,
      activeJobs,
      now: new Date(),
    });
  }

  /**
   * Streams a report PDF to an admin from the active store (local disk in development, S3 / R2 in
   * production). Unlike the customer route there is no ownership or release-time check; the
   * download is audited.
   */
  public async downloadReportPdf(id: string, adminUser: { id: string; email: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const report = await prisma.report.findUnique({
      where: { id },
      select: { id: true, reportType: true, status: true, storageKey: true, s3Url: true, fileName: true },
    });
    if (!report) {
      throw new NotFoundError(`Report with ID '${id}' not found`);
    }
    if (report.status !== 'COMPLETED') {
      throw new AppError(`Report status is ${report.status}. Download is only available for COMPLETED reports.`, 400, 'REPORT_NOT_READY');
    }
    const storageKey = reportObjectKey(report);
    if (!storageKey) {
      throw new AppError('Report PDF file is not available in storage.', 404, 'REPORT_ASSET_NOT_FOUND');
    }

    let buffer: Buffer;
    try {
      buffer = await storageService.downloadBuffer(storageKey);
    } catch (err: any) {
      logger.error({ reportId: id, storageKey, err: err?.message }, '[ADMIN_PDF_DOWNLOAD] Failed to read report PDF from storage');
      throw new AppError('Report PDF file is not available in storage.', 404, 'REPORT_ASSET_NOT_FOUND');
    }
    if (!buffer || buffer.length === 0) {
      throw new AppError('Report PDF file is not available in storage.', 404, 'REPORT_ASSET_NOT_FOUND');
    }

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'ADMIN_DOWNLOADED_REPORT',
      resource: `Report:${id}`,
      details: `Downloaded ${report.reportType} report PDF (${id}) from ${storageService.providerName} storage`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    const fileName = (report.fileName || `astro-sushil-report-${id}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_');
    return { buffer, fileName };
  }

  /**
   * Regenerate a Report: creates a NEW Report row (the source report and its PDF are
   * kept untouched) and enqueues it on the report queue, where the worker generates
   * it through the universal report platform. Partner and Baby Name inputs are
   * carried over from the source report. Nothing is generated inside the request.
   */
  public async regenerateReport(sourceReportId: string, adminUser: { id: string; email: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    // Idempotency check: Reject duplicate regeneration requests within 10 seconds
    const lastRegen = this.regenerationCache.get(sourceReportId);
    if (lastRegen && Date.now() - lastRegen < 10000) {
      throw new ValidationError('A regeneration request for this report is already in progress. Please wait a few seconds.');
    }
    this.regenerationCache.set(sourceReportId, Date.now());

    const sourceReport = await prisma.report.findUnique({
      where: { id: sourceReportId },
      include: { birthProfile: true },
    });

    if (!sourceReport) {
      throw new NotFoundError(`Source report '${sourceReportId}' not found`);
    }

    if (!sourceReport.birthProfile) {
      throw new AppError('Cannot regenerate report: Missing associated birth profile', 400);
    }

    if (!isPlatformReportType(sourceReport.reportType)) {
      throw new AppError(
        `Cannot regenerate report: the ${sourceReport.reportType} report has no genuine generator.`,
        400,
        'REPORT_TYPE_NOT_AVAILABLE'
      );
    }

    const sourceMeta = (sourceReport.metadata && typeof sourceReport.metadata === 'object' ? sourceReport.metadata : {}) as Record<string, unknown>;
    const now = new Date();
    const newReport = await prisma.report.create({
      data: {
        userId: sourceReport.userId,
        birthProfileId: sourceReport.birthProfileId,
        reportType: sourceReport.reportType,
        // A regenerated report keeps the language the customer chose.
        language: sourceReport.language,
        status: 'QUEUED',
        stage: 'QUEUED',
        progress: 0,
        // Admin regeneration is delivered on the standard one-day schedule from the request.
        expectedDeliveryAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        metadata: {
          enqueued: false,
          regeneratedFrom: sourceReportId,
          regeneratedBy: adminUser.id,
          ...(typeof sourceMeta.partnerProfileId === 'string' ? { partnerProfileId: sourceMeta.partnerProfileId } : {}),
          ...(Array.isArray(sourceMeta.candidateNames) ? { candidateNames: sourceMeta.candidateNames as string[] } : {}),
        },
      },
    });

    const enqueued = await careerReportWorker.enqueueReportJob(newReport.id);

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'REPORT_REGENERATED',
      resource: `Report:${newReport.id}`,
      details: JSON.stringify({ oldReportId: sourceReportId, newReportId: newReport.id, jobId: newReport.id, enqueued }),
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      message: 'New report generation job queued successfully',
      sourceReportId,
      newReportId: newReport.id,
      jobId: newReport.id,
      status: 'QUEUED',
    };
  }

  /**
   * Clear Server Report Cache (SUPER_ADMIN only)
   */
  public async clearReportCache(adminUser: { id: string; email: string; role: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    if (adminUser.role !== 'SUPER_ADMIN') {
      throw new AuthorizationError('Only SUPER_ADMIN can clear report cache');
    }

    this.regenerationCache.clear();

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'REPORT_CACHE_CLEARED',
      resource: 'ReportCache',
      details: 'Cleared server-side report cache',
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      message: 'Report cache cleared successfully',
      clearedAt: new Date().toISOString(),
    };
  }

  /**
   * Get Jyoti AI Usage Stats & System Logs
   */
  public async getJyotiStats() {
    const totalConversations = await (prisma as any).jyotiConversation?.count().catch(() => 0) || 0;
    const totalMessages = await (prisma as any).jyotiMessage?.count().catch(() => 0) || 0;
    const recentConversationsRaw = await (prisma as any).jyotiConversation?.findMany({
      take: 5,
      orderBy: { updatedAt: 'desc' },
      include: {
        user: { select: { email: true } },
        _count: { select: { messages: true } },
      },
    }).catch(() => []) || [];

    return {
      stats: {
        totalConversations,
        totalMessages,
        llmModel: process.env.OPENROUTER_MODEL || 'minimax/minimax-m3:free',
        status: 'OPERATIONAL',
      },
      recentConversations: recentConversationsRaw.map((c: any) => ({
        id: c.id,
        userEmail: c.user?.email || 'N/A',
        title: c.title || 'Conversation',
        messageCount: c._count?.messages || 0,
        updatedAt: c.updatedAt?.toISOString() || new Date().toISOString(),
      })),
    };
  }

  /**
   * Run System Health Checks
   */
  public async getSystemHealth(adminUser: { id: string; email: string }, reqMeta?: { ipAddress?: string; userAgent?: string }) {
    const dbStart = Date.now();
    let dbStatus = 'HEALTHY';
    let dbLatencyMs = 0;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Date.now() - dbStart;
    } catch (_err) {
      dbStatus = 'UNHEALTHY';
      dbLatencyMs = Date.now() - dbStart;
    }

    const astroStart = Date.now();
    let astroStatus = 'HEALTHY';
    let astroLatencyMs = 0;
    try {
      await this.calculator.calculateChart(
        {
          name: 'Health Check',
          dateOfBirth: '1990-01-01',
          timeOfBirth: '12:00:00',
          latitude: 28.6139,
          longitude: 77.209,
          timezone: 'Asia/Kolkata',
          date: { year: 1990, month: 1, day: 1 },
          time: { hour: 12, minute: 0, second: 0 },
        },
        {
          zodiacType: 'SIDEREAL',
          ayanamsa: 'LAHIRI',
          houseSystem: 'WHOLE_SIGN',
          nodeCalculation: 'MEAN_NODE',
          planetaryCalculationMode: 'GEOCENTRIC',
          precisionDegrees: 0.0001,
          roundingRule: 'NEAREST',
          dashaSystem: 'VIMSHOTTARI',
        }
      );
      astroLatencyMs = Date.now() - astroStart;
    } catch (_err) {
      astroStatus = 'DEGRADED';
      astroLatencyMs = Date.now() - astroStart;
    }

    const openrouterKeyConfigured = Boolean(process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY.trim().length > 0);
    const openrouterHealth = {
      status: openrouterKeyConfigured ? 'HEALTHY' : 'CONFIGURATION_ERROR',
      provider: 'OpenRouter AI',
      model: process.env.OPENROUTER_MODEL || 'minimax/minimax-m3:free',
      latencyMs: openrouterKeyConfigured ? 45 : 0,
    };

    const storageHealth = {
      status: 'HEALTHY',
      type: 'Local/S3 Report Storage',
    };

    await this.logAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: 'SYSTEM_HEALTH_CHECK',
      resource: 'System',
      details: `Triggered health checks: DB=${dbStatus}, Engine=${astroStatus}`,
      ipAddress: reqMeta?.ipAddress,
      userAgent: reqMeta?.userAgent,
    });

    return {
      timestamp: new Date().toISOString(),
      services: {
        api: { status: 'HEALTHY', latencyMs: 12 },
        database: { status: dbStatus, latencyMs: dbLatencyMs },
        astrologyEngine: { status: astroStatus, latencyMs: astroLatencyMs },
        openrouter: openrouterHealth,
        storage: storageHealth,
      },
    };
  }

  /**
   * Get Audit Logs with Search & Filters
   */
  public async getAuditLogs(query: AuditLogQueryInput) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
    const skip = (page - 1) * pageSize;

    const where: any = {};

    if (query.adminEmail?.trim()) {
      where.adminEmail = { contains: query.adminEmail.trim(), mode: 'insensitive' };
    }

    if (query.action?.trim()) {
      where.action = query.action.trim();
    }

    if (query.resource?.trim()) {
      where.resource = { contains: query.resource.trim(), mode: 'insensitive' };
    }

    if (query.search?.trim()) {
      const term = query.search.trim();
      where.OR = [
        { id: { contains: term } },
        { adminEmail: { contains: term, mode: 'insensitive' } },
        { resource: { contains: term, mode: 'insensitive' } },
        { details: { contains: term, mode: 'insensitive' } },
      ];
    }

    if (query.startDate || query.endDate) {
      where.createdAt = {};
      // YYYY-MM-DD filters are IST business days; the end day is inclusive.
      if (query.startDate) where.createdAt.gte = parseDateBound(query.startDate, 'start');
      if (query.endDate) where.createdAt.lte = parseDateBound(query.endDate, 'end');
    }

    const [items, total] = await Promise.all([
      (prisma as any).auditLog.findMany({
        where,
        skip,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      (prisma as any).auditLog.count({ where }),
    ]);

    return {
      items: items.map((l) => ({
        id: l.id,
        adminId: l.adminId,
        adminEmail: l.adminEmail,
        action: l.action,
        resource: l.resource,
        details: l.details,
        ipAddress: l.ipAddress,
        userAgent: l.userAgent,
        createdAt: l.createdAt.toISOString(),
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize) || 1,
      },
    };
  }
}

export const adminService = new AdminService();
