import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../../core/auth/auth_required_gate.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_typography.dart';
import '../../auth/providers/auth_provider.dart';
import '../../reports/models/report_purchase_models.dart';
import '../../reports/services/razorpay_checkout_service.dart';
import '../models/webinar_models.dart';
import '../providers/webinars_provider.dart';
import '../services/webinars_service.dart';
import 'webinar_recording_screen.dart';
import 'webinar_series_detail_screen.dart';

class WebinarDetailScreen extends ConsumerStatefulWidget {
  final String idOrSlug;

  const WebinarDetailScreen({super.key, required this.idOrSlug});

  @override
  ConsumerState<WebinarDetailScreen> createState() =>
      _WebinarDetailScreenState();
}

class _WebinarDetailScreenState extends ConsumerState<WebinarDetailScreen> {
  final NativeRazorpayCheckoutService _razorpay =
      NativeRazorpayCheckoutService();

  WebinarModel? _webinar;
  bool _loading = true;
  String? _error;
  bool _actionBusy = false;
  String? _pendingOrderId;

  @override
  void initState() {
    super.initState();
    _loadDetail();
  }

  @override
  void dispose() {
    _razorpay.dispose();
    super.dispose();
  }

  Future<void> _loadDetail() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final isAuth = ref.read(authStateProvider).isAuthenticated;
      final detail = await ref.read(webinarsServiceProvider).fetchWebinarDetail(
            widget.idOrSlug,
            isAuthenticated: isAuth,
          );
      if (mounted) {
        setState(() {
          _webinar = detail;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  Future<void> _handleJoin() async {
    final webinar = _webinar;
    if (webinar == null) return;
    setState(() => _actionBusy = true);
    try {
      final joinData =
          await ref.read(webinarsServiceProvider).requestJoinLink(webinar.id);
      final res = await WebinarsService.launchExternalMeetingUrl(
          joinData.zoomMeetingUrl);
      if (!res.launched && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
              content: Text(res.errorMessage ?? 'Unable to open Zoom link')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString())),
        );
      }
    } finally {
      if (mounted) setState(() => _actionBusy = false);
    }
  }

