class WebinarJoinAvailability {
  final String status;
  final bool canJoin;
  final String opensAt;
  final String closesAt;
  final String message;

  const WebinarJoinAvailability({
    required this.status,
    required this.canJoin,
    required this.opensAt,
    required this.closesAt,
    required this.message,
  });

  factory WebinarJoinAvailability.fromJson(Map<String, dynamic> json) {
    return WebinarJoinAvailability(
      status: (json['status'] ?? 'UNAVAILABLE').toString(),
      canJoin: json['canJoin'] == true,
      opensAt: (json['opensAt'] ?? '').toString(),
      closesAt: (json['closesAt'] ?? '').toString(),
      message: (json['message'] ?? '').toString(),
    );
  }
}

class WebinarAccessDecision {
  final bool hasAccess;
  final String reason;
  final String? entitlementStatus;
  final String? entitlementSource;

  const WebinarAccessDecision({
    required this.hasAccess,
    required this.reason,
    this.entitlementStatus,
    this.entitlementSource,
  });

  factory WebinarAccessDecision.fromJson(Map<String, dynamic> json) {
    return WebinarAccessDecision(
      hasAccess: json['hasAccess'] == true,
      reason: (json['reason'] ?? 'PAYMENT_REQUIRED').toString(),
      entitlementStatus: json['entitlementStatus']?.toString(),
      entitlementSource: json['entitlementSource']?.toString(),
    );
  }
}

class WebinarSeriesSummary {
  final String id;
  final String title;
  final String slug;
  final int sessionOrder;

  const WebinarSeriesSummary({
    required this.id,
    required this.title,
    required this.slug,
    required this.sessionOrder,
  });

  factory WebinarSeriesSummary.fromJson(Map<String, dynamic> json) {
    return WebinarSeriesSummary(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      slug: (json['slug'] ?? '').toString(),
      sessionOrder: (json['sessionOrder'] as num?)?.toInt() ?? 1,
    );
  }
}

class WebinarRecording {
  final String id;
  final String title;
  final String? recordingUrl;
  final String recordingType;
  final String visibility;
  final DateTime? createdAt;

  const WebinarRecording({
    required this.id,
    required this.title,
    this.recordingUrl,
    required this.recordingType,
    required this.visibility,
    this.createdAt,
  });

  factory WebinarRecording.fromJson(Map<String, dynamic> json) {
    return WebinarRecording(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      recordingUrl: json['recordingUrl']?.toString(),
      recordingType: (json['recordingType'] ?? 'MP4').toString(),
      visibility: (json['visibility'] ?? 'ENTITLED_ONLY').toString(),
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'].toString())
          : null,
    );
  }
}

class WebinarModel {
  final String id;
  final String title;
  final String slug;
  final String shortDescription;
  final String detailedDescription;
  final String? bannerImageUrl;
  final String speakerName;
  final String? speakerDescription;
  final DateTime scheduledStartAt;
  final int durationMinutes;
  final String timezone;
  final String accessType; // FREE | PAID
  final int pricePaise;
  final String currency;
  final DateTime? salesDeadlineAt;
  final String publicationStatus;
  final String lifecycleStatus; // SCHEDULED | LIVE | COMPLETED | CANCELLED
  final List<WebinarSeriesSummary> series;
  final WebinarAccessDecision? access;
  final WebinarJoinAvailability? joinAvailability;
  final List<WebinarRecording> recordings;

  const WebinarModel({
    required this.id,
    required this.title,
    required this.slug,
    required this.shortDescription,
    required this.detailedDescription,
    this.bannerImageUrl,
    required this.speakerName,
    this.speakerDescription,
    required this.scheduledStartAt,
    required this.durationMinutes,
    required this.timezone,
    required this.accessType,
    required this.pricePaise,
    required this.currency,
    this.salesDeadlineAt,
    required this.publicationStatus,
    required this.lifecycleStatus,
    this.series = const [],
    this.access,
    this.joinAvailability,
    this.recordings = const [],
  });

  bool get isFree => accessType == 'FREE' || pricePaise == 0;
  bool get hasAccess => access?.hasAccess == true;
  bool get isCancelled => lifecycleStatus == 'CANCELLED';
  bool get isCompleted => lifecycleStatus == 'COMPLETED';
  bool get isJoinableLifecycle =>
      lifecycleStatus == 'SCHEDULED' || lifecycleStatus == 'LIVE';

  String get formattedPrice {
    if (isFree) return 'Free';
    final whole = (pricePaise / 100).round();
    return currency == 'INR' ? '₹$whole' : '$currency $whole';
  }

