import 'package:url_launcher/url_launcher.dart';
import '../../../core/network/api_client.dart';
import '../models/webinar_models.dart';

class ZoomLaunchResult {
  final bool launched;
  final String? errorMessage;

  const ZoomLaunchResult({required this.launched, this.errorMessage});
}

class WebinarsService {
  final ApiClient _apiClient;

  WebinarsService({required ApiClient apiClient}) : _apiClient = apiClient;

  Future<PaginatedWebinars> fetchWebinars({
    int page = 1,
    int limit = 12,
    String? status,
    String? accessType,
    String? seriesId,
    String? search,
  }) async {
    final query = <String, dynamic>{'page': page, 'limit': limit};
    if (status != null && status.isNotEmpty) query['status'] = status;
    if (accessType != null && accessType.isNotEmpty) {
      query['accessType'] = accessType;
    }
    if (seriesId != null && seriesId.isNotEmpty) query['seriesId'] = seriesId;
    if (search != null && search.trim().isNotEmpty) {
      query['search'] = search.trim();
    }

    final response = await _apiClient.get('/webinars', queryParameters: query);
    final data = response['data'] as Map<String, dynamic>? ?? {};
    final items = (data['items'] as List<dynamic>? ?? [])
        .map((e) => WebinarModel.fromJson(e as Map<String, dynamic>))
        .toList();
    final pagination = data['pagination'] as Map<String, dynamic>? ?? {};

    return PaginatedWebinars(
      items: items,
      page: (pagination['page'] as num?)?.toInt() ?? page,
      limit: (pagination['limit'] as num?)?.toInt() ?? limit,
      total: (pagination['total'] as num?)?.toInt() ?? items.length,
      totalPages: (pagination['totalPages'] as num?)?.toInt() ?? 1,
    );
  }

  Future<List<WebinarSeriesModel>> fetchSeriesList(
      {int page = 1, int limit = 20}) async {
    final response = await _apiClient.get('/webinar-series',
        queryParameters: {'page': page, 'limit': limit});
    final data = response['data'] as Map<String, dynamic>? ?? {};
    final items = data['items'] as List<dynamic>? ?? [];
    return items
        .map((e) => WebinarSeriesModel.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<WebinarSeriesModel> fetchSeriesDetail(String idOrSlug) async {
    final response = await _apiClient.get('/webinar-series/$idOrSlug');
    final data = response['data'] as Map<String, dynamic>? ?? {};
    final seriesJson = data['series'] as Map<String, dynamic>? ?? {};
    return WebinarSeriesModel.fromJson(seriesJson);
  }

  Future<WebinarModel> fetchWebinarDetail(String idOrSlug,
      {required bool isAuthenticated}) async {
    final path = isAuthenticated
        ? '/users/me/webinars/$idOrSlug'
        : '/webinars/$idOrSlug';
    final response = await _apiClient.get(path);
    final data = response['data'] as Map<String, dynamic>? ?? {};
    final webinarJson = data['webinar'] as Map<String, dynamic>? ?? {};
    return WebinarModel.fromJson(webinarJson);
  }

  Future<PaginatedWebinars> fetchMyWebinars(
      {String? status, int page = 1, int limit = 30}) async {
    final query = <String, dynamic>{'page': page, 'limit': limit};
    if (status != null && status.isNotEmpty) query['status'] = status;

    final response =
        await _apiClient.get('/users/me/webinars', queryParameters: query);
    final data = response['data'] as Map<String, dynamic>? ?? {};
    final items = (data['items'] as List<dynamic>? ?? [])
        .map((e) => WebinarModel.fromJson(e as Map<String, dynamic>))
        .toList();
    final pagination = data['pagination'] as Map<String, dynamic>? ?? {};

    return PaginatedWebinars(
      items: items,
      page: (pagination['page'] as num?)?.toInt() ?? page,
      limit: (pagination['limit'] as num?)?.toInt() ?? limit,
      total: (pagination['total'] as num?)?.toInt() ?? items.length,
      totalPages: (pagination['totalPages'] as num?)?.toInt() ?? 1,
    );
  }

  Future<WebinarJoinResponse> requestJoinLink(String idOrSlug) async {
    final response = await _apiClient.get('/webinars/$idOrSlug/join');
    final data = response['data'] as Map<String, dynamic>? ?? {};
    return WebinarJoinResponse.fromJson(data);
  }

  Future<String> requestRecordingPlaybackUrl(
    String webinarIdOrSlug, {
    String? recordingId,
  }) async {
    final response = await _apiClient.get(
      '/webinars/$webinarIdOrSlug/recording',
      queryParameters:
          recordingId != null ? {'recordingId': recordingId} : null,
    );
    final data = response['data'] as Map<String, dynamic>? ?? {};
    final rec = data['recording'] as Map<String, dynamic>? ?? {};
    return (rec['playbackUrl'] ?? '').toString();
  }

  Future<Map<String, dynamic>> initiatePurchase(String idOrSlug,
      {String? idempotencyKey}) async {
    final response = await _apiClient.post(
      '/webinars/$idOrSlug/purchase',
      data: {
        if (idempotencyKey != null) 'idempotencyKey': idempotencyKey,
      },
    );
    return response['data'] as Map<String, dynamic>? ?? {};
  }

  Future<Map<String, dynamic>> verifyPayment({
    required String orderId,
    required String razorpayOrderId,
    required String razorpayPaymentId,
    required String razorpaySignature,
  }) async {
    return _apiClient.post(
      '/payments/verify',
      data: {
        'orderId': orderId,
        'razorpayOrderId': razorpayOrderId,
        'razorpayPaymentId': razorpayPaymentId,
        'razorpaySignature': razorpaySignature,
      },
    );
  }

  /// Launches a Zoom or recording URL externally, with browser fallback when
  /// the Zoom app is not installed.
  static Future<ZoomLaunchResult> launchExternalMeetingUrl(
    String rawUrl, {
    Future<bool> Function(Uri, {LaunchMode mode})? launcher,
  }) async {
    final trimmed = rawUrl.trim();
    if (trimmed.isEmpty) {
      return const ZoomLaunchResult(
          launched: false, errorMessage: 'Meeting link is not available.');
    }

    final uri = Uri.tryParse(trimmed);
    if (uri == null ||
        !uri.hasScheme ||
        (uri.scheme != 'https' && uri.scheme != 'http')) {
      return const ZoomLaunchResult(
          launched: false, errorMessage: 'Invalid meeting URL.');
    }

    final launchFn = launcher ?? launchUrl;

    try {
      final openedApp =
          await launchFn(uri, mode: LaunchMode.externalApplication);
      if (openedApp) return const ZoomLaunchResult(launched: true);
    } catch (_) {
      // Fall through to external browser fallback
    }

    try {
      final openedBrowser =
          await launchFn(uri, mode: LaunchMode.platformDefault);
      if (openedBrowser) return const ZoomLaunchResult(launched: true);
    } catch (_) {
      // Fall through to error
    }

    return const ZoomLaunchResult(
      launched: false,
      errorMessage:
          'Unable to open meeting link. Please ensure Zoom or a browser is installed.',
    );
  }
}
