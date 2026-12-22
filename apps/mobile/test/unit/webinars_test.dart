import 'package:flutter_test/flutter_test.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:astro_mobile/features/webinars/models/webinar_models.dart';
import 'package:astro_mobile/features/webinars/services/webinars_service.dart';

void main() {
  group('WebinarModel', () {
    test('parses free and paid webinars, access decisions, and recordings', () {
      final paidJson = {
        'id': 'w-1',
        'title': 'BNN Advanced',
        'slug': 'bnn-advanced',
        'shortDescription': 'Short',
        'detailedDescription': 'Detailed',
        'speakerName': 'Acharya Sushil',
        'scheduledStartAt': '2026-12-30T14:00:00.000Z',
        'durationMinutes': 90,
        'timezone': 'Asia/Kolkata',
        'accessType': 'PAID',
        'pricePaise': 149900,
        'currency': 'INR',
        'publicationStatus': 'PUBLISHED',
        'lifecycleStatus': 'LIVE',
        'access': {
          'hasAccess': true,
          'reason': 'ENTITLED',
          'entitlementStatus': 'ACTIVE',
          'entitlementSource': 'PURCHASE',
        },
        'recordings': [
          {
            'id': 'r-1',
            'title': 'Replay Part 1',
            'recordingUrl': 'https://cdn.example.com/r1.mp4',
            'recordingType': 'MP4',
            'visibility': 'ENTITLED_ONLY',
          },
        ],
      };

      final model = WebinarModel.fromJson(paidJson);
      expect(model.isFree, isFalse);
      expect(model.formattedPrice, '₹1499');
      expect(model.hasAccess, isTrue);
      expect(model.isJoinableLifecycle, isTrue);
      expect(model.recordings.length, 1);
    });

    test('denies access when entitlement is REVOKED', () {
      final revokedJson = {
        'id': 'w-2',
        'title': 'Revoked Webinar',
        'slug': 'revoked-webinar',
        'shortDescription': 'Short',
        'detailedDescription': 'Detailed',
        'speakerName': 'Acharya Sushil',
        'scheduledStartAt': '2026-12-30T14:00:00.000Z',
        'durationMinutes': 60,
        'timezone': 'Asia/Kolkata',
        'accessType': 'PAID',
        'pricePaise': 99900,
        'currency': 'INR',
        'publicationStatus': 'PUBLISHED',
        'lifecycleStatus': 'SCHEDULED',
        'access': {
          'hasAccess': false,
          'reason': 'PAYMENT_REQUIRED',
          'entitlementStatus': 'REVOKED',
          'entitlementSource': 'PURCHASE',
        },
      };

      final model = WebinarModel.fromJson(revokedJson);
      expect(model.hasAccess, isFalse);
      expect(model.access?.entitlementStatus, 'REVOKED');
    });
  });

  group('WebinarsService.launchExternalMeetingUrl', () {
    test('launches Zoom URL in externalApplication mode', () async {
      LaunchMode? usedMode;
      final res = await WebinarsService.launchExternalMeetingUrl(
        'https://zoom.us/j/123456',
        launcher: (uri, {mode = LaunchMode.platformDefault}) async {
          usedMode = mode;
          return true;
        },
      );
      expect(res.launched, isTrue);
      expect(usedMode, LaunchMode.externalApplication);
    });

    test(
        'falls back to platformDefault browser when externalApplication returns false',
        () async {
      final modes = <LaunchMode>[];
      final res = await WebinarsService.launchExternalMeetingUrl(
        'https://zoom.us/j/123456',
        launcher: (uri, {mode = LaunchMode.platformDefault}) async {
          modes.add(mode);
          return mode == LaunchMode.platformDefault;
        },
      );
      expect(res.launched, isTrue);
      expect(
          modes, [LaunchMode.externalApplication, LaunchMode.platformDefault]);
    });

    test('rejects empty or unsafe URLs without invoking launcher', () async {
      var called = false;
      final emptyRes = await WebinarsService.launchExternalMeetingUrl(
        '',
        launcher: (uri, {mode = LaunchMode.platformDefault}) async {
          called = true;
          return true;
        },
      );
      expect(emptyRes.launched, isFalse);
      expect(called, isFalse);

      final unsafeRes = await WebinarsService.launchExternalMeetingUrl(
        'javascript:alert(1)',
        launcher: (uri, {mode = LaunchMode.platformDefault}) async {
          called = true;
          return true;
        },
      );
      expect(unsafeRes.launched, isFalse);
      expect(called, isFalse);
    });
  });
}