  factory WebinarModel.fromJson(Map<String, dynamic> json) {
    final seriesList = (json['series'] as List<dynamic>? ?? [])
        .map((e) => WebinarSeriesSummary.fromJson(e as Map<String, dynamic>))
        .toList();
    final recList = (json['recordings'] as List<dynamic>? ?? [])
        .map((e) => WebinarRecording.fromJson(e as Map<String, dynamic>))
        .toList();

    return WebinarModel(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      slug: (json['slug'] ?? '').toString(),
      shortDescription: (json['shortDescription'] ?? '').toString(),
      detailedDescription: (json['detailedDescription'] ?? '').toString(),
      bannerImageUrl: json['bannerImageUrl']?.toString(),
      speakerName: (json['speakerName'] ?? '').toString(),
      speakerDescription: json['speakerDescription']?.toString(),
      scheduledStartAt:
          DateTime.tryParse((json['scheduledStartAt'] ?? '').toString()) ??
              DateTime.now(),
      durationMinutes: (json['durationMinutes'] as num?)?.toInt() ?? 60,
      timezone: (json['timezone'] ?? 'Asia/Kolkata').toString(),
      accessType: (json['accessType'] ?? 'FREE').toString(),
      pricePaise: (json['pricePaise'] as num?)?.toInt() ?? 0,
      currency: (json['currency'] ?? 'INR').toString(),
      salesDeadlineAt: json['salesDeadlineAt'] != null
          ? DateTime.tryParse(json['salesDeadlineAt'].toString())
          : null,
      publicationStatus: (json['publicationStatus'] ?? 'PUBLISHED').toString(),
      lifecycleStatus: (json['lifecycleStatus'] ?? 'SCHEDULED').toString(),
      series: seriesList,
      access: json['access'] is Map<String, dynamic>
          ? WebinarAccessDecision.fromJson(
              json['access'] as Map<String, dynamic>)
          : null,
      joinAvailability: json['joinAvailability'] is Map<String, dynamic>
          ? WebinarJoinAvailability.fromJson(
              json['joinAvailability'] as Map<String, dynamic>)
          : null,
      recordings: recList,
    );
  }
}

class WebinarSeriesSessionModel {
  final String id;
  final int sessionOrder;
  final WebinarModel webinar;

  const WebinarSeriesSessionModel({
    required this.id,
    required this.sessionOrder,
    required this.webinar,
  });

  factory WebinarSeriesSessionModel.fromJson(Map<String, dynamic> json) {
    return WebinarSeriesSessionModel(
      id: (json['id'] ?? '').toString(),
      sessionOrder: (json['sessionOrder'] as num?)?.toInt() ?? 1,
      webinar: WebinarModel.fromJson(
          (json['webinar'] as Map<String, dynamic>?) ?? {}),
    );
  }
}

class WebinarSeriesModel {
  final String id;
  final String title;
  final String slug;
  final String description;
  final String? bannerImageUrl;
  final int sessionCount;
  final List<WebinarSeriesSessionModel> sessions;

  const WebinarSeriesModel({
    required this.id,
    required this.title,
    required this.slug,
    required this.description,
    this.bannerImageUrl,
    required this.sessionCount,
    this.sessions = const [],
  });

  factory WebinarSeriesModel.fromJson(Map<String, dynamic> json) {
    final sess = (json['sessions'] as List<dynamic>? ?? [])
        .map((e) =>
            WebinarSeriesSessionModel.fromJson(e as Map<String, dynamic>))
        .toList();

    return WebinarSeriesModel(
      id: (json['id'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      slug: (json['slug'] ?? '').toString(),
      description: (json['description'] ?? '').toString(),
      bannerImageUrl: json['bannerImageUrl']?.toString(),
      sessionCount: (json['sessionCount'] as num?)?.toInt() ?? sess.length,
      sessions: sess,
    );
  }
}

class PaginatedWebinars {
  final List<WebinarModel> items;
  final int page;
  final int limit;
  final int total;
  final int totalPages;

  const PaginatedWebinars({
    required this.items,
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
  });
}

class WebinarJoinResponse {
  final String webinarId;
  final String title;
  final String lifecycleStatus;
  final String zoomMeetingUrl;

  const WebinarJoinResponse({
    required this.webinarId,
    required this.title,
    required this.lifecycleStatus,
    required this.zoomMeetingUrl,
  });

  factory WebinarJoinResponse.fromJson(Map<String, dynamic> json) {
    return WebinarJoinResponse(
      webinarId: (json['webinarId'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      lifecycleStatus: (json['lifecycleStatus'] ?? '').toString(),
      zoomMeetingUrl: (json['zoomMeetingUrl'] ?? '').toString(),
    );
  }
}
