import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../shared/theme/app_colors.dart';
import '../../../shared/theme/app_typography.dart';
import '../models/webinar_models.dart';
import '../providers/webinars_provider.dart';
import '../services/webinars_service.dart';

class WebinarRecordingScreen extends ConsumerStatefulWidget {
  final String webinarId;
  final String webinarTitle;
  final WebinarRecording recording;

  const WebinarRecordingScreen({
    super.key,
    required this.webinarId,
    required this.webinarTitle,
    required this.recording,
  });

  @override
  ConsumerState<WebinarRecordingScreen> createState() =>
      _WebinarRecordingScreenState();
}

class _WebinarRecordingScreenState
    extends ConsumerState<WebinarRecordingScreen> {
  bool _opening = false;

  Future<void> _openRecording() async {
    setState(() => _opening = true);
    try {
      final playbackUrl =
          await ref.read(webinarsServiceProvider).requestRecordingPlaybackUrl(
                widget.webinarId,
                recordingId: widget.recording.id,
              );
      final res = await WebinarsService.launchExternalMeetingUrl(playbackUrl);
      if (!res.launched && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
              content: Text(res.errorMessage ?? 'Unable to open recording.')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Recording unavailable: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _opening = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final rec = widget.recording;
    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: AppBar(
        title: Text(rec.title),
        backgroundColor: AppColors.primary,
        foregroundColor: Colors.white,
      ),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              height: 180,
              width: double.infinity,
              decoration: BoxDecoration(
                color: AppColors.primary,
                borderRadius: BorderRadius.circular(16),
              ),
              child: const Center(
                child: Icon(Icons.play_circle_fill,
                    size: 64, color: AppColors.goldLight),
              ),
            ),
            const SizedBox(height: 16),
            Text(rec.title,
                style: AppTypography.headlineLarge
                    .copyWith(color: AppColors.primary)),
            const SizedBox(height: 6),
            Text('Webinar: ${widget.webinarTitle}',
                style: AppTypography.bodyMedium),
            const SizedBox(height: 6),
            Text('Format: ${rec.recordingType} · Access: ${rec.visibility}',
                style: AppTypography.bodySmall),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: _opening ? null : _openRecording,
                icon: const Icon(Icons.open_in_new),
                label: Text(_opening ? 'Authorizing…' : 'Play Recording'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