  Future<void> _handlePurchase() async {
    final webinar = _webinar;
    if (webinar == null) return;
    final auth = ref.read(authStateProvider);
    if (!auth.isAuthenticated) {
      AuthRequiredGate.showAuthRequiredModal(
        context: context,
        featureTitle: webinar.title,
        onAuthenticated: _loadDetail,
      );
      return;
    }

    setState(() => _actionBusy = true);
    try {
      final data =
          await ref.read(webinarsServiceProvider).initiatePurchase(webinar.id);
      final orderMap = data['order'] as Map<String, dynamic>? ?? {};
      final paymentMap = data['payment'] as Map<String, dynamic>? ?? {};
      final orderId = (orderMap['orderId'] ?? orderMap['id'] ?? '').toString();
      _pendingOrderId = orderId;

      final paymentOrder = ReportPaymentOrder(
        orderId: orderId,
        razorpayOrderId:
            (paymentMap['razorpayOrderId'] ?? orderMap['razorpayOrderId'] ?? '')
                .toString(),
        amount: (orderMap['amount'] as num?)?.toInt() ?? webinar.pricePaise,
        subtotal: (orderMap['amount'] as num?)?.toInt() ?? webinar.pricePaise,
        taxAmount: 0,
        currency: (orderMap['currency'] ?? webinar.currency).toString(),
        status: 'PENDING',
        paymentStatus: 'PENDING',
        razorpayKey: (paymentMap['key'] ?? '').toString(),
      );

      _razorpay.init(
        onSuccess: ({
          required String razorpayOrderId,
          required String razorpayPaymentId,
          required String razorpaySignature,
        }) async {
          try {
            await ref.read(webinarsServiceProvider).verifyPayment(
                  orderId: _pendingOrderId ?? orderId,
                  razorpayOrderId: razorpayOrderId,
                  razorpayPaymentId: razorpayPaymentId,
                  razorpaySignature: razorpaySignature,
                );
            if (mounted) {
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(
                    content:
                        Text('Payment verified! Webinar access unlocked.')),
              );
              await _loadDetail();
            }
          } catch (verifyErr) {
            if (mounted) {
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(content: Text('Verification failed: $verifyErr')),
              );
            }
          } finally {
            if (mounted) setState(() => _actionBusy = false);
          }
        },
        onFailure: ({required String errorCode, required String errorMessage}) {
          if (mounted) {
            setState(() => _actionBusy = false);
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                  content: Text('Payment failed ($errorCode): $errorMessage')),
            );
          }
        },
        onCancel: () {
          if (mounted) {
            setState(() => _actionBusy = false);
            ScaffoldMessenger.of(context).showSnackBar(
              const SnackBar(content: Text('Payment cancelled.')),
            );
          }
        },
      );

      _razorpay.openCheckout(
        order: paymentOrder,
        reportTitle: webinar.title,
        userEmail: auth.user?.email,
        userContact: auth.user?.phoneNumber,
      );
    } catch (e) {
      if (mounted) {
        setState(() => _actionBusy = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Unable to start checkout: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAuth = ref.watch(authStateProvider).isAuthenticated;
    final webinar = _webinar;

    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: Text(webinar?.title ?? 'Webinar Details'),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null || webinar == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error ?? 'Webinar not found'),
                        const SizedBox(height: 12),
                        ElevatedButton(
                            onPressed: _loadDetail, child: const Text('Retry')),
                      ],
                    ),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _loadDetail,
                  child: ListView(
                    padding: const EdgeInsets.all(16),
                    children: [
                      if (webinar.bannerImageUrl != null &&
                          webinar.bannerImageUrl!.isNotEmpty)
                        ClipRRect(
                          borderRadius: BorderRadius.circular(16),
                          child: Image.network(
                            webinar.bannerImageUrl!,
                            height: 200,
                            width: double.infinity,
                            fit: BoxFit.cover,
                            errorBuilder: (_, __, ___) =>
                                const SizedBox.shrink(),
                          ),
                        ),
                      const SizedBox(height: 14),
                      Text(
                        webinar.title,
                        style: AppTypography.headlineLarge
                            .copyWith(color: AppColors.primary),
                      ),
                      const SizedBox(height: 6),
                      Text(webinar.shortDescription,
                          style: AppTypography.bodyMedium),
                      const SizedBox(height: 14),

                      // Metadata card
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: AppColors.cardSurface,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.cardBorder),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Schedule: ${DateFormat('EEE, d MMM yyyy · h:mm a').format(webinar.scheduledStartAt.toLocal())} (${webinar.timezone})',
                              style: AppTypography.bodySmall,
                            ),
                            const SizedBox(height: 6),
                            Text('Duration: ${webinar.durationMinutes} minutes',
                                style: AppTypography.bodySmall),
                            const SizedBox(height: 6),
                            Text('Speaker: ${webinar.speakerName}',
                                style: AppTypography.bodySmall),
                            if (webinar.speakerDescription != null &&
                                webinar.speakerDescription!.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(webinar.speakerDescription!,
                                  style: AppTypography.bodySmall),
                            ],
                            const SizedBox(height: 6),
                            Text(
                                'Access: ${webinar.formattedPrice} (${webinar.lifecycleStatus})',
                                style: AppTypography.titleSmall),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),

                      // Detailed description
                      Text('About This Webinar',
                          style: AppTypography.titleMedium
                              .copyWith(color: AppColors.primary)),
                      const SizedBox(height: 6),
                      Text(webinar.detailedDescription,
                          style: AppTypography.bodyMedium),
                      const SizedBox(height: 16),

                      // Series links
                      if (webinar.series.isNotEmpty) ...[
                        Text('Part of Series',
                            style: AppTypography.titleMedium
                                .copyWith(color: AppColors.primary)),
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 8,
                          children: [
                            for (final s in webinar.series)
                              ActionChip(
                                label: Text('${s.title} (#${s.sessionOrder})'),
                                onPressed: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(
                                      builder: (_) => WebinarSeriesDetailScreen(
                                          idOrSlug: s.id),
                                    ),
                                  );
                                },
                              ),
                          ],
                        ),
                        const SizedBox(height: 16),
                      ],

                      // Recordings
                      if (webinar.recordings.isNotEmpty) ...[
                        Text('Recordings',
                            style: AppTypography.titleMedium
                                .copyWith(color: AppColors.primary)),
                        const SizedBox(height: 8),
                        for (final rec in webinar.recordings)
                          Card(
                            child: ListTile(
                              leading: const Icon(Icons.play_circle_outline,
                                  color: AppColors.primary),
                              title: Text(rec.title),
                              subtitle: Text(rec.recordingType),
                              trailing: const Icon(Icons.chevron_right),
                              onTap: () {
                                Navigator.of(context).push(
                                  MaterialPageRoute(
                                    builder: (_) => WebinarRecordingScreen(
                                      webinarId: webinar.id,
                                      webinarTitle: webinar.title,
                                      recording: rec,
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
                        const SizedBox(height: 16),
                      ],

                      // Primary Action Button
                      if (webinar.isCancelled)
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: Colors.red.shade50,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Text('This webinar has been cancelled.'),
                        )
                      else if (!isAuth)
                        ElevatedButton(
                          onPressed: () {
                            AuthRequiredGate.showAuthRequiredModal(
                              context: context,
                              featureTitle: webinar.title,
                              onAuthenticated: _loadDetail,
                            );
                          },
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                          ),
                          child: Text(webinar.isFree
                              ? 'Login to Join Free'
                              : 'Login to Purchase (${webinar.formattedPrice})'),
                        )
                      else if (webinar.hasAccess && webinar.isJoinableLifecycle)
                        if (webinar.joinAvailability != null &&
                            !webinar.joinAvailability!.canJoin)
                          Container(
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: Colors.amber.shade50,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(webinar.joinAvailability!.message),
                          )
                        else
                          ElevatedButton.icon(
                            onPressed: _actionBusy ? null : _handleJoin,
                            icon: const Icon(Icons.videocam),
                            label: Text(
                                _actionBusy ? 'Opening Zoom…' : 'Join Webinar'),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: Colors.green.shade700,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 14),
                            ),
                          )
                      else if (!webinar.isFree && !webinar.hasAccess)
                        ElevatedButton.icon(
                          onPressed: _actionBusy ? null : _handlePurchase,
                          icon: const Icon(Icons.lock_open),
                          label: Text(_actionBusy
                              ? 'Processing…'
                              : 'Purchase Access (${webinar.formattedPrice})'),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: AppColors.primary,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 14),
                          ),
                        ),
                    ],
                  ),
                ),
    );
  }
}
